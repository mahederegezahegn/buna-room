/**
 * Admin calls for menu, games, waiters, shifts and bills. Each call goes to a PIN-checked
 * database function (supabase/migrations/0005_admin_sections.sql). Nothing here is trusted:
 * the server checks the PIN on every call.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { MenuCategory } from '../data/menu';

const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const SUPABASE_URL = viteEnv.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = viteEnv.VITE_SUPABASE_ANON_KEY;

export const ADMIN_BACKEND_READY = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let client: SupabaseClient | null = null;

function db(): SupabaseClient {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error('BACKEND_NOT_CONFIGURED');
  if (!client) client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return client;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

// ---------------------------------------------------------------------------
// Types (camelCase for the UI)
// ---------------------------------------------------------------------------

export interface MenuItemRow {
  id: string;
  name: string;
  amharicName: string | null;
  description: string;
  category: MenuCategory;
  priceEtb: number;
  available: boolean;
  sortOrder: number;
}

export interface MenuItemInput {
  id: string | null;
  name: string;
  amharicName: string;
  description: string;
  category: MenuCategory;
  priceEtb: number;
  available: boolean;
}

export interface GameRow {
  gameKey: string;
  group: 'digital' | 'lounge';
  label: string;
  enabled: boolean;
}

export type WaiterStatus = 'on_shift' | 'off_duty' | 'inactive';

export interface WaiterRow {
  id: string;
  name: string;
  phone: string | null;
  active: boolean;
  status: WaiterStatus;
  onShift: boolean;
  checkedInAt: string | null;
}

export interface ShiftRow {
  waiterName: string;
  checkedInAt: string;
  checkedOutAt: string | null;
}

export interface WaitersPayload {
  waiters: WaiterRow[];
  history: ShiftRow[];
}

export type BillStatus = 'pending' | 'verified' | 'paid';
export type PaymentMethod = 'cbe' | 'telebirr' | 'cash';

export interface BillRow {
  id: string;
  billNo: number;
  tableLabel: string;
  waiterName: string | null;
  amountEtb: number;
  method: PaymentMethod;
  reference: string;
  status: BillStatus;
  createdAt: string;
  verifiedAt: string | null;
}

export interface BillsPayload {
  day: string;
  bills: BillRow[];
  totals: { pendingCount: number; pendingEtb: number; verifiedEtb: number; paidEtb: number };
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

type MenuDbRow = {
  id: string;
  name: string;
  amharic_name: string | null;
  description: string;
  category: MenuCategory;
  price_etb: number;
  available: boolean;
  sort_order: number;
};

function toMenuRow(r: MenuDbRow): MenuItemRow {
  return {
    id: r.id,
    name: r.name,
    amharicName: r.amharic_name,
    description: r.description,
    category: r.category,
    priceEtb: r.price_etb,
    available: r.available,
    sortOrder: r.sort_order,
  };
}

export async function adminMenuList(pin: string): Promise<MenuItemRow[]> {
  return ((await call<MenuDbRow[]>('admin_menu_list', { p_pin: pin })) ?? []).map(toMenuRow);
}

export async function adminMenuSave(pin: string, item: MenuItemInput): Promise<MenuItemRow> {
  const row = await call<MenuDbRow>('admin_menu_save', {
    p_pin: pin,
    p_id: item.id ?? '',
    p_name: item.name,
    p_amharic_name: item.amharicName,
    p_description: item.description,
    p_category: item.category,
    p_price_etb: item.priceEtb,
    p_available: item.available,
  });
  return toMenuRow(row);
}

export async function adminMenuSetAvailable(pin: string, id: string, available: boolean): Promise<MenuItemRow> {
  return toMenuRow(await call<MenuDbRow>('admin_menu_set_available', { p_pin: pin, p_id: id, p_available: available }));
}

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------

type GameDbRow = { game_key: string; group_name: 'digital' | 'lounge'; label: string; enabled: boolean };

function toGameRow(r: GameDbRow): GameRow {
  return { gameKey: r.game_key, group: r.group_name, label: r.label, enabled: r.enabled };
}

export async function adminGamesList(pin: string): Promise<GameRow[]> {
  return ((await call<GameDbRow[]>('admin_games_list', { p_pin: pin })) ?? []).map(toGameRow);
}

export async function adminGameSetEnabled(pin: string, gameKey: string, enabled: boolean): Promise<GameRow> {
  return toGameRow(await call<GameDbRow>('admin_game_set_enabled', { p_pin: pin, p_key: gameKey, p_enabled: enabled }));
}

// ---------------------------------------------------------------------------
// Waiters and shifts
// ---------------------------------------------------------------------------

type WaitersDb = {
  waiters: { id: string; name: string; phone: string | null; active: boolean; onShift: boolean; checkedInAt: string | null; status: WaiterStatus }[];
  history: { waiterName: string; checkedInAt: string; checkedOutAt: string | null }[];
};

export async function adminWaiters(pin: string): Promise<WaitersPayload> {
  const data = await call<WaitersDb>('admin_waiters', { p_pin: pin });
  return {
    waiters: (data.waiters ?? []).map((w) => ({
      id: w.id,
      name: w.name,
      phone: w.phone,
      active: w.active,
      status: w.status,
      onShift: w.onShift,
      checkedInAt: w.checkedInAt,
    })),
    history: data.history ?? [],
  };
}

export async function adminWaiterSave(pin: string, input: { id: string | null; name: string; phone: string }): Promise<void> {
  await call('admin_waiter_save', { p_pin: pin, p_id: input.id, p_name: input.name, p_phone: input.phone });
}

export async function adminWaiterSetActive(pin: string, id: string, active: boolean): Promise<void> {
  await call('admin_waiter_set_active', { p_pin: pin, p_id: id, p_active: active });
}

export async function adminWaiterCheckIn(pin: string, id: string): Promise<void> {
  await call('admin_waiter_check_in', { p_pin: pin, p_id: id });
}

export async function adminWaiterCheckOut(pin: string, id: string): Promise<void> {
  await call('admin_waiter_check_out', { p_pin: pin, p_id: id });
}

// ---------------------------------------------------------------------------
// Bills and payments
// ---------------------------------------------------------------------------

type BillDb = {
  id: string;
  billNo: number;
  tableLabel: string;
  waiterName: string | null;
  amountEtb: number;
  method: PaymentMethod;
  reference: string;
  status: BillStatus;
  createdAt: string;
  verifiedAt: string | null;
};

export async function adminBillsForDay(pin: string, day: string | null): Promise<BillsPayload> {
  const data = await call<{ day: string; bills: BillDb[]; totals: BillsPayload['totals'] }>('admin_bills_for_day', {
    p_pin: pin,
    p_day: day,
  });
  return { day: data.day, bills: data.bills ?? [], totals: data.totals };
}

export async function adminBillRecord(
  pin: string,
  input: { tableLabel: string; waiterId: string | null; amountEtb: number; method: PaymentMethod; reference: string }
): Promise<void> {
  await call('admin_bill_record', {
    p_pin: pin,
    p_table_label: input.tableLabel,
    p_waiter_id: input.waiterId,
    p_amount_etb: input.amountEtb,
    p_method: input.method,
    p_reference: input.reference,
  });
}

export async function adminBillSetStatus(pin: string, id: string, status: 'verified' | 'paid'): Promise<void> {
  await call('admin_bill_set_status', { p_pin: pin, p_bill: id, p_status: status });
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface ReportDay {
  day: string;
  bills: number;
  collectedEtb: number;
  pendingEtb: number;
  stamps: number;
}

export interface ReportMethod {
  method: PaymentMethod;
  bills: number;
  collectedEtb: number;
}

export interface ReportWaiter {
  name: string;
  bills: number;
  collectedEtb: number;
}

export interface ReportTotals {
  collectedEtb: number;
  pendingEtb: number;
  bills: number;
  pendingBills: number;
  stamps: number;
  newCustomers: number;
  activeCustomers: number;
}

export interface ReportsPayload {
  from: string;
  to: string;
  days: number;
  daily: ReportDay[];
  methods: ReportMethod[];
  waiters: ReportWaiter[];
  totals: ReportTotals;
}

export async function adminReports(pin: string, days: number): Promise<ReportsPayload> {
  const data = await call<ReportsPayload>('admin_reports', { p_pin: pin, p_days: days });
  return {
    ...data,
    daily: data.daily ?? [],
    methods: data.methods ?? [],
    waiters: data.waiters ?? [],
  };
}

// ---------------------------------------------------------------------------
// Manager sign-in (phone + password, same employees table as the mobile app)
// ---------------------------------------------------------------------------

export interface ManagerSession {
  token: string;
  expiresAt: number;
  name: string;
}

/** Signs a manager in. Errors carry a code: INVALID_CREDENTIALS, NOT_A_MANAGER, EMPLOYEE_INACTIVE. */
export async function adminSignIn(phone: string, password: string): Promise<ManagerSession> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    // Local dev store: no backend to check against.
    return { token: 'local-dev', expiresAt: Date.now() + 12 * 60 * 60 * 1000, name: 'Local dev' };
  }
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-auth`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password }),
  });
  const data = (await res.json().catch(() => ({}))) as
    | ManagerSession
    | { error?: { code?: string; message?: string } };
  if (!res.ok || !('token' in data)) {
    const code = 'error' in data ? data.error?.code : undefined;
    throw new Error(code ?? 'SIGN_IN_FAILED');
  }
  return data;
}
