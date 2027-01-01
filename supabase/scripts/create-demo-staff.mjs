// Creates (or updates) the demo staff logins in the `employees` table:
//   - one manager (is_admin = true) for the web admin and the phone app
//   - four waiters (is_admin = false) for the phone app
//
// Passwords are typed by you, in your own shell. This script never chooses them.
//
// Usage (PowerShell, from the buna-room folder):
//   $env:SUPABASE_URL = "https://ckryavyiimzzlwddqckz.supabase.co"
//   $env:SUPABASE_SERVICE_ROLE_KEY = "<service role key from Supabase > Settings > API Keys>"
//   $env:ADMIN_PASSWORD = "<manager password, min 8 chars>"
//   $env:STAFF_PASSWORD = "<waiter password, min 8 chars>"
//   node supabase/scripts/create-demo-staff.mjs
//
// Re-running it resets the passwords and admin flags for these same phone numbers.

import { pbkdf2Sync, randomBytes } from 'node:crypto';

const ITERATIONS = 210_000;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminPassword = process.env.ADMIN_PASSWORD;
const staffPassword = process.env.STAFF_PASSWORD;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!url || !key) fail('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
if (!adminPassword || adminPassword.length < 8) fail('Set ADMIN_PASSWORD (at least 8 characters).');
if (!staffPassword || staffPassword.length < 8) fail('Set STAFF_PASSWORD (at least 8 characters).');

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
  return `pbkdf2_sha256$${ITERATIONS}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

const people = [
  { name: 'Demo Manager', phone: '+251911000100', isAdmin: true, password: adminPassword },
  { name: 'Demo Waiter 1', phone: '+251911000101', isAdmin: false, password: staffPassword },
  { name: 'Demo Waiter 2', phone: '+251911000102', isAdmin: false, password: staffPassword },
  { name: 'Demo Waiter 3', phone: '+251911000103', isAdmin: false, password: staffPassword },
  { name: 'Demo Waiter 4', phone: '+251911000104', isAdmin: false, password: staffPassword },
];

for (const p of people) {
  const res = await fetch(`${url}/rest/v1/employees?on_conflict=phone`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify({
      name: p.name,
      phone: p.phone,
      password_hash: hashPassword(p.password),
      active: true,
      is_admin: p.isAdmin,
    }),
  });
  if (!res.ok) fail(`Could not save ${p.name} (HTTP ${res.status}): ${await res.text()}`);
  const [row] = await res.json();
  console.log(`${row.name} (${row.phone}) ready. Manager: ${row.is_admin}.`);
}
