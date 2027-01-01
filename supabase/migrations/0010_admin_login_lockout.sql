-- Admin sign-in: lock an account for 15 minutes after 5 wrong passwords in a row.
-- Written only by the admin-auth Edge Function (service role). Clients cannot read or write it.
--
-- Also retires the old staff PIN. Nothing reads it since migration 0009 (the admin functions
-- check session tokens now), so the stored value is removed.

create table if not exists admin_login_failures (
  phone text primary key,
  failures integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table admin_login_failures enable row level security;

delete from cafe_secrets where name = 'admin_pin';
