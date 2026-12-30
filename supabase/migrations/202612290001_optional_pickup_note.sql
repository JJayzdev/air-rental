-- Delivery still requires an address. For pickup this field holds an optional note.
alter table public.orders drop constraint orders_delivery_address_check,
  add constraint orders_delivery_address_check check (
    length(delivery_address) <= 500 and (fulfillment = 'pickup' or length(delivery_address) >= 5)
  );

-- Preserve existing RPC signature, grants, hash normalization and inventory locks.
create or replace function public.create_multi_product_booking(
  p_idempotency_key uuid,
  p_items jsonb,
  p_start date,
  p_end date,
  p_fulfillment public.fulfillment_method,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_discount_code text default '',
  p_delivery_zone_id uuid default null
)
returns table(
  order_id uuid,
  order_code text,
  subtotal_vnd bigint,
  discount_vnd bigint,
  delivery_fee_vnd bigint,
  deposit_vnd bigint,
  total_vnd bigint,
  rental_days integer
)
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_order_id uuid := gen_random_uuid();
  v_code text;
  v_subtotal numeric := 0;
  v_deposit numeric := 0;
  v_subtotal_vnd bigint;
  v_deposit_vnd bigint;
  v_discount_vnd bigint;
  v_delivery_fee_vnd bigint;
  v_total_vnd bigint;
  v_days integer;
  v_hash text;
  v_items jsonb;
  v_quote jsonb;
  v_priced_items jsonb;
  v_discount_code text;
  v_discount_code_id uuid;
  v_delivery_zone_id uuid;
  v_delivery_zone_name text;
  v_existing public.orders%rowtype;
  v_line record;
  v_unit record;
  v_item_id uuid;
  v_allocated integer;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_idempotency_key is null then raise exception 'Missing idempotency key'; end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Booking requires a JSON array of cart lines';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Booking requires between 1 and 20 cart lines';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as item(value)
    where jsonb_typeof(value) <> 'object'
      or not (value ? 'productId') or not (value ? 'quantity')
      or (select count(*) from jsonb_object_keys(value)) <> 2
      or coalesce((value->>'quantity')::integer, 0) not between 1 and 20
  ) then raise exception 'Each cart line must contain only productId and quantity'; end if;

  select jsonb_agg(jsonb_build_object('productId', product_id, 'quantity', quantity) order by product_id)
  into v_items
  from (
    select (value->>'productId')::uuid as product_id, sum((value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as item(value)
    group by (value->>'productId')::uuid
  ) as canonical;
  if (select count(*) from jsonb_to_recordset(v_items) as x("productId" uuid, quantity integer)) > 20
      or (select sum(quantity::integer) from jsonb_to_recordset(v_items) as x("productId" uuid, quantity integer)) > 20
      or exists (select 1 from jsonb_to_recordset(v_items) as x("productId" uuid, quantity integer) where quantity not between 1 and 20) then
    raise exception 'Cart quantity cannot exceed 20 units';
  end if;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start + 1 > 90 then
    raise exception 'Invalid rental dates';
  end if;
  if p_fulfillment is null then raise exception 'Invalid fulfillment method'; end if;
  p_delivery_address := coalesce(p_delivery_address, '');
  if length(btrim(p_customer_name)) not between 2 and 120
      or btrim(p_customer_phone) !~ '^(0|\+84)(3|5|7|8|9)[0-9]{8}$'
      or length(btrim(p_delivery_address)) > 500
      or (p_fulfillment = 'delivery' and length(btrim(p_delivery_address)) < 5) then
    raise exception 'Invalid customer details';
  end if;

  v_discount_code := upper(btrim(coalesce(p_discount_code, '')));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text || ':' || p_idempotency_key::text, 0));
  v_hash := md5(jsonb_build_object(
    'items', v_items, 'start', p_start, 'end', p_end, 'fulfillment', p_fulfillment,
    'name', btrim(p_customer_name), 'phone', btrim(p_customer_phone), 'address', btrim(p_delivery_address),
    'discount', v_discount_code, 'zone', p_delivery_zone_id
  )::text);
  select * into v_existing from public.orders o
  where o.user_id = v_user and o.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_hash then
      raise exception 'Idempotency key was already used with different booking details';
    end if;
    return query select v_existing.id, v_existing.code, v_existing.subtotal_vnd, v_existing.discount_vnd,
      v_existing.delivery_fee_vnd, v_existing.deposit_vnd, v_existing.total_vnd, p_end - p_start + 1;
    return;
  end if;
  if p_start < (now() at time zone 'Asia/Ho_Chi_Minh')::date then raise exception 'Start date must be today or later'; end if;
  v_days := p_end - p_start + 1;

  v_quote := public.quote_booking(v_items, p_start, p_end, p_fulfillment, v_discount_code, p_delivery_zone_id);
  v_priced_items := v_quote->'pricedItems';
  v_subtotal_vnd := (v_quote->>'subtotalVnd')::bigint;
  v_deposit_vnd := (v_quote->>'depositVnd')::bigint;
  v_discount_vnd := (v_quote->>'discountVnd')::bigint;
  v_delivery_fee_vnd := (v_quote->>'deliveryFeeVnd')::bigint;
  v_total_vnd := (v_quote->>'totalVnd')::bigint;
  v_discount_code_id := nullif(v_quote->>'discountCodeId', '')::uuid;
  v_discount_code := coalesce(v_quote->>'discountCode', '');
  v_delivery_zone_id := nullif(v_quote->>'deliveryZoneId', '')::uuid;
  v_delivery_zone_name := coalesce(v_quote->>'deliveryZoneName', '');

  insert into public.orders(id, code, user_id, fulfillment, customer_name, customer_phone, delivery_address,
      subtotal_vnd, discount_code_id, discount_code, discount_vnd,
      delivery_zone_id, delivery_zone_name, delivery_fee_vnd,
      deposit_vnd, idempotency_key, request_hash)
    values (v_order_id, 'AIR-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMMDD') || '-' || upper(substr(md5(v_order_id::text), 1, 8)),
      v_user, p_fulfillment, btrim(p_customer_name), btrim(p_customer_phone),
      btrim(p_delivery_address), v_subtotal_vnd, v_discount_code_id, v_discount_code, v_discount_vnd,
      v_delivery_zone_id, v_delivery_zone_name, v_delivery_fee_vnd,
      v_deposit_vnd, p_idempotency_key, v_hash);
  select o.code into v_code from public.orders o where o.id = v_order_id;

  if v_discount_code_id is not null then
    update public.discount_codes d
      set used_count = d.used_count + 1, updated_at = now()
    where d.id = v_discount_code_id;
  end if;

  -- All lifecycle operations lock order rows before their reservations. Expiry is applied in this transaction.
  with expiring as (
    select o.id from public.orders o where o.state = 'pending' and o.expires_at <= now()
    order by o.id for update skip locked
  ), changed as (
    update public.orders o set state = 'expired' from expiring e where o.id = e.id returning o.id
  ), released as (
    update public.reservations r set state = 'expired', released_at = now()
    from changed c where r.order_id = c.id and r.released_at is null returning r.id
  ) select count(*) into v_allocated from changed;

  for v_line in
    select "productId" as product_id, quantity, "pricePerDay" as price_per_day,
      "lineTotalPerUnit" as line_total_per_unit
    from jsonb_to_recordset(v_priced_items) as x(
      "productId" uuid, quantity integer, "pricePerDay" bigint, "discountPercent" integer,
      "depositPerUnit" bigint, "lineTotalPerUnit" bigint)
    order by "productId"
  loop
    v_allocated := 0;
    for v_unit in
      select u.id from public.product_units u
      where u.product_id = v_line.product_id and u.state = 'available'
        and u.ready_on <= p_start
        and not exists (select 1 from public.reservations r where r.unit_id = u.id and r.released_at is null
          and r.blocked_period && daterange(p_start, p_end + 2, '[)'))
        and not exists (
          select 1 from public.reservations r
          join public.orders o on o.id = r.order_id
          join public.order_items oi on oi.id = r.order_item_id
          where r.unit_id = u.id and r.released_at is null
            and (o.state in ('delivering', 'returning', 'overdue')
              or (o.state = 'active' and (now() at time zone 'Asia/Ho_Chi_Minh')::date >= upper(oi.rental_period)))
        )
      order by u.id limit v_line.quantity for update of u skip locked
    loop
      v_allocated := v_allocated + 1;
      insert into public.order_items(order_id, unit_id, product_id, rental_period,
          price_per_day_vnd, rental_days, line_total_vnd)
        values (v_order_id, v_unit.id, v_line.product_id, daterange(p_start, p_end + 1, '[)'),
          v_line.price_per_day, v_days, v_line.line_total_per_unit)
        returning id into v_item_id;
      insert into public.reservations(order_id, order_item_id, unit_id, blocked_period)
        values (v_order_id, v_item_id, v_unit.id, daterange(p_start, p_end + 2, '[)'));
    end loop;
    if v_allocated <> v_line.quantity then
      raise exception 'Not enough available units for all products and dates' using errcode = 'P0001';
    end if;
  end loop;
  return query select v_order_id, v_code, v_subtotal_vnd, v_discount_vnd, v_delivery_fee_vnd,
    v_deposit_vnd, v_total_vnd, v_days;
end;
$$;
