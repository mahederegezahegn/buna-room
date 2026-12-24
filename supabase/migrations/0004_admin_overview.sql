-- Admin overview: one PIN-checked call for the admin dashboard.
-- Returns totals, today's stamps (Addis Ababa day) and the latest stamp activity.
-- Same security model as 0001: tables stay locked; only this SECURITY DEFINER function reads them.

create or replace function admin_overview(p_pin text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  day_start timestamptz;
  result json;
begin
  perform check_admin_pin(p_pin);

  day_start := (now() at time zone 'Africa/Addis_Ababa')::date::timestamp at time zone 'Africa/Addis_Ababa';

  select json_build_object(
    'customers', (select count(*) from customers),
    'readyToRedeem', (select count(*) from customers where stamps >= 7),
    'stampsGiven', (select coalesce(sum(total_stamps_earned), 0) from customers),
    'freeDrinksRedeemed', (select coalesce(sum(free_drinks_redeemed), 0) from customers),
    'stampsToday', (select count(*) from stamp_scans where scanned_at >= day_start),
    'recent', (
      select coalesce(json_agg(r order by r.scanned_at desc), '[]'::json)
        from (
          select c.phone, c.first_name as "firstName", s.scanned_at as "scannedAt"
            from stamp_scans s
            join customers c on c.phone = s.phone
           order by s.scanned_at desc
           limit 8
        ) r
    )
  ) into result;

  return result;
end;
$$;

grant execute on function admin_overview(text) to anon, authenticated;
