-- Thu tiền mặt qua RPC, chống gửi lặp và chặn bàn giao/tất toán khi còn thiếu.
create extension if not exists pgtap with schema extensions;
begin;
select plan(55);
set local role postgres;

select ok(not has_function_privilege('anon', 'public.order_financial_summary(uuid[])', 'EXECUTE')
  and not has_function_privilege('anon', 'public.record_manual_payment(uuid,text,uuid,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.manual_payment_actor_allowed()', 'EXECUTE')
  and not has_table_privilege('anon', 'public.manual_payment_receipts', 'SELECT'),
  'anonymous users and clients cannot bypass the RPCs');
select ok(not has_table_privilege('authenticated', 'public.manual_payment_receipts', 'INSERT')
  and not has_table_privilege('authenticated', 'public.manual_payment_receipts', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.manual_payment_receipts', 'DELETE'),
  'cash receipts cannot be forged or edited directly');

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('d3100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  email, '', now(), case when n = 6 then '{"air_demo":"v1"}'::jsonb else '{}'::jsonb end,
  '{}', now(), now()
from (values (1, 'cash-owner@example.invalid'), (2, 'cash-partner@example.invalid'),
  (3, 'cash-staff@example.invalid'), (4, 'cash-admin@example.invalid'),
  (5, 'admin@air.com'), (6, 'cash-demo@example.invalid')) as users(n, email)
where not exists (select 1 from auth.users u where lower(u.email) = users.email);
update public.profiles set role = 'partner' where id = 'd3100000-0000-4000-8000-000000000002';
update public.profiles set role = 'staff' where id = 'd3100000-0000-4000-8000-000000000003';
update public.profiles set role = 'admin'
where id in ('d3100000-0000-4000-8000-000000000004', 'd3100000-0000-4000-8000-000000000006')
  or id = (select id from auth.users where lower(email) = 'admin@air.com' limit 1);
select set_config('cash.demo', (select id::text from auth.users where lower(email) = 'admin@air.com' limit 1), true);

create function pg_temp.cash_order(n integer) returns uuid language sql immutable as $$
  select ('d3200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.revision(n integer) returns text language sql stable as $$
  select payment_revision from public.order_financial_summary(array[pg_temp.cash_order(n)])
$$;

-- Dịch vụ 100.000 - 20.000 + 5.000, cọc 30.000. Tổng phải thu 115.000.
insert into public.orders(id, code, user_id, state, fulfillment, customer_name, customer_phone,
    delivery_address, subtotal_vnd, discount_vnd, delivery_fee_vnd, deposit_vnd,
    idempotency_key, request_hash, expires_at)
select pg_temp.cash_order(n), 'AIR-261231-' || lpad(n::text, 8, '0'),
  'd3100000-0000-4000-8000-000000000001', state::public.order_state, 'pickup', 'Cash Owner',
  '0912345678', 'Pickup', 100000, 20000, 5000, case when n = 10 then 0 else 30000 end,
  gen_random_uuid(), 'cash-test', case when n = 3 then now() else now() + interval '30 minutes' end
from (values (1, 'pending'), (2, 'pending'), (3, 'pending'), (4, 'expired'), (5, 'cancelled'),
  (6, 'completed'), (7, 'active'), (8, 'overdue'), (9, 'active'), (10, 'confirmed'),
  (11, 'pending'), (12, 'overdue')) as fixtures(n, state);

set local role authenticated;
select throws_ok($$select pg_temp.revision(1)$$, '42501', null, 'missing actor cannot query staff balances');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full', gen_random_uuid(), 'x')$$,
  '42501', null, 'missing actor cannot collect');
select throws_ok($$select public.transition_booking(pg_temp.cash_order(1), 'confirmed')$$,
  '42501', null, 'missing actor cannot change booking state');
select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000001', true);
select throws_ok($$select pg_temp.revision(1)$$, '42501', null, 'owner cannot query staff balances');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full', gen_random_uuid(), 'x')$$,
  '42501', null, 'owner cannot record cash');
select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000002', true);
select throws_ok($$select pg_temp.revision(1)$$, '42501', null, 'partner cannot query staff balances');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full', gen_random_uuid(), 'x')$$,
  '42501', null, 'partner cannot record cash');
select set_config('request.jwt.claim.sub', current_setting('cash.demo'), true);
select is((select can_collect from public.order_financial_summary(array[pg_temp.cash_order(1)])),
  false, 'public demo admin has no cash action');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full', gen_random_uuid(), pg_temp.revision(1))$$,
  '42501', null, 'public demo admin cannot submit cash directly');
select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000006', true);
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full', gen_random_uuid(), pg_temp.revision(1))$$,
  '42501', null, 'demo metadata remains effective after an email change');

select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000003', true);
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'custom', gen_random_uuid(), pg_temp.revision(1))$$,
  '22023', null, 'no arbitrary cash amount or mode');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'deposit', null, pg_temp.revision(1))$$,
  '22023', null, 'an idempotency key is required');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'deposit', gen_random_uuid(), null)$$,
  '22023', null, 'a snapshot is required');
select is((select count(*) from public.order_financial_summary(array[
  pg_temp.cash_order(3), pg_temp.cash_order(4), pg_temp.cash_order(5), pg_temp.cash_order(6)])
  where not can_collect), 4::bigint, 'expired holds and closed orders are never collectible');
select throws_ok(format(
  'select public.record_manual_payment(pg_temp.cash_order(%s), ''full'', gen_random_uuid(), pg_temp.revision(%s))', n, n),
  'P0001', 'Manual payment not allowed', 'cash denied for ' || reason)
from (values (3, 'elapsed pending'), (4, 'expired'), (5, 'cancelled'), (6, 'completed')) as closed(n, reason);

-- Mô phỏng hai lượt thu dùng chung dữ liệu trước khi người đầu tiên ghi sổ.
select set_config('cash.before_bank', pg_temp.revision(1), true);
set local role postgres;
select public.apply_sepay_payment('cash-partial', 29999, 'AIR-261231-00000001', '{}');
insert into public.payments(order_id, provider, direction, kind, amount_vnd, status)
values (pg_temp.cash_order(1), 'sepay', 'in', 'payment', 1000, 'pending'),
       (pg_temp.cash_order(1), 'sepay', 'in', 'payment', 2000, 'cancelled');
set local role authenticated;
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'deposit',
  gen_random_uuid(), current_setting('cash.before_bank'))$$,
  '40001', 'Payment details changed', 'a partial bank transfer invalidates the cash form even while unpaid');
select ok((select collected_vnd = 29999 and deposit_due_vnd = 1 and total_due_vnd = 85001
    and overpaid_vnd = 0 and can_collect
  from public.order_financial_summary(array[pg_temp.cash_order(1)])),
  'only settled money counts, discount and delivery fee come from the order');

select set_config('cash.snapshot', pg_temp.revision(1), true);
select set_config('cash.key', gen_random_uuid()::text, true);
select set_config('cash.receipt', public.record_manual_payment(pg_temp.cash_order(1), 'deposit',
  current_setting('cash.key')::uuid, current_setting('cash.snapshot'))::text, true);
select is(public.record_manual_payment(pg_temp.cash_order(1), 'deposit',
  current_setting('cash.key')::uuid, current_setting('cash.snapshot'))::text,
  current_setting('cash.receipt'), 'retry returns the same payment id');
select ok((select p.amount_vnd = 1 and p.provider = 'manual' and p.direction = 'in'
    and p.status = 'succeeded' and p.kind = 'payment' and p.created_at >= now()
    and r.actor_id = auth.uid() and r.mode = 'deposit' and r.idempotency_key = current_setting('cash.key')::uuid
  from public.payments p join public.manual_payment_receipts r on p.id = r.payment_id
  where p.id = current_setting('cash.receipt')::uuid), 'DB records one missing dong, timestamp, cashier and request key');
select ok((select payment_state = 'deposit_paid' and expires_at >= now() + interval '24 hours'
  from public.orders where id = pg_temp.cash_order(1)), 'mixed receipts extend a pending hold at the deposit threshold');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full',
  current_setting('cash.key')::uuid, current_setting('cash.snapshot'))$$,
  'P0001', 'Idempotency key was already used with different payment details', 'key cannot switch mode');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(2), 'deposit',
  current_setting('cash.key')::uuid, current_setting('cash.snapshot'))$$,
  'P0001', 'Idempotency key was already used with different payment details', 'key cannot switch order');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full',
  gen_random_uuid(), current_setting('cash.snapshot'))$$,
  '40001', 'Payment details changed', 'a second cash form with another key is stale');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'deposit',
  gen_random_uuid(), pg_temp.revision(1))$$,
  'P0001', 'Manual payment not allowed', 'cash cannot charge the deposit twice');
select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000004', true);
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'deposit',
  current_setting('cash.key')::uuid, current_setting('cash.snapshot'))$$,
  'P0001', 'Idempotency key was already used with different payment details', 'key belongs to the original cashier');

set local role postgres;
update public.orders set expires_at = now() + interval '2 hours' where id = pg_temp.cash_order(1);
set local role authenticated;
select lives_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full',
  gen_random_uuid(), pg_temp.revision(1))$$, 'non-demo admin can collect the remaining rent');
select ok((select payment_state = 'paid' and expires_at = now() + interval '2 hours'
  from public.orders where id = pg_temp.cash_order(1)), 'settling the rent does not extend the hold again');
select ok((select collected_vnd = 115000 and deposit_due_vnd = 0 and total_due_vnd = 0
    and overpaid_vnd = 0 and not can_collect from public.order_financial_summary(array[pg_temp.cash_order(1)])),
  'full uses the exact remaining balance, including bank and cash payments');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(1), 'full',
  gen_random_uuid(), pg_temp.revision(1))$$, 'P0001', 'Manual payment not allowed', 'paid orders cannot be charged twice');
select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000001', true);
select is((select count(*) from public.payments where order_id = pg_temp.cash_order(1) and provider = 'manual'),
  2::bigint, 'owner sees both cash payments exactly once');
select is((select count(*) from public.manual_payment_receipts), 0::bigint, 'owner cannot read cashier identities or keys');

-- Giao khi đủ cọc, chỉ cho thuê và hoàn tất khi đã thu đủ.
select set_config('request.jwt.claim.sub', 'd3100000-0000-4000-8000-000000000003', true);
select lives_ok($$select public.transition_booking(pg_temp.cash_order(2), 'confirmed')$$,
  'confirmation has no payment gate');
set local role postgres;
select public.apply_sepay_payment('cash-short-deposit', 29999, 'AIR-261231-00000002', '{}');
update public.orders set payment_state = 'paid' where id = pg_temp.cash_order(2);
set local role authenticated;
select throws_ok($$select public.transition_booking(pg_temp.cash_order(2), 'delivering')$$,
  'P0001', 'Deposit payment required', 'one dong short blocks dispatch even if the cached state says paid');
select public.record_manual_payment(pg_temp.cash_order(2), 'deposit', gen_random_uuid(), pg_temp.revision(2));
select lives_ok($$select public.transition_booking(pg_temp.cash_order(2), 'delivering')$$,
  'the exact deposit unlocks delivery');
set local role postgres;
select public.apply_sepay_payment('cash-short-full', 84999, 'AIR-261231-00000002', '{}');
set local role authenticated;
select throws_ok($$select public.transition_booking(pg_temp.cash_order(2), 'active')$$,
  'P0001', 'Full payment required', 'one dong short blocks handover');
select public.record_manual_payment(pg_temp.cash_order(2), 'full', gen_random_uuid(), pg_temp.revision(2));
select lives_ok($$select public.transition_booking(pg_temp.cash_order(2), 'active')$$,
  'the exact gross total unlocks handover');
select public.transition_booking(pg_temp.cash_order(2), 'returning');
set local role postgres;
select public.apply_sepay_payment('cash-surplus', 7, 'AIR-261231-00000002', '{}');
set local role authenticated;
select public.transition_booking(pg_temp.cash_order(2), 'completed');
select throws_ok($$select public.transition_booking(pg_temp.cash_order(2), 'completed')$$,
  'P0001', 'Invalid booking state transition', 'completion cannot be repeated');
select ok((select count(*) = 1 and sum(amount_vnd) = 30000 from public.payments
  where order_id = pg_temp.cash_order(2) and kind = 'deposit_refund' and status = 'pending'),
  'a single deposit refund is capped at the deposit, excluding overpayment');
select public.complete_deposit_refund((select id from public.payments where order_id = pg_temp.cash_order(2)
  and kind = 'deposit_refund'));
select ok((select collected_vnd = 115007 and overpaid_vnd = 7 and not can_collect
  from public.order_financial_summary(array[pg_temp.cash_order(2)])),
  'the surplus remains visible for reconciliation after paying out the deposit');

-- Đơn cũ còn thiếu tiền vẫn nhận trả được và có thể thu bù.
select lives_ok($$select public.transition_booking(pg_temp.cash_order(7), 'returning')$$,
  'cash shortage cannot block receiving the device');
select throws_ok($$select public.transition_booking(pg_temp.cash_order(7), 'completed')$$,
  'P0001', 'Full payment required', 'an unpaid return cannot be closed');
select public.record_manual_payment(pg_temp.cash_order(7), 'full', gen_random_uuid(), pg_temp.revision(7));
select lives_ok($$select public.transition_booking(pg_temp.cash_order(7), 'completed')$$,
  'settling a returning order allows closure');
select throws_ok($$select public.transition_booking(pg_temp.cash_order(8), 'completed')$$,
  'P0001', 'Full payment required', 'overdue cannot bypass settlement by skipping returning');
select public.record_manual_payment(pg_temp.cash_order(8), 'full', gen_random_uuid(), pg_temp.revision(8));
set local role postgres;
update public.orders set payment_state = 'unpaid' where id = pg_temp.cash_order(8);
set local role authenticated;
select lives_ok($$select public.transition_booking(pg_temp.cash_order(8), 'completed')$$,
  'settling overdue permits direct closure');
select is((select amount_vnd from public.payments where order_id = pg_temp.cash_order(8)
  and kind = 'deposit_refund' and status = 'pending'), 30000::bigint,
  'a fully settled legacy ledger triggers its deposit refund despite a stale unpaid flag');
select lives_ok($$select public.transition_booking(pg_temp.cash_order(12), 'returning')$$,
  'overdue devices can be received before collecting money');
select lives_ok($$select public.record_manual_payment(pg_temp.cash_order(9), 'full', gen_random_uuid(), pg_temp.revision(9))$$,
  'a legacy active rental can be settled');
select lives_ok($$select public.transition_booking(pg_temp.cash_order(10), 'delivering')$$,
  'zero deposit permits dispatch without a payment');
select throws_ok($$select public.record_manual_payment(pg_temp.cash_order(10), 'deposit',
  gen_random_uuid(), pg_temp.revision(10))$$, 'P0001', 'Manual payment not allowed', 'no zero-value deposit receipt');
select public.record_manual_payment(pg_temp.cash_order(11), 'full', gen_random_uuid(), pg_temp.revision(11));
select public.transition_booking(pg_temp.cash_order(11), 'cancelled');
select is((select amount_vnd from public.payments where order_id = pg_temp.cash_order(11)
  and kind = 'cancellation_refund' and status = 'pending'), 115000::bigint,
  'cancellation after cash collection refunds all settled receipts');

select * from finish();
rollback;
