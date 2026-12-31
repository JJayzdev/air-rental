-- Kiểm thử củng cố vòng đời thanh toán và hoàn cọc (202611080003_payment_lifecycle_hardening).
create extension if not exists pgtap with schema extensions;
begin;
select plan(13);
set local role postgres;

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('e4000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
    'hardening-customer@example.invalid', '', now(), '{}', '{}', now(), now()),
  ('e4000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
    'hardening-staff@example.invalid', '', now(), '{}', '{}', now(), now());
update public.profiles set role = 'staff' where id = 'e4000000-0000-4000-8000-000000000002';

-- 1. B4: external_id > 120 ký tự và số tiền > 10^12 trả ignored thay vì lỗi.
select is(
  public.apply_sepay_payment(repeat('x', 121), 50000, 'AIR-261108-00000011', '{"id":1}'::jsonb) ->> 'status',
  'ignored',
  'overlong external_id is ignored without raising 500'
);
select is(
  public.apply_sepay_payment('hardening-huge', 1000000000001, 'AIR-261108-00000011', '{"id":2}'::jsonb) ->> 'status',
  'ignored',
  'out-of-range amount is ignored without raising 500'
);

-- 2. B5: đơn pending còn hạn (30 phút) nhận đủ cọc được gia hạn thêm 24 giờ.
insert into public.orders(id, code, user_id, state, fulfillment, customer_name, customer_phone,
    delivery_address, subtotal_vnd, deposit_vnd, idempotency_key, request_hash, expires_at)
values
  ('e4100000-0000-4000-8000-000000000001', 'AIR-261108-00000011',
    'e4000000-0000-4000-8000-000000000001', 'pending', 'pickup', 'Hardening Customer', '0912345678',
    'Pickup', 100000, 30000, gen_random_uuid(), 'hardening-1', now() + interval '30 minutes'),
  ('e4100000-0000-4000-8000-000000000002', 'AIR-261108-00000012',
    'e4000000-0000-4000-8000-000000000001', 'returning', 'pickup', 'Hardening Customer', '0912345678',
    'Pickup', 100000, 30000, gen_random_uuid(), 'hardening-2', now() + interval '1 day'),
  ('e4100000-0000-4000-8000-000000000003', 'AIR-261108-00000013',
    'e4000000-0000-4000-8000-000000000001', 'returning', 'pickup', 'Hardening Customer', '0912345678',
    'Pickup', 100000, 30000, gen_random_uuid(), 'hardening-3', now() + interval '1 day');

select public.apply_sepay_payment('hardening-partial', 10000, 'AIR-261108-00000011', '{}');
select is((select expires_at from public.orders where code = 'AIR-261108-00000011'),
  now() + interval '30 minutes', 'partial deposit does not extend the hold');
select is(
  public.apply_sepay_payment('hardening-dep-1', 20000, 'CK AIR-261108-00000011', '{"id":3}'::jsonb) ->> 'paymentState',
  'deposit_paid',
  'paying deposit marks pending order as deposit_paid'
);
select ok(
  (select expires_at >= now() + interval '24 hours' from public.orders where id = 'e4100000-0000-4000-8000-000000000001'),
  'paying deposit extends unexpired pending hold to at least 24 hours'
);

-- Mô phỏng thời gian trôi qua sau lần gia hạn đầu tiên.
update public.orders set expires_at = now() + interval '2 hours' where code = 'AIR-261108-00000011';
select public.apply_sepay_payment('hardening-extra', 1, 'AIR-261108-00000011', '{}');
select is((select expires_at from public.orders where code = 'AIR-261108-00000011'),
  now() + interval '2 hours', 'another transfer cannot extend deposit_paid hold');
select public.apply_sepay_payment('hardening-full', 99999, 'AIR-261108-00000011', '{}');
select is((select expires_at from public.orders where code = 'AIR-261108-00000011'),
  now() + interval '2 hours', 'reaching paid does not renew an already extended hold');

insert into public.orders(code, user_id, fulfillment, customer_name, customer_phone,
    delivery_address, subtotal_vnd, deposit_vnd, idempotency_key, request_hash, expires_at)
select 'AIR-261108-00000014', user_id, fulfillment, customer_name, customer_phone,
    delivery_address, subtotal_vnd, deposit_vnd, gen_random_uuid(), 'hardening-4', now() - interval '1 minute'
from public.orders where code = 'AIR-261108-00000011';
select public.apply_sepay_payment('hardening-late', 30000, 'AIR-261108-00000014', '{}');
select is((select expires_at from public.orders where code = 'AIR-261108-00000014'),
  now() - interval '1 minute', 'late payment cannot revive a hold');
select is(public.apply_sepay_payment('hardening-late', 30000, 'AIR-261108-00000014', '{}')->>'status',
  'duplicate', 'repeated webhook remains idempotent');

-- 3. B3: hoàn thành đơn khi mới chỉ trả cọc (chưa trả tiền thuê) không tạo khoản hoàn cọc.
select public.apply_sepay_payment('hardening-dep-2', 30000, 'CK AIR-261108-00000012', '{"id":4}'::jsonb);
set local role authenticated;
select set_config('request.jwt.claim.sub', 'e4000000-0000-4000-8000-000000000002', true);
select lives_ok($$select public.transition_booking('e4100000-0000-4000-8000-000000000002', 'completed')$$,
  'staff completes order with only deposit paid');
set local role postgres;
select is(
  (select count(*)::integer from public.payments where order_id = 'e4100000-0000-4000-8000-000000000002' and kind = 'deposit_refund'),
  0,
  'no deposit refund is created when collected amount does not cover rental total'
);

-- 4. B3: hoàn thành đơn đã trả vượt tiền thuê (115.000 cho thuê 100.000 + cọc 30.000) chỉ hoàn phần dư 15.000.
select public.apply_sepay_payment('hardening-part-3', 115000, 'CK AIR-261108-00000013', '{"id":5}'::jsonb);
set local role authenticated;
select set_config('request.jwt.claim.sub', 'e4000000-0000-4000-8000-000000000002', true);
select lives_ok($$select public.transition_booking('e4100000-0000-4000-8000-000000000003', 'completed')$$,
  'staff completes partially overpaid order');
set local role postgres;
select is(
  (select amount_vnd from public.payments where order_id = 'e4100000-0000-4000-8000-000000000003' and kind = 'deposit_refund'),
  15000::bigint,
  'refund equals only the excess above rental total, capped at deposit'
);

select * from finish();
rollback;
