-- DEMO DATA for the admin reports, waiters and bills. Do not run on a database with real customers
-- unless you are happy to clean it up afterwards (see the cleanup block at the bottom).
--
-- Everything added here is easy to recognise and remove:
--   * customers: phones 0900000001 to 0900000012
--   * waiters: names start with "Demo "
--   * bills: references start with "DEMO-"
--   * stamp scans: bucket numbers from 9000000000 upward

do $$
begin
  if exists (select 1 from waiters where name like 'Demo %') then
    raise exception 'DEMO_ALREADY_SEEDED';
  end if;
end $$;

-- Customers (12) with stamp history that matches their totals.
insert into customers (phone, first_name, stamps, total_stamps_earned, free_drinks_redeemed, created_at, updated_at)
values
  ('0900000001', 'Hanna',   3, 11, 1, now() - interval '40 days', now()),
  ('0900000002', 'Abel',    7,  7, 0, now() - interval '30 days', now()),
  ('0900000003', 'Selam',   5,  9, 1, now() - interval '28 days', now()),
  ('0900000004', 'Dawit',   1,  4, 0, now() - interval '20 days', now()),
  ('0900000005', 'Meron',   6,  13, 1, now() - interval '18 days', now()),
  ('0900000006', 'Yonas',   2,  2, 0, now() - interval '12 days', now()),
  ('0900000007', 'Tigist',  4,  8, 0, now() - interval '9 days', now()),
  ('0900000008', 'Biruk',   7, 14, 1, now() - interval '7 days', now()),
  ('0900000009', 'Eden',    0,  3, 0, now() - interval '5 days', now()),
  ('0900000010', 'Samuel',  3,  3, 0, now() - interval '3 days', now()),
  ('0900000011', 'Rahel',   5,  5, 0, now() - interval '2 days', now()),
  ('0900000012', 'Kaleb',   1,  1, 0, now() - interval '1 day', now())
on conflict (phone) do nothing;

-- Stamp scans spread over the last 14 days (about 45% of days per customer).
insert into stamp_scans (phone, bucket, scanned_at)
select picks.phone,
       9000000000 + row_number() over (order by picks.phone, picks.n),
       picks.ts
  from (
    select c.phone,
           gs as n,
           now() - (random() * 13.5 * interval '1 day') as ts
      from customers c
      cross join generate_series(1, 14) gs
     where c.phone like '090000%'
       and random() < 0.45
  ) picks
on conflict (phone, bucket) do nothing;

-- Demo waiters.
insert into waiters (name, phone, active, created_at)
values
  ('Demo Hanna W', '0911000001', true, now() - interval '60 days'),
  ('Demo Abel W', '0911000002', true, now() - interval '60 days'),
  ('Demo Selam W', '0911000003', true, now() - interval '45 days'),
  ('Demo Dawit W', '0911000004', true, now() - interval '30 days'),
  ('Demo Meron W', '0911000005', false, now() - interval '20 days');

-- Closed shifts for the last 14 days, plus two waiters currently on shift.
insert into waiter_shifts (waiter_id, checked_in_at, checked_out_at)
select w.id,
       (date_trunc('day', now() at time zone 'Africa/Addis_Ababa') - (d * interval '1 day')) at time zone 'Africa/Addis_Ababa' + interval '8 hours' + (random() * interval '90 minutes'),
       (date_trunc('day', now() at time zone 'Africa/Addis_Ababa') - (d * interval '1 day')) at time zone 'Africa/Addis_Ababa' + interval '15 hours' + (random() * interval '60 minutes')
  from waiters w
  cross join generate_series(1, 14) d
 where w.name like 'Demo %'
   and w.name <> 'Demo Meron W'
   and random() < 0.6;

insert into waiter_shifts (waiter_id, checked_in_at)
select id, now() - interval '2 hours'
  from waiters
 where name in ('Demo Hanna W', 'Demo Selam W')
on conflict do nothing;

-- Bills over the last 14 days: a mix of cash, Telebirr and CBE; most verified, a few pending today.
insert into bills (table_label, waiter_id, amount_etb, method, reference, status, created_at, verified_at)
select b.table_label,
       (select id from waiters where name like 'Demo %' and active order by random() limit 1),
       b.amount_etb,
       b.method,
       'DEMO-' || lpad(b.n::text, 4, '0'),
       b.status,
       b.created_at,
       case when b.status = 'pending' then null else b.created_at + interval '5 minutes' end
  from (
    select n,
           'Table ' || (1 + floor(random() * 8))::int as table_label,
           (60 + floor(random() * 26) * 10)::int as amount_etb,
           case when random() < 0.4 then 'cash' when random() < 0.6 then 'telebirr' else 'cbe' end as method,
           created_at,
           case
             when random() < 0.4 then 'paid'
             when created_at > now() - interval '1 day' and random() < 0.25 then 'pending'
             else 'verified'
           end as status
      from (
        select n, now() - (random() * 13.5 * interval '1 day') as created_at
          from generate_series(1, 70) n
      ) base
  ) b;

-- Cleanup: run these to remove everything the demo seed added (safe to run more than once).
-- delete from bills where reference like 'DEMO-%';
-- delete from waiter_shifts where waiter_id in (select id from waiters where name like 'Demo %');
-- delete from waiters where name like 'Demo %';
-- delete from stamp_scans where bucket >= 9000000000;
-- delete from customers where phone like '090000%';
