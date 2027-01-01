/// <reference lib="deno.ns" />
// Manager sign-in for the Buna Room web admin.
//
// Checks phone + password against the same `employees` table the Birr Tracker mobile app uses
// (the mobile API at functions/api is not changed). Only employees with is_admin = true get a
// session. The token is returned once; only its hash is stored (admin_sessions).
//
// After 5 wrong passwords in a row (within an hour) the phone is locked for 15 minutes
// (admin_login_failures).
//
// POST /admin-auth  { "phone": "0911…" or "+251911…", "password": "…" }
//   200 { token, expiresAt, name }
//   401 INVALID_CREDENTIALS
//   403 EMPLOYEE_INACTIVE, NOT_A_MANAGER
//   429 TOO_MANY_ATTEMPTS

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { fail, json, randomToken, sha256Hex, verifyPassword } from '../_shared/common.ts';

const SESSION_HOURS = 12;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const FAILURE_WINDOW_MS = 60 * 60 * 1000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const phone = value.replace(/[\s-]/g, '');
  if (/^\+251[79]\d{8}$/.test(phone)) return phone;
  if (/^0[79]\d{8}$/.test(phone)) return `+251${phone.slice(1)}`;
  return null;
}

type LockRow = { failures: number; locked_until: string | null; updated_at: string } | null;

/** Counts a wrong password. Locks the phone once the limit is reached. */
async function recordFailure(db: SupabaseClient, phone: string, lock: LockRow): Promise<void> {
  const recent = lock && Date.now() - new Date(lock.updated_at).getTime() < FAILURE_WINDOW_MS;
  const failures = (recent ? lock.failures : 0) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
  await db.from('admin_login_failures').upsert({
    phone,
    failures: lockedUntil ? 0 : failures,
    locked_until: lockedUntil,
    updated_at: new Date().toISOString(),
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return withCors(fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.'));

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return withCors(fail(422, 'VALIDATION_FAILED', 'Body must be JSON.'));
  }

  const phone = normalizePhone(body.phone);
  if (!phone) return withCors(fail(422, 'VALIDATION_FAILED', 'Phone must look like +251911234567 or 0911234567.'));
  if (typeof body.password !== 'string' || body.password.length < 8) {
    return withCors(fail(422, 'VALIDATION_FAILED', 'Password must be at least 8 characters.'));
  }

  const { data: lock } = await db
    .from('admin_login_failures')
    .select('failures, locked_until, updated_at')
    .eq('phone', phone)
    .maybeSingle();
  if (lock?.locked_until && new Date(lock.locked_until as string).getTime() > Date.now()) {
    return withCors(fail(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong attempts. Wait 15 minutes and try again.', true));
  }

  const { data: emp, error } = await db
    .from('employees')
    .select('id, name, password_hash, active, is_admin')
    .eq('phone', phone)
    .maybeSingle();
  if (error) return withCors(fail(500, 'SERVER_ERROR', 'Could not check the sign-in. Try again.', true));

  const ok = emp ? await verifyPassword(body.password, emp.password_hash as string | null) : false;
  if (!emp || !ok) {
    await recordFailure(db, phone, (lock as LockRow) ?? null);
    return withCors(fail(401, 'INVALID_CREDENTIALS', 'Phone or password is wrong.'));
  }
  if (!emp.active) return withCors(fail(403, 'EMPLOYEE_INACTIVE', 'This account is inactive. Ask the owner.'));
  if (!emp.is_admin) return withCors(fail(403, 'NOT_A_MANAGER', 'This account does not have manager access.'));

  await db.from('admin_login_failures').delete().eq('phone', phone);

  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  const { error: insErr } = await db.from('admin_sessions').insert({
    employee_id: emp.id,
    token_hash: await sha256Hex(token),
    expires_at: expiresAt.toISOString(),
  });
  if (insErr) return withCors(fail(500, 'SERVER_ERROR', 'Could not start a session. Try again.', true));

  return withCors(json({ token, expiresAt: expiresAt.getTime(), name: emp.name }));
});
