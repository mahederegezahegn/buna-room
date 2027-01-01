-- Web admin signs in with a phone and password from the same `employees` table the mobile app uses.
--
-- * employees.is_admin marks who may open the manager portal.
-- * admin_sessions holds a hash of each manager session token (never the token itself).
-- * check_admin_pin now accepts a valid manager session token. The admin RPCs keep their
--   parameter name (p_pin) so their signatures do not change; the web app sends the token there.
-- * The old staff PIN is no longer accepted by any admin function.

alter table employees add column if not exists is_admin boolean not null default false;

create table if not exists admin_sessions (
  token_hash text primary key,
  employee_id uuid not null references employees (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table admin_sessions enable row level security;

create or replace function check_admin_pin(p_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_pin is null or p_pin = '' then
    raise exception 'ADMIN_PIN_WRONG' using errcode = 'P0001';
  end if;

  delete from admin_sessions where expires_at < now();

  if not exists (
    select 1
      from admin_sessions s
     where s.token_hash = encode(extensions.digest(p_pin, 'sha256'), 'hex')
       and s.expires_at > now()
  ) then
    raise exception 'ADMIN_PIN_WRONG' using errcode = 'P0001';
  end if;
end;
$$;
