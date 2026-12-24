-- Birr Tracker sync API (contract v1): employees, login sessions, synced transactions.
--
-- Security model
--  * RLS is ON with NO policies, so the public anon key cannot read or write these tables.
--  * Only the `api` Edge Function touches them, using the service-role key on the server.
--  * Passwords are stored as PBKDF2-SHA256 hashes; session tokens are stored as SHA-256 hashes.
--    The raw token is only ever returned once, at login.

create table if not exists employees (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  phone text not null unique check (phone ~ '^\+251[79][0-9]{8}$'),
  password_hash text not null,
  active boolean not null default true,
  active_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table employees enable row level security;

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees (id) on delete cascade,
  token_hash text not null unique,
  device_id text not null,
  app_version text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sessions_employee_idx on sessions (employee_id);
alter table sessions enable row level security;

-- Amounts are integer santim; times are epoch milliseconds (both as the contract says).
-- The two unique constraints make sync idempotent: the same clientId or the same SMS
-- (dedupeKey) is stored once per employee.
create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees (id) on delete cascade,
  client_id text not null,
  dedupe_key text not null,
  batch_id text not null,
  device_id text not null,
  source text not null check (source in ('sms', 'manual')),
  direction text not null check (direction in ('debit', 'credit')),
  amount bigint not null check (amount > 0),
  fee bigint not null default 0 check (fee >= 0),
  counterparty text not null default '',
  category_id text not null,
  account_id text,
  occurred_at bigint not null,
  reference text,
  note text,
  is_internal_transfer boolean not null default false,
  raw_sms text,
  received_at timestamptz not null default now(),
  unique (employee_id, client_id),
  unique (employee_id, dedupe_key)
);
create index if not exists transactions_employee_time_idx on transactions (employee_id, occurred_at);
alter table transactions enable row level security;
