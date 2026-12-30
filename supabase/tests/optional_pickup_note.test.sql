create extension if not exists pgtap with schema extensions;
begin;
select plan(5);

insert into public.categories(id, slug, name) values ('50000000-0000-0000-0000-000000000001', 'gd2-test', 'GĐ2 test');
insert into public.products(id, category_id, slug, name, price_per_day_vnd, deposit_vnd, state)
values
  ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'gd2-a', 'GĐ2 A', 10000, 50000, 'active'),
  ('51000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'gd2-b', 'GĐ2 B', 20000, 30000, 'active'),
  ('51000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000001', 'gd2-empty', 'GĐ2 empty', 15000, 25000, 'active'),
  ('51000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000001', 'gd2-calendar', 'GĐ2 calendar', 12000, 35000, 'active');
insert into public.product_units(id, product_id, asset_tag)
values
  ('52000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'GD2-A-01'),
  ('52000000-0000-0000-0000-000000000002', '51000000-0000-0000-0000-000000000001', 'GD2-A-02'),
  ('52000000-0000-0000-0000-000000000003', '51000000-0000-0000-0000-000000000002', 'GD2-B-01'),
  ('52000000-0000-0000-0000-000000000004', '51000000-0000-0000-0000-000000000004', 'GD2-CAL-01'),
  ('52000000-0000-0000-0000-000000000005', '51000000-0000-0000-0000-000000000004', 'GD2-CAL-02');
insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('53000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'gd2-customer1@example.invalid', '', now(), '{}', '{}', now(), now()),
  ('53000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'gd2-customer2@example.invalid', '', now(), '{}', '{}', now(), now()),
  ('53000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'gd2-staff@example.invalid', '', now(), '{}', '{}', now(), now());
set local role authenticated;
select set_config('request.jwt.claim.sub', '53000000-0000-0000-0000-000000000001', true);
select lives_ok($$select * from public.create_multi_product_booking(
  '54000000-0000-4000-8000-000000000000', '[{"productId":"51000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '2099-07-01', '2099-07-01', 'pickup', 'Customer One', '0912345678', '')$$, 'empty pickup note');
select lives_ok($$select * from public.create_multi_product_booking(
  '54000000-0000-4000-8000-000000000000', '[{"productId":"51000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '2099-07-01', '2099-07-01', 'pickup', 'Customer One', '0912345678', '   ')$$, 'same-key retry with trimmed note');
select lives_ok($$select * from public.create_multi_product_booking(
  '54000000-0000-4000-8000-000000000002', '[{"productId":"51000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '2099-07-04', '2099-07-04', 'pickup', 'Customer One', '0912345678', 'A')$$, 'short pickup note');
select throws_ok($$select * from public.create_multi_product_booking(
  '54000000-0000-4000-8000-000000000003', '[{"productId":"51000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '2099-07-06', '2099-07-06', 'delivery', 'Customer One', '0912345678', ' abc ')$$, 'P0001', 'Invalid customer details', 'short delivery address');
select throws_ok($$select * from public.create_multi_product_booking(
  '54000000-0000-4000-8000-000000000004', '[{"productId":"51000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '2099-07-08', '2099-07-08', 'pickup', 'Customer One', '0912345678', repeat('a',501))$$, 'P0001', 'Invalid customer details', 'oversize pickup note');
select * from finish();
rollback;
