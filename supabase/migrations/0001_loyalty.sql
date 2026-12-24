-- Buna Room loyalty schema (Supabase / Postgres).
--
-- Security model
--  * Tables have row-level security ON and NO policies, so the public anon key cannot read or
--    write them directly.
--  * The app only calls the SECURITY DEFINER functions below (via supabase.rpc).
--  * The rotating stamp code is an HMAC of the time bucket with a secret that lives in
--    cafe_secrets and is never returned to clients.

create extension if not exists pgcrypto;

-- Secret used to derive rotating stamp codes. Generated once; never exposed.
create table if not exists cafe_secrets (
  name text primary key,
  value text not null
);
alter table cafe_secrets enable row level security;
insert into cafe_secrets (name, value)
values ('stamp_key', encode(gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

create table if not exists customers (
  phone text primary key check (phone ~ '^0[79][0-9]{8}$'),
  first_name text not null check (char_length(first_name) between 1 and 40),
  stamps integer not null default 0 check (stamps between 0 and 7),
  total_stamps_earned integer not null default 0,
  free_drinks_redeemed integer not null default 0,
  spins_completed integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table customers enable row level security;

-- One row per (customer, 60-second bucket) so a code can only be scanned once per customer.
create table if not exists stamp_scans (
  phone text not null references customers (phone) on delete cascade,
  bucket bigint not null,
  scanned_at timestamptz not null default now(),
  primary key (phone, bucket)
);
alter table stamp_scans enable row level security;

create index if not exists stamp_scans_bucket_idx on stamp_scans (bucket);

-- 6-character code from the bucket. Alphabet has no I, O, 0, 1 (same as the app).
create or replace function stamp_code_for_bucket(p_bucket bigint)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  key text;
  mac bytea;
  out text := '';
  i integer;
begin
  select value into key from cafe_secrets where name = 'stamp_key';
  mac := hmac(convert_to(p_bucket::text || ':STAMP', 'UTF8'), convert_to(key, 'UTF8'), 'sha256');
  for i in 0..5 loop
    out := out || substr(alphabet, (get_byte(mac, i) % 32) + 1, 1);
  end loop;
  return out;
end;
$$;

-- Current bucket: one bucket is 60 seconds, as in the app.
create or replace function current_stamp_bucket()
returns bigint
language sql
stable
as $$
  select floor(extract(epoch from now()) / 60)::bigint;
$$;

-- What the counter screen shows right now. Returns the code and seconds left in the window.
create or replace function current_stamp_code()
returns json
language sql
security definer
set search_path = public, extensions
as $$
  select json_build_object(
    'code', stamp_code_for_bucket(current_stamp_bucket()),
    'bucket', current_stamp_bucket(),
    'secondsLeft', 60 - (floor(extract(epoch from now())) % 60)::int
  );
$$;

-- Public read of one customer by phone (returns no rows when the phone is unknown).
create or replace function get_customer(p_phone text)
returns setof customers
language sql
security definer
set search_path = public
as $$
  select * from customers where phone = p_phone;
$$;

create or replace function register_customer(p_phone text, p_first_name text)
returns customers
language plpgsql
security definer
set search_path = public
as $$
declare
  row customers;
begin
  insert into customers (phone, first_name)
  values (p_phone, trim(p_first_name))
  returning * into row;
  return row;
exception
  when unique_violation then
    raise exception 'PHONE_TAKEN' using errcode = 'P0001';
end;
$$;

-- Awards one stamp for a scanned code. Accepts the current bucket and the previous one (grace).
create or replace function award_stamp(p_phone text, p_code text)
returns customers
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  now_bucket bigint := current_stamp_bucket();
  matched bigint := null;
  row customers;
begin
  if upper(p_code) = stamp_code_for_bucket(now_bucket) then
    matched := now_bucket;
  elsif upper(p_code) = stamp_code_for_bucket(now_bucket - 1) then
    matched := now_bucket - 1;
  else
    raise exception 'CODE_INVALID_OR_EXPIRED' using errcode = 'P0001';
  end if;

  select * into row from customers where phone = p_phone for update;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0001';
  end if;

  begin
    insert into stamp_scans (phone, bucket) values (p_phone, matched);
  exception
    when unique_violation then
      raise exception 'CODE_ALREADY_USED' using errcode = 'P0001';
  end;

  update customers
     set stamps = least(7, stamps + 1),
         total_stamps_earned = total_stamps_earned + 1,
         updated_at = now()
   where phone = p_phone
   returning * into row;
  return row;
end;
$$;

-- Cashes in a full card (7 stamps) for a free drink.
create or replace function redeem_free_drink(p_phone text)
returns customers
language plpgsql
security definer
set search_path = public
as $$
declare
  row customers;
begin
  update customers
     set stamps = 0,
         free_drinks_redeemed = free_drinks_redeemed + 1,
         updated_at = now()
   where phone = p_phone and stamps >= 7
   returning * into row;
  if not found then
    raise exception 'NOT_ENOUGH_STAMPS' using errcode = 'P0001';
  end if;
  return row;
end;
$$;

-- Lets only the functions above run; nothing else is reachable with the anon key.
revoke all on all tables in schema public from anon, authenticated;
revoke all on cafe_secrets from anon, authenticated;
grant execute on function current_stamp_code() to anon, authenticated;
grant execute on function get_customer(text) to anon, authenticated;
grant execute on function register_customer(text, text) to anon, authenticated;
grant execute on function award_stamp(text, text) to anon, authenticated;
-- redeem_free_drink is NOT granted to anon: free drinks are redeemed by staff via admin_redeem_free_drink.

-- ---------------------------------------------------------------------------
-- Admin (staff) functions. Each one checks the admin PIN on the server.
-- Set the PIN once in the SQL editor, e.g.:
--   insert into cafe_secrets (name, value) values ('admin_pin', 'CHOOSE-A-LONG-PIN');
-- ---------------------------------------------------------------------------

create or replace function check_admin_pin(p_pin text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  stored text;
begin
  select value into stored from cafe_secrets where name = 'admin_pin';
  if stored is null then
    raise exception 'ADMIN_PIN_NOT_SET' using errcode = 'P0001';
  end if;
  if p_pin is distinct from stored then
    raise exception 'ADMIN_PIN_WRONG' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function admin_list_customers(p_pin text)
returns setof customers
language plpgsql
security definer
set search_path = public
as $$
begin
  perform check_admin_pin(p_pin);
  return query select * from customers order by updated_at desc;
end;
$$;

create or replace function admin_add_stamp(p_pin text, p_phone text)
returns customers
language plpgsql
security definer
set search_path = public
as $$
declare
  row customers;
begin
  perform check_admin_pin(p_pin);
  update customers
     set stamps = least(7, stamps + 1),
         total_stamps_earned = total_stamps_earned + 1,
         updated_at = now()
   where phone = p_phone
   returning * into row;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return row;
end;
$$;

create or replace function admin_redeem_free_drink(p_pin text, p_phone text)
returns customers
language plpgsql
security definer
set search_path = public
as $$
begin
  perform check_admin_pin(p_pin);
  return redeem_free_drink(p_phone);
end;
$$;

revoke all on function check_admin_pin(text) from anon, authenticated;
grant execute on function admin_list_customers(text) to anon, authenticated;
grant execute on function admin_add_stamp(text, text) to anon, authenticated;
grant execute on function admin_redeem_free_drink(text, text) to anon, authenticated;
