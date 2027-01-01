/// <reference lib="deno.ns" />
// Shared helpers for the Birr Tracker API Edge Function: JSON responses, hashing, tokens, expiry.

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** Error shape from docs/api/birr-tracker-api.json: { error: { code, message, retryable } }. */
export function fail(status: number, code: string, message: string, retryable = false): Response {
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

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Opaque 256-bit session token, base64url without padding. */
export function randomToken(): string {
  return toB64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export const PBKDF2_ITERATIONS = 210_000;
const MAX_ITERATIONS = 1_000_000;

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** Format: pbkdf2_sha256$<iterations>$<saltB64>$<hashB64>. Same format the create-employee script writes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toB64(salt)}$${toB64(hash)}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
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

/** 23:59:59 on the Addis Ababa calendar day of `now`, as epoch ms. */
export function endOfDayAddis(now: number): number {
  const local = new Date(now + ADDIS_OFFSET_MS);
  return (
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 23, 59, 59) -
    ADDIS_OFFSET_MS
  );
}
