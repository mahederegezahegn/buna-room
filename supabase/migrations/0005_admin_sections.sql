-- Admin sections: menu, lounge games, waiters and shifts, bills and payments.
-- Same security model as 0001: tables are locked (RLS on, no policies). Admin writes go through
-- SECURITY DEFINER functions that check the staff PIN. Two public read functions let the customer
-- app read the menu and game switches.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists menu_items (
  id text primary key check (char_length(id) between 1 and 60),
  name text not null check (char_length(name) between 1 and 80),
  amharic_name text,
  description text not null default '',
  category text not null check (category in ('Hot Drinks', 'Cold Drinks', 'Snacks & Bites')),
  price_etb integer not null check (price_etb > 0),
  available boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table menu_items enable row level security;

create table if not exists game_settings (
  game_key text primary key,
  group_name text not null check (group_name in ('digital', 'lounge')),
  label text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table game_settings enable row level security;

create table if not exists waiters (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table waiters enable row level security;

create table if not exists waiter_shifts (
  id uuid primary key default gen_random_uuid(),
  waiter_id uuid not null references waiters (id) on delete cascade,
  checked_in_at timestamptz not null default now(),
  checked_out_at timestamptz
);
alter table waiter_shifts enable row level security;
-- At most one open shift per waiter.
create unique index if not exists waiter_one_open_shift on waiter_shifts (waiter_id) where checked_out_at is null;

create table if not exists bills (
  id uuid primary key default gen_random_uuid(),
  bill_no bigint generated always as identity,
  table_label text not null default '' check (char_length(table_label) <= 30),
  waiter_id uuid references waiters (id) on delete set null,
  amount_etb integer not null check (amount_etb > 0),
  method text not null check (method in ('cbe', 'telebirr', 'cash')),
  reference text not null default '' check (char_length(reference) <= 60),
  status text not null default 'pending' check (status in ('pending', 'verified', 'paid')),
  created_at timestamptz not null default now(),
  verified_at timestamptz
);
alter table bills enable row level security;

-- ---------------------------------------------------------------------------
-- Seed data (idempotent)
-- ---------------------------------------------------------------------------

insert into menu_items (id, name, amharic_name, description, category, price_etb, available, sort_order) values
  ('macchiato', 'Macchiato', null, 'Rich Ethiopian espresso stained with velvety steamed milk.', 'Hot Drinks', 70, true, 0),
  ('buna', 'Buna', null, 'Traditional jebena-brewed dark roast, served hot in a finjal.', 'Hot Drinks', 50, true, 1),
  ('spiced-tea', 'Tea', null, 'Freshly steeped black tea with cinnamon and clove notes.', 'Hot Drinks', 40, true, 2),
  ('special-tea', 'Special Tea', null, 'House ginger, lemon, and honey infusion brewed to order.', 'Hot Drinks', 60, true, 3),
  ('spris-hot', 'Hot Spris', null, 'Layered half-tea, half-buna classic poured gently over glass.', 'Hot Drinks', 60, true, 4),
  ('hot-milk', 'Spiced Milk', null, 'Warm steamed milk with a pinch of cardamom.', 'Hot Drinks', 65, true, 5),
  ('iced-coffee', 'Iced Coffee', null, 'Double espresso shaken over ice with cold milk and light syrup.', 'Cold Drinks', 140, true, 6),
  ('avocado-juice', 'Avocado Juice', null, 'Thick fresh-blended highland avocado served with lime.', 'Cold Drinks', 180, true, 7),
  ('spris-juice', 'Spris Juice', null, 'Layered mango, papaya, and avocado fresh fruit blend.', 'Cold Drinks', 190, true, 8),
  ('iced-tea', 'Iced Lemon Tea', null, 'Chilled black tea shaken with fresh Addis lime and mint.', 'Cold Drinks', 90, true, 9),
  ('bottled-water', 'Bottled Water', null, 'Chilled 500ml highland still spring water.', 'Cold Drinks', 40, true, 10),
  ('club-sandwich', 'Club Sandwich', null, 'Toasted triple-layer with egg, seasoned chicken, tomato, and house sauce.', 'Snacks & Bites', 320, true, 11),
  ('chechebsa', 'Chechebsa', null, 'Pan-tossed shredded flatbread with berbere spiced butter and honey.', 'Snacks & Bites', 280, true, 12),
  ('egg-sandwich', 'Spiced Egg Roll', null, 'Warm crusty roll with herb omelette, green chili, and onion.', 'Snacks & Bites', 150, true, 13),
  ('cake-slice', 'Cake Slice', null, 'Daily baked sponge cake slice from the counter display.', 'Snacks & Bites', 160, true, 14),
  ('pastry', 'Pastry', null, 'Flaky warm croissant or cinnamon danish baked each morning.', 'Snacks & Bites', 90, true, 15),
  ('sambusa-pair', 'Lentil Sambusa (2 pcs)', null, 'Crisp golden pastry triangles filled with spiced red lentils.', 'Snacks & Bites', 80, true, 16)
on conflict (id) do nothing;

insert into game_settings (game_key, group_name, label, enabled) values
  ('reaction-duel', 'digital', 'Reaction Duel', true),
  ('tic-tac-toe', 'digital', 'Tic-Tac-Toe', true),
  ('connect-4', 'digital', 'Connect 4', true),
  ('trivia', 'digital', 'Pass-the-Phone Trivia', true),
  ('bill-roulette', 'digital', 'Bill Roulette', true),
  ('gebeta', 'lounge', 'Gebeta', true),
  ('ethiopian-chess', 'lounge', 'Ethiopian Chess', true),
  ('dominoes', 'lounge', 'Dominoes & Cards', true)
on conflict (game_key) do nothing;

-- ---------------------------------------------------------------------------
-- Public read (customer app)
-- ---------------------------------------------------------------------------

create or replace function public_menu()
returns setof menu_items
language sql
security definer
set search_path = public
as $$
  select * from menu_items order by sort_order, name;
$$;

create or replace function public_games()
returns setof game_settings
language sql
security definer
set search_path = public
as $$
  select * from game_settings order by group_name, label;
$$;

-- ---------------------------------------------------------------------------
-- Menu
-- ---------------------------------------------------------------------------

create or replace function admin_menu_list(p_pin text)
returns setof menu_items
language plpgsql
security definer
set search_path = public
as $$
begin
  perform check_admin_pin(p_pin);
  return query select * from menu_items order by sort_order, name;
end;
$$;

-- Creates an item when p_id is empty, otherwise updates it.
create or replace function admin_menu_save(
  p_pin text,
  p_id text,
  p_name text,
  p_amharic_name text,
  p_description text,
  p_category text,
  p_price_etb integer,
  p_available boolean
)
returns menu_items
language plpgsql
security definer
set search_path = public
as $$
declare
  row menu_items;
  item_id text := nullif(trim(coalesce(p_id, '')), '');
begin
  perform check_admin_pin(p_pin);
  if item_id is null then
    item_id := 'item-' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
    insert into menu_items (id, name, amharic_name, description, category, price_etb, available, sort_order)
    values (item_id, trim(p_name), nullif(trim(coalesce(p_amharic_name, '')), ''), coalesce(p_description, ''),
            p_category, p_price_etb, coalesce(p_available, true),
            coalesce((select max(sort_order) + 1 from menu_items), 0))
    returning * into row;
  else
    update menu_items
       set name = trim(p_name),
           amharic_name = nullif(trim(coalesce(p_amharic_name, '')), ''),
           description = coalesce(p_description, ''),
           category = p_category,
           price_etb = p_price_etb,
           available = coalesce(p_available, available),
           updated_at = now()
     where id = item_id
    returning * into row;
    if not found then
      raise exception 'MENU_ITEM_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return row;
end;
$$;

create or replace function admin_menu_set_available(p_pin text, p_id text, p_available boolean)
returns menu_items
language plpgsql
security definer
set search_path = public
as $$
declare
  row menu_items;
begin
  perform check_admin_pin(p_pin);
  update menu_items set available = p_available, updated_at = now() where id = p_id returning * into row;
  if not found then
    raise exception 'MENU_ITEM_NOT_FOUND' using errcode = 'P0001';
  end if;
  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Games
-- ---------------------------------------------------------------------------

create or replace function admin_games_list(p_pin text)
returns setof game_settings
language plpgsql
security definer
set search_path = public
as $$
begin
  perform check_admin_pin(p_pin);
  return query select * from game_settings order by group_name, label;
end;
$$;

create or replace function admin_game_set_enabled(p_pin text, p_key text, p_enabled boolean)
returns game_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  row game_settings;
begin
  perform check_admin_pin(p_pin);
  update game_settings set enabled = p_enabled, updated_at = now() where game_key = p_key returning * into row;
  if not found then
    raise exception 'GAME_NOT_FOUND' using errcode = 'P0001';
  end if;
  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Waiters and shifts
-- ---------------------------------------------------------------------------

create or replace function admin_waiters(p_pin text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  result json;
begin
  perform check_admin_pin(p_pin);
  select json_build_object(
    'waiters', (
      select coalesce(json_agg(w order by w.name), '[]'::json) from (
        select wt.id, wt.name, wt.phone, wt.active,
               (s.checked_in_at is not null) as "onShift",
               s.checked_in_at as "checkedInAt",
               case when not wt.active then 'inactive'
                    when s.checked_in_at is not null then 'on_shift'
                    else 'off_duty' end as status
          from waiters wt
          left join waiter_shifts s on s.waiter_id = wt.id and s.checked_out_at is null
      ) w
    ),
    'history', (
      select coalesce(json_agg(h order by h."checkedInAt" desc), '[]'::json) from (
        select wt.name as "waiterName", s.checked_in_at as "checkedInAt", s.checked_out_at as "checkedOutAt"
          from waiter_shifts s
          join waiters wt on wt.id = s.waiter_id
         order by s.checked_in_at desc
         limit 20
      ) h
    )
  ) into result;
  return result;
end;
$$;

create or replace function admin_waiter_save(p_pin text, p_id uuid, p_name text, p_phone text)
returns waiters
language plpgsql
security definer
set search_path = public
as $$
declare
  row waiters;
begin
  perform check_admin_pin(p_pin);
  if p_id is null then
    insert into waiters (name, phone) values (trim(p_name), nullif(trim(coalesce(p_phone, '')), ''))
    returning * into row;
  else
    update waiters set name = trim(p_name), phone = nullif(trim(coalesce(p_phone, '')), '')
     where id = p_id returning * into row;
    if not found then
      raise exception 'WAITER_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return row;
end;
$$;

-- Deactivating a waiter also closes their open shift.
create or replace function admin_waiter_set_active(p_pin text, p_id uuid, p_active boolean)
returns waiters
language plpgsql
security definer
set search_path = public
as $$
declare
  row waiters;
begin
  perform check_admin_pin(p_pin);
  update waiters set active = p_active where id = p_id returning * into row;
  if not found then
    raise exception 'WAITER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not p_active then
    update waiter_shifts set checked_out_at = now() where waiter_id = p_id and checked_out_at is null;
  end if;
  return row;
end;
$$;

create or replace function admin_waiter_check_in(p_pin text, p_id uuid)
returns waiter_shifts
language plpgsql
security definer
set search_path = public
as $$
declare
  row waiter_shifts;
  is_active boolean;
begin
  perform check_admin_pin(p_pin);
  select active into is_active from waiters where id = p_id;
  if is_active is null then
    raise exception 'WAITER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not is_active then
    raise exception 'WAITER_INACTIVE' using errcode = 'P0001';
  end if;
  begin
    insert into waiter_shifts (waiter_id) values (p_id) returning * into row;
  exception
    when unique_violation then
      raise exception 'WAITER_ALREADY_ON_SHIFT' using errcode = 'P0001';
  end;
  return row;
end;
$$;

create or replace function admin_waiter_check_out(p_pin text, p_id uuid)
returns waiter_shifts
language plpgsql
security definer
set search_path = public
as $$
declare
  row waiter_shifts;
begin
  perform check_admin_pin(p_pin);
  update waiter_shifts set checked_out_at = now()
   where waiter_id = p_id and checked_out_at is null
  returning * into row;
  if not found then
    raise exception 'WAITER_NOT_ON_SHIFT' using errcode = 'P0001';
  end if;
  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Bills and payments
-- ---------------------------------------------------------------------------

-- Bills for one day (Addis Ababa, default today) with totals per status.
create or replace function admin_bills_for_day(p_pin text, p_day date default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  day_date date := coalesce(p_day, (now() at time zone 'Africa/Addis_Ababa')::date);
  day_start timestamptz := day_date::timestamp at time zone 'Africa/Addis_Ababa';
  day_end timestamptz := (day_date + 1)::timestamp at time zone 'Africa/Addis_Ababa';
  result json;
begin
  perform check_admin_pin(p_pin);
  select json_build_object(
    'day', day_date,
    'bills', (
      select coalesce(json_agg(b order by b."createdAt" desc), '[]'::json) from (
        select bl.id, bl.bill_no as "billNo", bl.table_label as "tableLabel", wt.name as "waiterName",
               bl.amount_etb as "amountEtb", bl.method, bl.reference, bl.status,
               bl.created_at as "createdAt", bl.verified_at as "verifiedAt"
          from bills bl
          left join waiters wt on wt.id = bl.waiter_id
         where bl.created_at >= day_start and bl.created_at < day_end
      ) b
    ),
    'totals', (
      select json_build_object(
        'pendingCount', count(*) filter (where status = 'pending'),
        'pendingEtb', coalesce(sum(amount_etb) filter (where status = 'pending'), 0),
        'verifiedEtb', coalesce(sum(amount_etb) filter (where status = 'verified'), 0),
        'paidEtb', coalesce(sum(amount_etb) filter (where status = 'paid'), 0)
      )
        from bills
       where created_at >= day_start and created_at < day_end
    )
  ) into result;
  return result;
end;
$$;

-- Staff records a payment. Cash is settled at the counter, so it starts as paid.
create or replace function admin_bill_record(
  p_pin text,
  p_table_label text,
  p_waiter_id uuid,
  p_amount_etb integer,
  p_method text,
  p_reference text
)
returns bills
language plpgsql
security definer
set search_path = public
as $$
declare
  row bills;
begin
  perform check_admin_pin(p_pin);
  insert into bills (table_label, waiter_id, amount_etb, method, reference, status, verified_at)
  values (
    coalesce(trim(p_table_label), ''),
    p_waiter_id,
    p_amount_etb,
    p_method,
    coalesce(trim(p_reference), ''),
    case when p_method = 'cash' then 'paid' else 'pending' end,
    case when p_method = 'cash' then now() else null end
  )
  returning * into row;
  return row;
end;
$$;

-- pending -> verified (the reference was checked by hand); verified or pending -> paid.
create or replace function admin_bill_set_status(p_pin text, p_bill uuid, p_status text)
returns bills
language plpgsql
security definer
set search_path = public
as $$
declare
  row bills;
begin
  perform check_admin_pin(p_pin);
  select * into row from bills where id = p_bill for update;
  if not found then
    raise exception 'BILL_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_status = 'verified' and row.status <> 'pending' then
    raise exception 'BILL_NOT_PENDING' using errcode = 'P0001';
  end if;
  if p_status = 'paid' and row.status = 'paid' then
    raise exception 'BILL_ALREADY_PAID' using errcode = 'P0001';
  end if;
  update bills
     set status = p_status,
         verified_at = case when p_status = 'verified' then now() else coalesce(verified_at, now()) end
   where id = p_bill
  returning * into row;
  return row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (every admin call still checks the PIN inside the function)
-- ---------------------------------------------------------------------------

grant execute on function public_menu() to anon, authenticated;
grant execute on function public_games() to anon, authenticated;
grant execute on function admin_menu_list(text) to anon, authenticated;
grant execute on function admin_menu_save(text, text, text, text, text, text, integer, boolean) to anon, authenticated;
grant execute on function admin_menu_set_available(text, text, boolean) to anon, authenticated;
grant execute on function admin_games_list(text) to anon, authenticated;
grant execute on function admin_game_set_enabled(text, text, boolean) to anon, authenticated;
grant execute on function admin_waiters(text) to anon, authenticated;
grant execute on function admin_waiter_save(text, uuid, text, text) to anon, authenticated;
grant execute on function admin_waiter_set_active(text, uuid, boolean) to anon, authenticated;
grant execute on function admin_waiter_check_in(text, uuid) to anon, authenticated;
grant execute on function admin_waiter_check_out(text, uuid) to anon, authenticated;
grant execute on function admin_bills_for_day(text, date) to anon, authenticated;
grant execute on function admin_bill_record(text, text, uuid, integer, text, text) to anon, authenticated;
grant execute on function admin_bill_set_status(text, uuid, text) to anon, authenticated;
