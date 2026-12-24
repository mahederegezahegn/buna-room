// Creates a Birr Tracker employee in the Supabase `employees` table.
//
// Usage (PowerShell, from the buna-room folder; the key stays in this shell only):
//   $env:SUPABASE_URL = "https://ckryavyiimzzlwddqckz.supabase.co"
//   $env:SUPABASE_SERVICE_ROLE_KEY = "<service role key from Supabase > Settings > API Keys>"
//   node supabase/scripts/create-employee.mjs "Almaz Tesfaye" "+251911234567" "<password, min 8 chars>"
//
// Never put the service-role key in the mobile app or in the browser code.

import { pbkdf2Sync, randomBytes } from 'node:crypto';

const ITERATIONS = 210_000;
const [, , name, rawPhone, password] = process.argv;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!url || !key) fail('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
if (!name || name.length > 80) fail('Give a name (1-80 characters).');
if (!password || password.length < 8) fail('Password must be at least 8 characters.');

const phone = (rawPhone ?? '').replace(/[\s-]/g, '');
let e164 = null;
if (/^\+251[79]\d{8}$/.test(phone)) e164 = phone;
else if (/^0[79]\d{8}$/.test(phone)) e164 = `+251${phone.slice(1)}`;
if (!e164) fail('Phone must look like +251911234567 or 0911234567.');

const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
const passwordHash = `pbkdf2_sha256$${ITERATIONS}$${salt.toString('base64')}$${hash.toString('base64')}`;

const res = await fetch(`${url}/rest/v1/employees`, {
  method: 'POST',
  headers: {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  },
  body: JSON.stringify({ name, phone: e164, password_hash: passwordHash }),
});

if (!res.ok) fail(`Could not create the employee (HTTP ${res.status}): ${await res.text()}`);
const [created] = await res.json();
console.log(`Created employee ${created.id} (${created.name}). Active: ${created.active}.`);
