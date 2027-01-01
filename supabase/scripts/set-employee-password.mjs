// Sets (or resets) the password of an existing Birr Tracker employee, found by phone.
//
// Usage (PowerShell, from the buna-room folder; the key stays in this shell only):
//   $env:SUPABASE_URL = "https://ckryavyiimzzlwddqckz.supabase.co"
//   $env:SUPABASE_SERVICE_ROLE_KEY = "<service role key from Supabase > Settings > API Keys>"
//   node supabase/scripts/set-employee-password.mjs "+251911234567" "<new password, min 8 chars>"
//
// Never put the service-role key in the mobile app or in the browser code.

import { pbkdf2Sync, randomBytes } from 'node:crypto';

const ITERATIONS = 210_000;
const [, , rawPhone, password] = process.argv;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!url || !key) fail('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
if (!password || password.length < 8) fail('Password must be at least 8 characters.');

const phone = (rawPhone ?? '').replace(/[\s-]/g, '');
let e164 = null;
if (/^\+251[79]\d{8}$/.test(phone)) e164 = phone;
else if (/^0[79]\d{8}$/.test(phone)) e164 = `+251${phone.slice(1)}`;
if (!e164) fail('Phone must look like +251911234567 or 0911234567.');

const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
const passwordHash = `pbkdf2_sha256$${ITERATIONS}$${salt.toString('base64')}$${hash.toString('base64')}`;

const res = await fetch(`${url}/rest/v1/employees?phone=eq.${encodeURIComponent(e164)}`, {
  method: 'PATCH',
  headers: {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  },
  body: JSON.stringify({ password_hash: passwordHash }),
});

if (!res.ok) fail(`Could not update the password (HTTP ${res.status}): ${await res.text()}`);
const rows = await res.json();
if (rows.length === 0) fail(`No employee has the phone ${e164}. Create them with create-employee.mjs first.`);
console.log(`Password set for ${rows[0].name} (${e164}). Active: ${rows[0].active}.`);
