/// <reference lib="deno.ns" />
// Birr Tracker mobile API (contract v1, docs/api/birr-tracker-api.json in the budget app repo).
// Served at: https://<project>.supabase.co/functions/v1/api/v1/...
// Routes: POST /auth/login, POST /auth/logout, GET /employees/me, POST /sync/transactions.
// Self-contained on purpose: the Supabase dashboard deploys one file per function.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// ---------- shared helpers ----------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** Error shape from docs/api/birr-tracker-api.json: { error: { code, message, retryable } }. */
function fail(status: number, code: string, message: string, retryable = false): Response {
  return json({ error: { code, message, retryable } }, status);
}

const enc = new TextEncoder();

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Opaque 256-bit session token, base64url without padding. */
function randomToken(): string {
  return toB64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const PBKDF2_ITERATIONS = 210_000;
const MAX_ITERATIONS = 1_000_000;

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  // An employee with no password set must get "wrong password", not a server error.
  if (typeof stored !== 'string' || stored.length === 0) return false;
  const [algo, iterText, saltB64, hashB64] = stored.split('$');
  const iterations = Number(iterText);
  if (algo !== 'pbkdf2_sha256' || !saltB64 || !hashB64) return false;
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) return false;
  const actual = await pbkdf2(password, fromB64(saltB64), iterations);
  const expected = fromB64(hashB64);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000; // Africa/Addis_Ababa is UTC+3 with no DST.

/** 23:59:59 on the Addis Ababa calendar day of now, as epoch ms. */
function endOfDayAddis(now: number): number {
  const local = new Date(now + ADDIS_OFFSET_MS);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 23, 59, 59) - ADDIS_OFFSET_MS;
}

// ---------- API ----------

const MAX_BATCH_ITEMS = 200;
const MAX_BATCH_BYTES = 262_144;

const db: SupabaseClient = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
type Json = Record<string, unknown>;

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    // Path after the "/v1/" segment, so both "/api/v1/auth/login" and "/v1/auth/login" work.
    const at = url.pathname.indexOf('/v1/');
    const route = at >= 0 ? url.pathname.slice(at + 3) : url.pathname;

    const routes: Record<string, { method: string; handler: (req: Request) => Promise<Response> }> = {
      '/auth/login': { method: 'POST', handler: login },
      '/auth/logout': { method: 'POST', handler: logout },
      '/employees/me': { method: 'GET', handler: me },
      '/sync/transactions': { method: 'POST', handler: syncTransactions },
    };

    const match = routes[route];
    if (!match) return fail(404, 'NOT_FOUND', 'No such endpoint.');
    if (req.method !== match.method) return fail(405, 'METHOD_NOT_ALLOWED', 'Use ' + match.method + '.');
    return await match.handler(req);
  } catch (err) {
    console.error('unhandled', err);
    return fail(500, 'SERVER_ERROR', 'Something went wrong on the server. Try again.', true);
  }
});

function dbFail(error: { message: string; code?: string }): Response {
  console.error('db error', error.code, error.message);
  return fail(500, 'SERVER_ERROR', 'Something went wrong on the server. Try again.', true);
}

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

async function readJson(req: Request): Promise<Json | null> {
  try {
    const body = await req.json();
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
}

/** Accepts +2519…/+2517… or 09…/07… (10 digits). Returns E.164 or null. */
function normalizePhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.replace(/[\s-]/g, '');
  if (/^\+251[79]\d{8}$/.test(s)) return s;
  if (/^0[79]\d{8}$/.test(s)) return '+251' + s.slice(1);
  return null;
}

function toEmployee(e: Row) {
  return { id: e.id as string, name: e.name as string, phone: e.phone as string, active: e.active as boolean };
}

// ---------- POST /auth/login ----------
async function login(req: Request): Promise<Response> {
  const body = await readJson(req);
  if (!body) return fail(422, 'VALIDATION_FAILED', 'Body must be a JSON object.');

  const phone = normalizePhone(body.phone);
  if (!phone) return fail(422, 'VALIDATION_FAILED', 'Phone must look like +251911234567 or 0911234567.');
  if (typeof body.password !== 'string' || body.password.length < 8) {
    return fail(422, 'VALIDATION_FAILED', 'Password must be at least 8 characters.');
  }
  if (typeof body.deviceId !== 'string' || body.deviceId.length < 1 || body.deviceId.length > 100) {
    return fail(422, 'VALIDATION_FAILED', 'deviceId is required.');
  }
  const appVersion = typeof body.appVersion === 'string' ? body.appVersion.slice(0, 30) : null;

  const { data: emp, error } = await db.from('employees').select('*').eq('phone', phone).maybeSingle();
  if (error) return dbFail(error);

  const ok = emp ? await verifyPassword(body.password, emp.password_hash as string) : false;
  if (!emp || !ok) return fail(401, 'INVALID_CREDENTIALS', 'Phone or password is wrong.');

  const now = Date.now();
  const expiresAt = endOfDayAddis(now);
  const token = randomToken();
  const { error: insErr } = await db.from('sessions').insert({
    employee_id: emp.id,
    token_hash: await sha256Hex(token),
    device_id: body.deviceId,
    app_version: appVersion,
    expires_at: new Date(expiresAt).toISOString(),
  });
  if (insErr) return dbFail(insErr);

  // Inactive employees still get a session so the app can show the message; sync is blocked later.
  return json({ accessToken: token, expiresAt, employee: toEmployee(emp), serverTime: now });
}

// ---------- auth helper for the authenticated routes ----------
type Auth = { ok: true; employee: Row; sessionId: string } | { ok: false; res: Response };

async function requireSession(req: Request): Promise<Auth> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const expired = { ok: false as const, res: fail(401, 'TOKEN_EXPIRED', 'Log in again.') };
  if (!token) return expired;

  const { data, error } = await db
    .from('sessions')
    .select('id, expires_at, revoked_at, employees(*)')
    .eq('token_hash', await sha256Hex(token))
    .maybeSingle();
  if (error) return { ok: false, res: dbFail(error) };
  if (!data || data.revoked_at || Date.parse(data.expires_at as string) <= Date.now()) return expired;

  const employee = data.employees as unknown as Row | null;
  if (!employee) return expired;
  return { ok: true, employee, sessionId: data.id as string };
}

// ---------- POST /auth/logout ----------
async function logout(req: Request): Promise<Response> {
  const auth = await requireSession(req);
  if (auth.ok === false) return auth.res;
  const { error } = await db
    .from('sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', auth.sessionId);
  if (error) return dbFail(error);
  return json({ ok: true });
}

// ---------- GET /employees/me ----------
async function me(req: Request): Promise<Response> {
  const auth = await requireSession(req);
  if (auth.ok === false) return auth.res;
  const e = auth.employee;
  return json({
    id: e.id,
    name: e.name,
    active: e.active,
    activeChangedAt: Date.parse(e.active_changed_at as string),
    serverTime: Date.now(),
  });
}

// ---------- POST /sync/transactions ----------
type ItemCheck = { ok: true; value: Row } | { ok: false; message: string };

function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length >= 1 && v.length <= max ? v : null;
}

function int(v: unknown, min: number): number | null {
  return Number.isSafeInteger(v) && (v as number) >= min ? (v as number) : null;
}

function validateItem(raw: unknown, includeRawSms: boolean): ItemCheck {
  if (!isObject(raw)) return { ok: false, message: 'Item must be an object.' };

  const clientId = str(raw.clientId, 100);
  if (!clientId) return { ok: false, message: 'clientId is required (1-100 chars).' };
  const dedupeKey = str(raw.dedupeKey, 300);
  if (!dedupeKey) return { ok: false, message: 'dedupeKey is required (1-300 chars).' };
  if (raw.source !== 'sms' && raw.source !== 'manual') return { ok: false, message: "source must be 'sms' or 'manual'." };
  if (raw.direction !== 'debit' && raw.direction !== 'credit') {
    return { ok: false, message: "direction must be 'debit' or 'credit'." };
  }
  const amount = int(raw.amount, 1);
  if (amount === null) return { ok: false, message: 'amount must be a positive integer (santim).' };
  const fee = raw.fee === undefined ? 0 : int(raw.fee, 0);
  if (fee === null) return { ok: false, message: 'fee must be an integer >= 0 (santim).' };
  const categoryId = str(raw.categoryId, 100);
  if (!categoryId) return { ok: false, message: 'categoryId is required.' };
  const occurredAt = int(raw.occurredAt, 1);
  if (occurredAt === null) return { ok: false, message: 'occurredAt must be epoch ms.' };
  if (raw.counterparty !== undefined && typeof raw.counterparty !== 'string') {
    return { ok: false, message: 'counterparty must be a string.' };
  }
  if (raw.accountId !== undefined && raw.accountId !== null && str(raw.accountId, 100) === null) {
    return { ok: false, message: 'accountId must be a string or null.' };
  }
  if (raw.isInternalTransfer !== undefined && typeof raw.isInternalTransfer !== 'boolean') {
    return { ok: false, message: 'isInternalTransfer must be a boolean.' };
  }

  return {
    ok: true,
    value: {
      client_id: clientId,
      dedupe_key: dedupeKey,
      source: raw.source,
      direction: raw.direction,
      amount,
      fee,
      counterparty: typeof raw.counterparty === 'string' ? raw.counterparty.slice(0, 200) : '',
      category_id: categoryId,
      account_id: typeof raw.accountId === 'string' ? raw.accountId : null,
      occurred_at: occurredAt,
      reference: typeof raw.reference === 'string' ? raw.reference.slice(0, 200) : null,
      note: typeof raw.note === 'string' ? raw.note.slice(0, 500) : null,
      is_internal_transfer: raw.isInternalTransfer === true,
      // Raw SMS text is only stored when the app explicitly opts in (includeRawSms: true).
      raw_sms: includeRawSms && typeof raw.rawSms === 'string' ? raw.rawSms.slice(0, 5000) : null,
    },
  };
}

async function findExisting(employeeId: string, clientId: string, dedupeKey: string): Promise<string | null> {
  const byClient = await db
    .from('transactions')
    .select('id')
    .eq('employee_id', employeeId)
    .eq('client_id', clientId)
    .maybeSingle();
  if (byClient.data) return byClient.data.id as string;

  const byDedupe = await db
    .from('transactions')
    .select('id')
    .eq('employee_id', employeeId)
    .eq('dedupe_key', dedupeKey)
    .maybeSingle();
  return byDedupe.data ? (byDedupe.data.id as string) : null;
}

async function syncTransactions(req: Request): Promise<Response> {
  const auth = await requireSession(req);
  if (auth.ok === false) return auth.res;
  if (auth.employee.active !== true) {
    return fail(403, 'EMPLOYEE_INACTIVE', 'Your account is inactive. Sync is blocked; your data stays on this phone.');
  }

  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > MAX_BATCH_BYTES) {
    return fail(413, 'BATCH_TOO_LARGE', 'Batch is too large. Split it and try again.');
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(422, 'VALIDATION_FAILED', 'Body must be JSON.');
  }
  if (!isObject(body)) return fail(422, 'VALIDATION_FAILED', 'Body must be a JSON object.');

  const batchId = str(body.batchId, 100);
  if (!batchId) return fail(422, 'VALIDATION_FAILED', 'batchId is required.');
  const deviceId = str(body.deviceId, 100);
  if (!deviceId) return fail(422, 'VALIDATION_FAILED', 'deviceId is required.');
  if (!Array.isArray(body.items)) return fail(422, 'VALIDATION_FAILED', 'items must be an array.');
  if (body.items.length > MAX_BATCH_ITEMS) {
    return fail(413, 'BATCH_TOO_LARGE', 'At most ' + MAX_BATCH_ITEMS + ' items per batch.');
  }
  const includeRawSms = body.includeRawSms === true;

  const employeeId = auth.employee.id as string;
  const accepted: { clientId: string; serverId: string }[] = [];
  const duplicates: { clientId: string; serverId: string }[] = [];
  const rejected: { clientId: string; code: string; message: string; retryable: boolean }[] = [];

  for (const item of body.items) {
    const clientId = isObject(item) && typeof item.clientId === 'string' ? item.clientId : '';
    const check = validateItem(item, includeRawSms);
    if (check.ok === false) {
      rejected.push({ clientId, code: 'VALIDATION_FAILED', message: check.message, retryable: false });
      continue;
    }

    const row = { ...check.value, employee_id: employeeId, batch_id: batchId, device_id: deviceId };
    const { data, error } = await db.from('transactions').insert(row).select('id').single();
    if (data && !error) {
      accepted.push({ clientId, serverId: data.id as string });
      continue;
    }

    if (error?.code === '23505') {
      // Already stored (same clientId or same SMS). Report it as a duplicate, not an error.
      const existing = await findExisting(employeeId, check.value.client_id as string, check.value.dedupe_key as string);
      if (existing) duplicates.push({ clientId, serverId: existing });
      else rejected.push({ clientId, code: 'CONFLICT', message: 'Conflicts with an existing record.', retryable: false });
      continue;
    }

    console.error('insert failed', error?.code, error?.message);
    rejected.push({ clientId, code: 'SERVER_ERROR', message: 'Could not save this item. Try again.', retryable: true });
  }

  return json({ batchId, serverTime: Date.now(), accepted, duplicates, rejected });
}
