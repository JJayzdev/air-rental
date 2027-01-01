-- Tiền thu trực tiếp dùng chung sổ cái với SePay. Khách vẫn đọc được giao dịch
-- của mình qua payments, nhưng không đọc được người thu và khóa chống gửi lặp.
create table public.manual_payment_receipts (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  idempotency_key uuid not null unique,
  mode text not null check (mode in ('deposit', 'full')),
  payment_revision text not null
);

alter table public.manual_payment_receipts enable row level security;
revoke all on table public.manual_payment_receipts from public, anon, authenticated, service_role;
grant select on public.manual_payment_receipts to authenticated;
create policy "manual receipt staff read" on public.manual_payment_receipts
  for select to authenticated using ((select public.current_app_role()) in ('staff', 'admin'));

-- Kiểm tra ở DB kể cả khi gọi RPC trực tiếp. air_demo do máy chủ gắn khi seed.
create function public.manual_payment_actor_allowed()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.current_app_role() in ('staff', 'admin') and exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and lower(btrim(coalesce(u.email, ''))) <> 'admin@air.com'
      and not (coalesce(u.raw_app_meta_data, '{}'::jsonb) ? 'air_demo')
  )
$$;
revoke all on function public.manual_payment_actor_allowed() from public, anon, authenticated, service_role;

-- Một lần đọc cho cả trang quản trị. Số đã thu là tổng tiền vào thành công,
-- không trừ khoản hoàn cọc. Phần thừa ngoài cọc được tách riêng để đối soát.
create function public.order_financial_summary(p_order_ids uuid[])
returns table (
  order_id uuid,
  collected_vnd bigint,
  deposit_due_vnd bigint,
  total_due_vnd bigint,
  overpaid_vnd bigint,
  payment_revision text,
  can_collect boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cashier boolean;
  v_now timestamptz := clock_timestamp();
begin
  if auth.uid() is null or (public.current_app_role() in ('staff', 'admin')) is not true then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  v_cashier := public.manual_payment_actor_allowed();
  return query
    with balances as (
      select o.id, o.state, o.payment_state, o.deposit_vnd, o.total_vnd + o.deposit_vnd as target,
        o.state in ('cancelled', 'expired') or (o.state = 'pending' and o.expires_at <= v_now) as voided,
        ledger.paid,
        -- Phiên bản của đơn và các giao dịch, không phải số tiền cần tin từ form.
        md5(jsonb_build_array(o.id, o.state, o.payment_state, o.total_vnd, o.deposit_vnd,
          ledger.entries)::text) as revision
      from public.orders o
      cross join lateral (
        select coalesce(sum(p.amount_vnd), 0)::bigint as paid,
          jsonb_agg(jsonb_build_array(p.id, p.amount_vnd) order by p.id) as entries
        from public.payments p
        where p.order_id = o.id and p.direction = 'in' and p.kind = 'payment'
          and p.status = 'succeeded'
      ) ledger
      where o.id = any(p_order_ids)
    )
    select b.id, b.paid,
      case when b.voided then 0 else greatest(b.deposit_vnd - b.paid, 0) end,
      case when b.voided then 0 else greatest(b.target - b.paid, 0) end,
      case when b.voided then 0 else greatest(b.paid - b.target, 0) end,
      b.revision,
      v_cashier and not b.voided and b.state <> 'completed' and b.paid < b.target
        and b.payment_state not in ('refund_pending', 'refunded')
    from balances b;
end;
$$;

revoke all on function public.order_financial_summary(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.order_financial_summary(uuid[]) to authenticated;

create function public.record_manual_payment(
  p_order_id uuid,
  p_mode text,
  p_idempotency_key uuid,
  p_payment_revision text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_receipt record;
  v_financial record;
  v_payment_id uuid;
  v_amount bigint;
  v_next public.payment_state;
  v_now timestamptz;
begin
  if public.manual_payment_actor_allowed() is not true then
    raise exception 'Manual payment access required' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('deposit', 'full') or p_idempotency_key is null
      or p_payment_revision is null then
    raise exception 'Invalid manual payment request' using errcode = '22023';
  end if;

  -- SePay, chuyển trạng thái và hoàn tiền đều khóa cùng đơn trước khi đọc sổ cái.
  select * into v_order from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'Booking was not found'; end if;

  -- Lặp lại đúng yêu cầu sau lỗi mạng vẫn trả cùng biên nhận, dù đơn đã đóng.
  select r.*, p.order_id into v_receipt
  from public.manual_payment_receipts r join public.payments p on p.id = r.payment_id
  where r.idempotency_key = p_idempotency_key;
  if found then
    if v_receipt.order_id <> p_order_id or v_receipt.actor_id <> auth.uid()
        or v_receipt.mode <> p_mode or v_receipt.payment_revision <> p_payment_revision then
      raise exception 'Idempotency key was already used with different payment details';
    end if;
    return v_receipt.payment_id;
  end if;

  select * into strict v_financial from public.order_financial_summary(array[p_order_id]);
  if v_financial.payment_revision <> p_payment_revision then
    raise exception 'Payment details changed' using errcode = '40001';
  end if;
  v_amount := case p_mode when 'deposit' then v_financial.deposit_due_vnd
                          when 'full' then v_financial.total_due_vnd end;
  v_now := clock_timestamp();
  if v_financial.can_collect is not true or v_amount is null or v_amount <= 0
      or (v_order.state = 'pending' and v_order.expires_at <= v_now) then
    raise exception 'Manual payment not allowed';
  end if;

  insert into public.payments(order_id, provider, direction, kind, status, amount_vnd, created_at, updated_at)
    values (p_order_id, 'manual', 'in', 'payment', 'succeeded', v_amount, v_now, v_now)
    returning id into v_payment_id;
  insert into public.manual_payment_receipts(payment_id, actor_id, idempotency_key, mode, payment_revision)
    values (v_payment_id, auth.uid(), p_idempotency_key, p_mode, p_payment_revision);

  -- Cả hai cách thu đều đạt ít nhất ngưỡng cọc. Như SePay, chỉ gia hạn giữ máy
  -- một lần, khi đơn chuyển từ unpaid sang deposit_paid hoặc paid.
  v_next := case when v_amount = v_financial.total_due_vnd then 'paid'::public.payment_state
                 else 'deposit_paid'::public.payment_state end;
  update public.orders o
    set payment_state = v_next,
        expires_at = case when v_order.state = 'pending' and v_order.payment_state = 'unpaid'
          then greatest(v_order.expires_at, v_now + interval '24 hours')
          else v_order.expires_at end
    where o.id = p_order_id;
  return v_payment_id;
end;
$$;

revoke all on function public.record_manual_payment(uuid, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_manual_payment(uuid, text, uuid, text) to authenticated;

create or replace function public.transition_booking(p_order_id uuid, p_next public.order_state)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.order_state;
  v_role public.app_role := public.current_app_role();
  v_expires_at timestamptz;
  v_financial record;
  v_local_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if auth.uid() is null or (v_role in ('staff', 'admin')) is not true then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  select state, expires_at into v_current, v_expires_at from public.orders where id = p_order_id for update;
  if not found then raise exception 'Booking was not found'; end if;
  if v_current = 'pending' and p_next = 'confirmed' and v_expires_at <= clock_timestamp() then raise exception 'Pending booking has expired'; end if;
  if p_next is null or not (
    (v_current = 'pending' and p_next in ('confirmed', 'cancelled')) or
    (v_current = 'confirmed' and p_next in ('delivering', 'cancelled')) or
    (v_current = 'delivering' and p_next = 'active') or
    (v_current = 'active' and p_next in ('returning', 'overdue')) or
    (v_current = 'overdue' and p_next in ('returning', 'completed')) or
    (v_current = 'returning' and p_next = 'completed')
  ) then raise exception 'Invalid booking state transition'; end if;

  -- Lock every physical unit in a deterministic order before handover or completion checks.
  perform u.id from public.product_units u
  join public.order_items oi on oi.unit_id = u.id
  where oi.order_id = p_order_id
  order by u.id for update of u;

  if p_next in ('delivering', 'active') then
    if exists (
      select 1 from public.order_items oi
      join public.product_units u on u.id = oi.unit_id
      where oi.order_id = p_order_id and (
        u.state <> 'available' or u.ready_on > v_local_today
        or lower(oi.rental_period) > v_local_today or upper(oi.rental_period) <= v_local_today
      )
    ) then raise exception 'One or more units are not ready for handover'; end if;
    if exists (
      select 1 from public.order_items current_item
      join public.reservations current_reservation on current_reservation.order_item_id = current_item.id
      join public.reservations other_reservation on other_reservation.unit_id = current_item.unit_id
      join public.orders other_order on other_order.id = other_reservation.order_id
      where current_item.order_id = p_order_id and current_reservation.released_at is null
        and other_order.id <> p_order_id and other_reservation.released_at is null
        and other_order.state in ('delivering', 'active', 'returning', 'overdue')
    ) then raise exception 'One or more units are still assigned to another rental'; end if;
  end if;

  -- Luôn cho nhận máy trả, kể cả đơn cũ còn nợ. Chỉ chặn giao, bàn giao và tất toán.
  -- Đọc sổ cái ở câu lệnh mới sau khi đã lấy khóa đơn, không tin riêng payment_state.
  if p_next in ('delivering', 'active', 'completed') then
    select * into strict v_financial
    from public.order_financial_summary(array[p_order_id]);
    if p_next = 'delivering' and v_financial.deposit_due_vnd > 0 then
      raise exception 'Deposit payment required';
    elsif p_next in ('active', 'completed') and v_financial.total_due_vnd > 0 then
      raise exception 'Full payment required';
    end if;
  end if;

  -- Khi sổ cái đã đủ nhưng đơn cũ còn ghi unpaid, để trigger hoàn cọc thấy
  -- đúng trạng thái ngay trong lần UPDATE này. Không mở lại khoản đã/đang hoàn.
  update public.orders
    set state = p_next,
        payment_state = case when p_next = 'completed' and payment_state in ('unpaid', 'deposit_paid')
          then 'paid'::public.payment_state else payment_state end
    where id = p_order_id;
  if p_next = 'cancelled' then
    update public.reservations set state = 'released', released_at = now() where order_id = p_order_id and released_at is null;
  elsif p_next = 'confirmed' then
    update public.reservations set state = 'confirmed' where order_id = p_order_id and released_at is null;
  elsif p_next = 'overdue' then
    -- The reservation retains its contractual range. Availability gates physical custody
    -- independently so this transition cannot collide with a pre-existing future reservation.
    null;
  elsif p_next = 'completed' then
    update public.product_units u set ready_on = greatest(u.ready_on, v_local_today + 2)
    from public.order_items oi where oi.order_id = p_order_id and oi.unit_id = u.id;
    update public.reservations set state = 'completed'
    where order_id = p_order_id and released_at is null;
  end if;
end;
$$;

revoke all on function public.transition_booking(uuid, public.order_state) from public, anon, authenticated;
grant execute on function public.transition_booking(uuid, public.order_state) to authenticated;
