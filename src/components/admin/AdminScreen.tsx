import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, BarChart3, Coffee, Download, Gift, Gamepad2, LayoutDashboard, Plus, RefreshCw, Search, ShieldCheck, Ticket, Users, UtensilsCrossed, Wallet } from 'lucide-react';
import {
  formatPhoneDisplay,
  loyaltyStore,
  STAMPS_FOR_FREE_DRINK,
  type AdminOverview,
  type LoyaltyCustomer,
} from '../../services/loyaltyStore';
import { adminSignIn } from '../../services/adminApi';
import { FinanceSection } from './FinanceSection';
import { GamesSection } from './GamesSection';
import { MenuSection } from './MenuSection';
import { ReportsSection } from './ReportsSection';
import { WaitersSection } from './WaitersSection';

// Holds the manager session token (see services/adminApi.ts adminSignIn). Cleared when the tab closes.
const SESSION_KEY = 'buna_room_admin_session';
const CAFE_TIME_ZONE = 'Africa/Addis_Ababa';

type View = 'overview' | 'customers' | 'waiters' | 'menu' | 'games' | 'finance' | 'reports';
type Filter = 'all' | 'ready';

const NAV: { id: View; label: string; title: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', title: 'Café operations overview', icon: LayoutDashboard },
  { id: 'waiters', label: 'Waiters', title: 'Waiter profiles and status', icon: Users },
  { id: 'menu', label: 'Café menu', title: 'Café menu and ETB pricing', icon: UtensilsCrossed },
  { id: 'games', label: 'Games', title: 'Lounge games control', icon: Gamepad2 },
  { id: 'finance', label: 'Finance', title: 'Finance and verification', icon: Wallet },
  { id: 'reports', label: 'Reports', title: 'Sales and stamp reports', icon: BarChart3 },
  { id: 'customers', label: 'Customers', title: 'Customers and cards', icon: Coffee },
];

const EMPTY_OVERVIEW: AdminOverview = {
  customers: 0,
  readyToRedeem: 0,
  stampsGiven: 0,
  freeDrinksRedeemed: 0,
  stampsToday: 0,
  recent: [],
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { timeZone: CAFE_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' });
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(undefined, { timeZone: CAFE_TIME_ZONE, hour: '2-digit', minute: '2-digit' });
}

function toCsv(rows: LoyaltyCustomer[]): string {
  const header = ['phone', 'first_name', 'stamps', 'total_stamps_earned', 'free_drinks_redeemed', 'spins_completed', 'updated_at'];
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const body = rows.map((r) =>
    [r.phone, r.firstName, r.stamps, r.totalStampsEarned, r.freeDrinksRedeemed, r.spinsCompleted, r.updatedAt].map(esc).join(',')
  );
  return [header.join(','), ...body].join('\n');
}

function StatCard({ label, value, hint, icon: Icon, accent }: { label: string; value: number; hint: string; icon: LucideIcon; accent?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${accent ? 'border-[#B4553A]/30 bg-[#B4553A]/5' : 'border-[#EADBCB] bg-white'}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-[#7A6A5E]">{label}</span>
        <Icon className={`w-4 h-4 shrink-0 ${accent ? 'text-[#B4553A]' : 'text-[#7A6A5E]'}`} />
      </div>
      <div className={`mt-2 font-mono-num text-3xl font-semibold ${accent ? 'text-[#B4553A]' : 'text-[#2A1A12]'}`}>{value}</div>
      <div className="mt-1 text-xs text-[#7A6A5E]">{hint}</div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#EADBCB] bg-white">
      <header className="border-b border-[#EFE4D6] px-4 py-3">
        <h2 className="font-semibold text-[#2A1A12]">{title}</h2>
      </header>
      <div className="p-2">{children}</div>
    </section>
  );
}

function StampDots({ stamps }: { stamps: number }) {
  return (
    <div className="flex gap-1" aria-label={`${stamps} of ${STAMPS_FOR_FREE_DRINK} stamps`}>
      {Array.from({ length: STAMPS_FOR_FREE_DRINK }, (_, i) => (
        <span key={i} className={`h-2.5 w-2.5 rounded-full ${i < stamps ? 'bg-[#3B2418]' : 'bg-[#EADBCB]'}`} />
      ))}
    </div>
  );
}

function RowActions({
  customer,
  busy,
  onStamp,
  onRedeem,
}: {
  customer: LoyaltyCustomer;
  busy: boolean;
  onStamp: () => void;
  onRedeem: () => void;
}) {
  const ready = customer.stamps >= STAMPS_FOR_FREE_DRINK;
  return (
    <div className="flex gap-2 shrink-0">
      <button
        type="button"
        disabled={busy || ready}
        onClick={onStamp}
        aria-label={`Add a stamp for ${customer.firstName}`}
        className="min-h-[36px] px-3 rounded-lg border border-[#EADBCB] bg-white text-sm font-semibold flex items-center gap-1 disabled:opacity-40 hover:bg-[#FBF4EC]"
      >
        <Plus className="w-4 h-4" /> Stamp
      </button>
      <button
        type="button"
        disabled={busy || !ready}
        onClick={onRedeem}
        aria-label={`Redeem free drink for ${customer.firstName}`}
        className="min-h-[36px] px-3 rounded-lg bg-[#B4553A] text-white text-sm font-semibold flex items-center gap-1 disabled:opacity-40"
      >
        <Gift className="w-4 h-4" /> Redeem
      </button>
    </div>
  );
}

function OverviewView({
  stats,
  ready,
  busyPhone,
  onRedeem,
  loading,
}: {
  stats: AdminOverview;
  ready: LoyaltyCustomer[];
  busyPhone: string | null;
  onRedeem: (c: LoyaltyCustomer) => void;
  loading: boolean;
}) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <StatCard label="Customers" value={stats.customers} hint={`${stats.stampsGiven} stamps given in total`} icon={Users} />
        <StatCard label="Ready to redeem" value={stats.readyToRedeem} hint="Full cards waiting" icon={Gift} accent />
        <StatCard label="Stamps today" value={stats.stampsToday} hint="Since midnight, Addis Ababa" icon={Coffee} />
        <StatCard label="Free drinks redeemed" value={stats.freeDrinksRedeemed} hint="All time" icon={Ticket} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Ready to redeem">
          {ready.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-[#7A6A5E]">{loading ? 'Loading…' : 'No full cards right now.'}</p>
          ) : (
            <ul className="divide-y divide-[#F3EADF]">
              {ready.map((c) => (
                <li key={c.phone} className="flex items-center justify-between gap-3 px-2 py-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{c.firstName}</div>
                    <div className="font-mono-num text-xs text-[#7A6A5E]">{formatPhoneDisplay(c.phone)}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busyPhone === c.phone}
                    onClick={() => onRedeem(c)}
                    aria-label={`Redeem free drink for ${c.firstName}`}
                    className="min-h-[36px] px-3 rounded-lg bg-[#B4553A] text-white text-sm font-semibold flex items-center gap-1 disabled:opacity-40 shrink-0"
                  >
                    <Gift className="w-4 h-4" /> Redeem
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent stamps">
          {stats.recent.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-[#7A6A5E]">No stamps yet. They appear here as customers scan at the counter.</p>
          ) : (
            <ul className="divide-y divide-[#F3EADF]">
              {stats.recent.map((r, i) => (
                <li key={`${r.phone}-${r.scannedAt}-${i}`} className="flex items-center justify-between gap-3 px-2 py-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{r.firstName}</div>
                    <div className="font-mono-num text-xs text-[#7A6A5E]">{formatPhoneDisplay(r.phone)}</div>
                  </div>
                  <div className="text-right text-xs text-[#7A6A5E] shrink-0">
                    <div>{formatTime(r.scannedAt)}</div>
                    <div>{formatDate(r.scannedAt)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function CustomersView({
  customers,
  totalCount,
  query,
  onQuery,
  filter,
  onFilter,
  loading,
  busyPhone,
  onStamp,
  onRedeem,
  onExport,
  canExport,
}: {
  customers: LoyaltyCustomer[];
  totalCount: number;
  query: string;
  onQuery: (q: string) => void;
  filter: Filter;
  onFilter: (f: Filter) => void;
  loading: boolean;
  busyPhone: string | null;
  onStamp: (c: LoyaltyCustomer) => void;
  onRedeem: (c: LoyaltyCustomer) => void;
  onExport: () => void;
  canExport: boolean;
}) {
  const emptyText =
    totalCount === 0
      ? 'No customers yet. They appear after they sign in on the Rewards tab.'
      : query.trim()
        ? 'No customers match this search.'
        : 'No customers are ready to redeem yet.';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <label className="flex flex-1 items-center gap-2 rounded-xl border border-[#EADBCB] bg-white px-3">
          <Search className="w-4 h-4 text-[#7A6A5E]" />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search name or phone"
            aria-label="Search customers"
            className="w-full min-h-[44px] bg-transparent text-sm focus:outline-none"
          />
        </label>
        <div className="flex items-center gap-2">
          <div className="flex gap-2" role="tablist" aria-label="Filter customers">
            {(['all', 'ready'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                onClick={() => onFilter(f)}
                className={`min-h-[40px] px-3.5 rounded-full text-sm font-semibold border transition whitespace-nowrap ${filter === f ? 'bg-[#3B2418] text-white border-[#3B2418]' : 'bg-white text-[#2A1A12] border-[#EADBCB]'}`}
              >
                {f === 'all' ? 'All' : 'Ready to redeem'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onExport}
            disabled={!canExport}
            className="min-h-[40px] px-3 rounded-xl border border-[#EADBCB] bg-white text-sm font-semibold flex items-center gap-1.5 hover:bg-[#FBF4EC] disabled:opacity-40 shrink-0"
          >
            <Download className="w-4 h-4" /> <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>

      {!loading && customers.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[#D9C7B4] p-6 text-center text-sm text-[#7A6A5E]">{emptyText}</div>
      )}

      {customers.length > 0 && (
        <>
          <div className="hidden md:block overflow-hidden rounded-2xl border border-[#EADBCB] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#FBF4EC] text-left text-xs font-semibold uppercase tracking-wide text-[#7A6A5E]">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Stamps</th>
                  <th className="px-4 py-3">Free drinks</th>
                  <th className="px-4 py-3">Last visit</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EADF]">
                {customers.map((c) => (
                  <tr key={c.phone}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{c.firstName}</div>
                      <div className="font-mono-num text-xs text-[#7A6A5E]">{formatPhoneDisplay(c.phone)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <StampDots stamps={c.stamps} />
                        <span className="text-xs text-[#7A6A5E]">
                          {c.stamps}/{STAMPS_FOR_FREE_DRINK}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono-num">{c.freeDrinksRedeemed}</td>
                    <td className="px-4 py-3 text-[#7A6A5E]">{formatDate(c.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <RowActions
                          customer={c}
                          busy={busyPhone === c.phone}
                          onStamp={() => onStamp(c)}
                          onRedeem={() => onRedeem(c)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2.5 md:hidden">
            {customers.map((c) => (
              <li key={c.phone} className="rounded-2xl border border-[#EADBCB] bg-white p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{c.firstName}</div>
                    <div className="font-mono-num text-xs text-[#7A6A5E]">{formatPhoneDisplay(c.phone)}</div>
                  </div>
                  <div className="text-right text-[11px] text-[#7A6A5E] shrink-0">
                    <div>Last visit</div>
                    <div>{formatDate(c.updatedAt)}</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="space-y-1.5">
                    <StampDots stamps={c.stamps} />
                    <div className="text-xs text-[#7A6A5E]">
                      {c.stamps}/{STAMPS_FOR_FREE_DRINK} stamps · {c.freeDrinksRedeemed} redeemed
                    </div>
                  </div>
                  <RowActions
                    customer={c}
                    busy={busyPhone === c.phone}
                    onStamp={() => onStamp(c)}
                    onRedeem={() => onRedeem(c)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function AdminScreen({ onBack, onNotify }: { onBack: () => void; onNotify: (message: string) => void }) {
  const [pin, setPin] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  });
  const [phoneInput, setPhoneInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [view, setView] = useState<View>('overview');
  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [overview, setOverview] = useState<AdminOverview>(EMPTY_OVERVIEW);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busyPhone, setBusyPhone] = useState<string | null>(null);

  const load = useCallback(async (activePin: string) => {
    setLoading(true);
    setError(null);
    try {
      const [list, stats] = await Promise.all([loyaltyStore.adminListCustomers(activePin), loyaltyStore.adminOverview(activePin)]);
      setCustomers(list);
      setOverview(stats);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.includes('ADMIN_PIN_WRONG')) {
        setPin(null);
        sessionStorage.removeItem(SESSION_KEY);
        setError('Your session has expired. Sign in again.');
      } else {
        setError('Could not load the dashboard. Check the connection.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (pin) void load(pin);
  }, [pin, load]);

  const submitSignIn = async (e: FormEvent) => {
    e.preventDefault();
    if (signingIn || !phoneInput.trim() || passwordInput.length < 8) return;
    setSigningIn(true);
    setError(null);
    try {
      const session = await adminSignIn(phoneInput.trim(), passwordInput);
      sessionStorage.setItem(SESSION_KEY, session.token);
      setPin(session.token);
      setPasswordInput('');
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_CREDENTIALS') setError('Phone or password is wrong.');
      else if (code === 'NOT_A_MANAGER') setError('This account does not have manager access.');
      else if (code === 'EMPLOYEE_INACTIVE') setError('This account is inactive.');
      else if (code === 'TOO_MANY_ATTEMPTS') setError('Too many wrong attempts. Wait 15 minutes and try again.');
      else setError('Could not sign in. Check the connection and try again.');
    } finally {
      setSigningIn(false);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((c) => {
      if (filter === 'ready' && c.stamps < STAMPS_FOR_FREE_DRINK) return false;
      if (!q) return true;
      return c.firstName.toLowerCase().includes(q) || c.phone.includes(q.replace(/\s|-/g, ''));
    });
  }, [customers, query, filter]);

  const ready = useMemo(() => customers.filter((c) => c.stamps >= STAMPS_FOR_FREE_DRINK), [customers]);

  const refreshOverview = useCallback(async (activePin: string) => {
    try {
      setOverview(await loyaltyStore.adminOverview(activePin));
    } catch {
      // Keep the last numbers on screen; the next full refresh will retry.
    }
  }, []);

  const act = async (phone: string, run: () => Promise<LoyaltyCustomer>, done: string) => {
    if (!pin) return;
    setBusyPhone(phone);
    try {
      const updated = await run();
      setCustomers((list) => list.map((c) => (c.phone === phone ? updated : c)));
      onNotify(done);
      void refreshOverview(pin);
    } catch {
      onNotify('Action failed. Try again.');
    } finally {
      setBusyPhone(null);
    }
  };

  const stamp = (c: LoyaltyCustomer) => {
    if (!pin) return;
    void act(c.phone, () => loyaltyStore.adminAddStamp(pin, c.phone), `+1 stamp for ${c.firstName}`);
  };

  const redeem = (c: LoyaltyCustomer) => {
    if (!pin) return;
    void act(c.phone, () => loyaltyStore.adminRedeemFreeDrink(pin, c.phone), `Free drink redeemed for ${c.firstName}`);
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(visible)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `buna-room-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!pin) {
    return (
      <div className="min-h-screen bg-[#FBF4EC] flex flex-col">
        <div className="h-14 px-4 flex items-center">
          <button type="button" onClick={onBack} className="min-h-[40px] px-2.5 -ml-2 rounded-xl text-sm font-medium text-[#2A1A12] hover:bg-white flex items-center gap-1.5">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to cafe</span>
          </button>
        </div>
        <div className="flex-1 flex items-center justify-center px-5 pb-16">
          <form onSubmit={submitSignIn} className="w-full max-w-sm rounded-3xl border border-[#EADBCB] bg-white p-7 shadow-sm flex flex-col items-center gap-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#3B2418] flex items-center justify-center">
              <ShieldCheck className="w-7 h-7 text-white" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#7A6A5E]">Buna Room</div>
              <h1 className="font-display text-xl font-semibold text-[#2A1A12]">Manager sign-in</h1>
              <p className="mt-1 text-sm text-[#7A6A5E]">Sign in with your phone number and password.</p>
            </div>
            {error && <p role="alert" className="text-sm text-[#B4553A]">{error}</p>}
            <input
              type="tel"
              inputMode="tel"
              autoComplete="username"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="Phone number"
              aria-label="Phone number"
              className="w-full rounded-xl border border-[#EADBCB] bg-[#FBF4EC] px-4 py-3 text-center text-lg focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30"
            />
            <input
              type="password"
              autoComplete="current-password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Password"
              aria-label="Password"
              className="w-full rounded-xl border border-[#EADBCB] bg-[#FBF4EC] px-4 py-3 text-center text-lg focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30"
            />
            <button
              type="submit"
              disabled={signingIn || !phoneInput.trim() || passwordInput.length < 8}
              className="w-full min-h-[48px] rounded-xl bg-[#3B2418] text-white font-semibold disabled:opacity-40 active:scale-[0.99] transition"
            >
              {signingIn ? 'Signing in…' : 'Sign in to manager portal'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const current = NAV.find((n) => n.id === view) ?? NAV[0];
  const todayLabel = new Date().toLocaleDateString(undefined, {
    timeZone: CAFE_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-[#FBF4EC] text-[#2A1A12] lg:flex">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col gap-6 border-r border-[#EADBCB] bg-white p-4 sticky top-0 h-screen">
        <div className="flex items-center gap-3 px-2 pt-2">
          <div className="w-9 h-9 rounded-xl bg-[#3B2418] text-white flex items-center justify-center font-display font-semibold">B</div>
          <div>
            <div className="font-semibold leading-tight">Buna Room</div>
            <div className="text-xs text-[#7A6A5E]">Manager portal</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1" aria-label="Admin sections">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] px-3 rounded-xl text-sm font-semibold flex items-center gap-3 transition ${active ? 'bg-[#3B2418] text-white' : 'text-[#2A1A12] hover:bg-[#FBF4EC]'}`}
              >
                <Icon className="w-4 h-4" /> {item.label}
              </button>
            );
          })}
        </nav>
        <button type="button" onClick={onBack} className="mt-auto min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#7A6A5E] hover:bg-[#FBF4EC] flex items-center gap-2">
          <ArrowLeft className="w-4 h-4" /> Back to cafe
        </button>
      </aside>

      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-10 border-b border-[#EADBCB] bg-[#FBF4EC]/95 backdrop-blur px-4 lg:px-8 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <button type="button" onClick={onBack} className="lg:hidden -ml-2 mb-1 min-h-[36px] px-2 rounded-lg text-xs font-medium text-[#7A6A5E] flex items-center gap-1">
                <ArrowLeft className="w-3.5 h-3.5" /> Back to cafe
              </button>
              <h1 className="font-display text-xl lg:text-2xl font-semibold truncate">{current.title}</h1>
              <p className="text-xs text-[#7A6A5E]">{todayLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => void load(pin)}
              aria-label="Refresh"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-[#EADBCB] bg-white flex items-center justify-center hover:bg-[#FBF4EC] shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden" role="tablist" aria-label="Admin sections">
            {NAV.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(item.id)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap px-3.5 rounded-full text-sm font-semibold border transition ${active ? 'bg-[#3B2418] text-white border-[#3B2418]' : 'bg-white text-[#2A1A12] border-[#EADBCB]'}`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>

        <main className="px-4 lg:px-8 py-6 max-w-6xl">
          {error && <div className="mb-4 rounded-xl bg-[#B4553A]/10 text-[#8A4A2E] text-sm px-3.5 py-2.5">{error}</div>}

          {view === 'overview' && (
            <OverviewView stats={overview} ready={ready} busyPhone={busyPhone} onRedeem={redeem} loading={loading} />
          )}
          {view === 'waiters' && <WaitersSection pin={pin} onNotify={onNotify} />}
          {view === 'menu' && <MenuSection pin={pin} onNotify={onNotify} />}
          {view === 'games' && <GamesSection pin={pin} onNotify={onNotify} />}
          {view === 'finance' && <FinanceSection pin={pin} onNotify={onNotify} />}
          {view === 'reports' && <ReportsSection pin={pin} onNotify={onNotify} />}
          {view === 'customers' && (
            <CustomersView
              customers={visible}
              totalCount={customers.length}
              query={query}
              onQuery={setQuery}
              filter={filter}
              onFilter={setFilter}
              loading={loading}
              busyPhone={busyPhone}
              onStamp={stamp}
              onRedeem={redeem}
              onExport={exportCsv}
              canExport={visible.length > 0}
            />
          )}
        </main>
      </div>
    </div>
  );
}
