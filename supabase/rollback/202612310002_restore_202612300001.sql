-- A.I.R | Undo 202612310002 then 202612310001 as one unit.
-- Run with ON_ERROR_STOP as postgres after stopping writes and reverting the web client.
-- Rehearsal by default. For an approved recovery replace ONLY the final ROLLBACK with COMMIT.
-- Never delete receipts to bypass the guard. After any cash collection use a forward fix.
-- No business rows or migration history are reverted. Reconcile CLI history separately
-- after successful recovery, before reopening writes or applying more migrations.
begin;
set local lock_timeout = '4s';
set local statement_timeout = '60s';
set local search_path = pg_catalog, public;
lock table public.orders, public.payments, public.manual_payment_receipts in access exclusive mode;

do $guard$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version in ('202612300001','202612310001','202612310002')) <> 3
    or exists (select from supabase_migrations.schema_migrations where version > '202612310002') then
    raise exception 'Unexpected migration history';
  end if;
  if exists (select from public.manual_payment_receipts) then
    raise exception 'Cash receipts exist. Preserve the ledger and apply a forward fix.';
  end if;
  if exists (
    select from (values
      ('admin_dashboard()', '09229359a897e20247d439af84dfd89a'),
      ('unit_operational_status(uuid[])', '362fc63c9a5fa2e01896a3534f54f0b2'),
      ('transition_booking(uuid,public.order_state)', '20c9117cae9caf3fef2ab5cb46b7091c'),
      ('record_manual_payment(uuid,text,uuid,text)', '3726bbe8b77ca6f9ab8f46d0602694d2'),
      ('order_financial_summary(uuid[])', '0650d8b431a18b8b2f10e06dfa51d8dc'),
      ('manual_payment_actor_allowed()', '1e465e9fac94b47cb89964d948db9129')
    ) as expected(signature, fingerprint)
    left join pg_proc p on p.oid = to_regprocedure('public.' || expected.signature)
    where md5(replace(p.prosrc, chr(13), '')) is distinct from expected.fingerprint
       or p.proowner is distinct from 'postgres'::regrole::oid
  ) then
    raise exception 'Missing or modified RPC. Review schema drift before rollback.';
  end if;
end;
$guard$;

drop function public.admin_dashboard();
drop function public.unit_operational_status(uuid[]);
-- 202611080001_cancellation_refunds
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
  pending_identity_documents bigint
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

  return query select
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
    (select count(*) from public.product_units u where u.state = 'available'),
    (select count(*) from public.product_units u where u.state = 'maintenance'),
    (select count(*) from public.identity_document_requests r where r.status = 'pending_review');
end;
$$;
revoke all on function public.admin_dashboard() from public, anon, authenticated;
grant execute on function public.admin_dashboard() to service_role, authenticated;

-- 202611010003_multi_product_booking
create or replace function public.transition_booking(p_order_id uuid, p_next public.order_state)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.order_state;
  v_role public.app_role := public.current_app_role();
  v_expires_at timestamptz;
  v_local_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if v_role not in ('staff', 'admin') then raise exception 'Staff access required' using errcode = '42501'; end if;
  select state, expires_at into v_current, v_expires_at from public.orders where id = p_order_id for update;
  if not found then raise exception 'Booking was not found'; end if;
  if v_current = 'pending' and p_next = 'confirmed' and v_expires_at <= now() then raise exception 'Pending booking has expired'; end if;
  if not (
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

  update public.orders set state = p_next where id = p_order_id;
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
grant execute on function public.transition_booking(uuid, public.order_state) to service_role, authenticated;

drop function public.record_manual_payment(uuid, text, uuid, text);
drop function public.order_financial_summary(uuid[]);
drop function public.manual_payment_actor_allowed();
drop table public.manual_payment_receipts;

rollback;
