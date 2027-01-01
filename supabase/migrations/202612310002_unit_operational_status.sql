-- One row per physical unit. A rental starting today also needs tomorrow for cleanup.
create function public.unit_operational_status(p_unit_ids uuid[] default null)
returns table (
  id uuid, product_id uuid, asset_tag text, state public.unit_state, ready_on date,
  operational_status text, next_booking date
)
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if auth.uid() is null or public.current_app_role()::text is null
      or public.current_app_role() not in ('staff','admin') then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  return query
  select u.id, u.product_id, u.asset_tag, u.state, u.ready_on,
    case
      when u.state <> 'available' then u.state::text
      when r.overdue then 'overdue'
      when r.returning_now then 'returning'
      when r.active_now then 'active'
      when r.delivering then 'delivering'
      when r.cleaning then 'cleaning'
      when u.ready_on > today then 'not_ready'
      when p.state <> 'active' or p.is_sample then 'unlisted'
      when r.reserved then 'reserved'
      when r.held then 'held'
      else 'ready'
    end,
    r.next_booking
  from public.product_units u
  join public.products p on p.id = u.product_id
  left join lateral (
    select
      bool_or(o.state = 'overdue' or (o.state = 'active' and today >= upper(i.rental_period))) overdue,
      bool_or(o.state = 'returning') returning_now,
      bool_or(o.state = 'active') active_now,
      bool_or(o.state = 'delivering') delivering,
      bool_or(o.state = 'completed' and
        (b.blocked_period @> today or (u.ready_on > today and exists (
          select 1 from public.order_events e where e.order_id = o.id and e.to_state = 'completed'
          and (e.created_at at time zone 'Asia/Ho_Chi_Minh')::date + 2 > today
        )))) cleaning,
      bool_or(o.state = 'confirmed' and b.blocked_period && daterange(today, today + 2, '[)')) reserved,
      bool_or(o.state = 'pending' and b.blocked_period && daterange(today, today + 2, '[)')) held,
      min(lower(i.rental_period)) filter (where o.state in ('pending','confirmed')
        and lower(i.rental_period) > today) next_booking
    from public.reservations b
    join public.orders o on o.id = b.order_id
    join public.order_items i on i.id = b.order_item_id
    where b.unit_id = u.id and b.released_at is null
      and o.state not in ('cancelled','expired')
      and (o.state <> 'pending' or o.expires_at > now())
  ) r on true
  where p_unit_ids is null or u.id = any(p_unit_ids);
end;
$$;
revoke all on function public.unit_operational_status(uuid[]) from public, anon, authenticated;
grant execute on function public.unit_operational_status(uuid[]) to authenticated;

-- The result type now includes a breakdown by operational status.
drop function public.admin_dashboard();
create or replace function public.admin_dashboard()
returns table (
  pending_orders bigint,
  confirmed_orders bigint,
  active_rentals bigint,
  overdue_orders bigint,
  refunds_pending bigint,
  month_revenue_vnd bigint,
  month_refunds_vnd bigint,
  available_units bigint,
  maintenance_units bigint,
  pending_identity_documents bigint,
  unit_counts jsonb
)
language plpgsql security definer set search_path = '' as $$
declare
  v_month_start timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if public.current_app_role() not in ('staff', 'admin') then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  v_month_start := date_trunc('month', (now() at time zone 'Asia/Ho_Chi_Minh')) at time zone 'Asia/Ho_Chi_Minh';

  return query
  with counts as materialized (
    select operational_status, count(*) n from public.unit_operational_status()
    group by operational_status
  )
  select
    (select count(*) from public.orders o where o.state = 'pending'),
    (select count(*) from public.orders o where o.state = 'confirmed'),
    (select count(*) from public.orders o where o.state in ('delivering', 'active')),
    (select count(*) from public.orders o where o.state = 'overdue'),
    (select count(*) from public.payments p
      where p.kind in ('deposit_refund', 'cancellation_refund') and p.status = 'pending'),
    (select coalesce(sum(p.amount_vnd), 0)::bigint from public.payments p
      where p.direction = 'in' and p.status = 'succeeded' and p.created_at >= v_month_start),
    (select coalesce(sum(p.amount_vnd), 0)::bigint from public.payments p
      where p.direction = 'out' and p.status = 'succeeded' and p.created_at >= v_month_start),
    coalesce((select n from counts where operational_status = 'ready'), 0),
    coalesce((select n from counts where operational_status = 'maintenance'), 0),
    (select count(*) from public.identity_document_requests r where r.status = 'pending_review'),
    coalesce((select jsonb_object_agg(operational_status, n) from counts), '{}'::jsonb);
end;
$$;

revoke all on function public.admin_dashboard() from public, anon, authenticated;
grant execute on function public.admin_dashboard() to authenticated;
