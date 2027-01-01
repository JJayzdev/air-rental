create extension if not exists pgtap with schema extensions;
begin;
select plan(12);
set local timezone = 'Asia/Ho_Chi_Minh';
insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data)
values ('c2200000-0000-4000-8000-000000000001', 'fleet-staff@example.invalid','{}','{}');
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
select ok(not has_function_privilege('anon','public.unit_operational_status(uuid[])','execute'),
  'anonymous cannot inspect fleet');
select throws_ok('select * from public.unit_operational_status()', '42501', null, 'customer cannot inspect fleet');
update public.profiles set role='staff' where id=auth.uid();
create temp table baseline on commit drop as select * from public.admin_dashboard();
grant select on baseline to authenticated;

insert into public.categories(id,slug,name) values ('c2200000-0000-4000-8000-000000000002','fleet-check','Fleet');
insert into public.products(id,category_id,slug,name,price_per_day_vnd,deposit_vnd,state,is_sample)
values ('c2200000-0000-4000-8000-000000000003','c2200000-0000-4000-8000-000000000002',
  'fleet-product','Fleet',10000,0,'active',false);
insert into public.product_units(product_id,asset_tag,ready_on,state)
select 'c2200000-0000-4000-8000-000000000003','OPS-'||n,
  current_date + case when n in (8,9) then 2 else 0 end,
  (case n when 10 then 'maintenance' when 11 then 'retired' else 'available' end)::public.unit_state
from generate_series(1,12) n;

-- One expired hold, one future-only unit and an overdue unit also booked in the future.
do $$
declare
  x record;
  oid uuid;
  iid uuid;
  uid uuid;
begin
  for x in select * from (values
    (1,'pending',0),(2,'confirmed',1),(3,'delivering',0),(4,'active',0),
    (5,'active',-5),(6,'returning',0),(7,'pending',0),(8,'completed',0),
    (12,'confirmed',5),(5,'confirmed',8)
  ) as f(n,s,delta) loop
    select id into uid from public.product_units where asset_tag='OPS-'||x.n;
    insert into public.orders(code,user_id,state,fulfillment,customer_name,customer_phone,
      delivery_address,subtotal_vnd,deposit_vnd,idempotency_key,request_hash,expires_at)
    values ('AIR-OPS-'||x.n||'-'||x.s,auth.uid(),x.s::public.order_state,'pickup','Fleet test',
      '0912345678','',10000,0,gen_random_uuid(),'ops',now()+case when x.n=7 then -interval '1 hour'
      else interval '1 hour' end) returning id into oid;
    insert into public.order_items(order_id,unit_id,product_id,rental_period,price_per_day_vnd,rental_days,line_total_vnd)
    values (oid,uid,'c2200000-0000-4000-8000-000000000003',
      daterange(current_date+x.delta,current_date+x.delta+1),10000,1,10000) returning id into iid;
    insert into public.reservations(order_id,order_item_id,unit_id,state,blocked_period)
    values (oid,iid,uid,(case when x.s in ('pending','completed') then x.s else 'confirmed' end)::public.reservation_state,
      daterange(current_date+x.delta,current_date+x.delta+2));
  end loop;
end $$;
set local role authenticated;
create temp table fleet on commit drop as
select * from public.unit_operational_status() where product_id='c2200000-0000-4000-8000-000000000003';
select is((select count(*) from fleet),12::bigint,'one row per unit with multiple reservations');
select is((select array_agg(operational_status order by substring(asset_tag from 5)::int) from fleet),
  array['held','reserved','delivering','active','overdue','returning','ready','cleaning','not_ready',
    'maintenance','retired','ready'],'custody, cleanup, expired hold and booking buffer');
select is((select next_booking from fleet where asset_tag='OPS-12'),current_date+5,'future booking shown separately');
select is((select count(*) from public.unit_operational_status(array[(select id from fleet where asset_tag='OPS-5')])),
  1::bigint,'assigned unit filter');
select is((select available_units from public.admin_dashboard()),(select available_units+2 from baseline),
  'dashboard counts only rentable units today');
select is((select sum(value::int) from public.admin_dashboard() d, lateral jsonb_each_text(d.unit_counts)),
  (select count(*) from public.unit_operational_status()),'dashboard histogram does not double count');
select is((select available from public.booking_calendar(
  '[{"productId":"c2200000-0000-4000-8000-000000000003","quantity":2}]',current_date,current_date)),
  true,'calendar allows two ready units');
select is((select available from public.booking_calendar(
  '[{"productId":"c2200000-0000-4000-8000-000000000003","quantity":3}]',current_date,current_date)),
  false,'calendar agrees with dashboard capacity');
reset role;
update public.products set is_sample=true where id='c2200000-0000-4000-8000-000000000003';
select is((select operational_status from public.unit_operational_status() where asset_tag='OPS-12'),
  'unlisted','sample cannot be rented');
select is((select available_units from public.admin_dashboard()),(select available_units from baseline),
  'sample stock excluded from ready count');
select * from finish();
rollback;
