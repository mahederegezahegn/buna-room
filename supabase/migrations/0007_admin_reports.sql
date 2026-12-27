-- Admin reports: one PIN-checked call for the Reports page.
-- Covers the last N days (Addis Ababa calendar days, inclusive of today).
-- Collected = bills marked paid or verified. Pending = bills still waiting for verification.

create or replace function admin_reports(p_pin text, p_days integer default 14)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  days integer := greatest(1, least(coalesce(p_days, 14), 90));
  today date := (now() at time zone 'Africa/Addis_Ababa')::date;
  from_day date := (now() at time zone 'Africa/Addis_Ababa')::date - (greatest(1, least(coalesce(p_days, 14), 90)) - 1);
  start_ts timestamptz := from_day::timestamp at time zone 'Africa/Addis_Ababa';
  end_ts timestamptz := (today + 1)::timestamp at time zone 'Africa/Addis_Ababa';
  result json;
begin
  perform check_admin_pin(p_pin);

  with series as (
    select d::date as day
      from generate_series(from_day::timestamp, today::timestamp, interval '1 day') d
  ),
  bill_days as (
    select (created_at at time zone 'Africa/Addis_Ababa')::date as day,
           count(*) filter (where status in ('paid', 'verified')) as bills,
           coalesce(sum(amount_etb) filter (where status in ('paid', 'verified')), 0) as collected,
           coalesce(sum(amount_etb) filter (where status = 'pending'), 0) as pending
      from bills
     where created_at >= start_ts and created_at < end_ts
     group by 1
  ),
  stamp_days as (
    select (scanned_at at time zone 'Africa/Addis_Ababa')::date as day, count(*) as stamps
      from stamp_scans
     where scanned_at >= start_ts and scanned_at < end_ts
     group by 1
  ),
  daily as (
    select s.day,
           coalesce(b.bills, 0) as bills,
           coalesce(b.collected, 0) as collected,
           coalesce(b.pending, 0) as pending,
           coalesce(st.stamps, 0) as stamps
      from series s
      left join bill_days b on b.day = s.day
      left join stamp_days st on st.day = s.day
  )
  select json_build_object(
    'from', from_day,
    'to', today,
    'days', days,
    'daily', (
      select coalesce(json_agg(json_build_object(
        'day', d.day,
        'bills', d.bills,
        'collectedEtb', d.collected,
        'pendingEtb', d.pending,
        'stamps', d.stamps
      ) order by d.day), '[]'::json)
        from daily d
    ),
    'methods', (
      select coalesce(json_agg(m order by m."collectedEtb" desc), '[]'::json) from (
        select bl.method, count(*) as bills, sum(bl.amount_etb) as "collectedEtb"
          from bills bl
         where bl.created_at >= start_ts and bl.created_at < end_ts
           and bl.status in ('paid', 'verified')
         group by bl.method
      ) m
    ),
    'waiters', (
      select coalesce(json_agg(w order by w."collectedEtb" desc), '[]'::json) from (
        select coalesce(wt.name, 'Unassigned') as name,
               count(*) as bills,
               sum(bl.amount_etb) as "collectedEtb"
          from bills bl
          left join waiters wt on wt.id = bl.waiter_id
         where bl.created_at >= start_ts and bl.created_at < end_ts
           and bl.status in ('paid', 'verified')
         group by coalesce(wt.name, 'Unassigned')
      ) w
    ),
    'totals', json_build_object(
      'collectedEtb', (select coalesce(sum(amount_etb), 0) from bills
                        where created_at >= start_ts and created_at < end_ts and status in ('paid', 'verified')),
      'pendingEtb', (select coalesce(sum(amount_etb), 0) from bills
                      where created_at >= start_ts and created_at < end_ts and status = 'pending'),
      'bills', (select count(*) from bills
                 where created_at >= start_ts and created_at < end_ts and status in ('paid', 'verified')),
      'pendingBills', (select count(*) from bills
                        where created_at >= start_ts and created_at < end_ts and status = 'pending'),
      'stamps', (select count(*) from stamp_scans where scanned_at >= start_ts and scanned_at < end_ts),
      'newCustomers', (select count(*) from customers where created_at >= start_ts and created_at < end_ts),
      'activeCustomers', (select count(distinct phone) from stamp_scans where scanned_at >= start_ts and scanned_at < end_ts)
    )
  ) into result;

  return result;
end;
$$;

grant execute on function admin_reports(text, integer) to anon, authenticated;
