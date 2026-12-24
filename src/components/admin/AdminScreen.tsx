import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, Download, Gift, Plus, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import {
  formatPhoneDisplay,
  loyaltyStore,
  STAMPS_FOR_FREE_DRINK,
  type LoyaltyCustomer,
} from '../../services/loyaltyStore';

const PIN_KEY = 'buna_room_admin_pin_session';

type Filter = 'all' | 'ready';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function toCsv(rows: LoyaltyCustomer[]): string {
  const header = ['phone', 'first_name', 'stamps', 'total_stamps_earned', 'free_drinks_redeemed', 'spins_completed', 'updated_at'];
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const body = rows.map((r) =>
    [r.phone, r.firstName, r.stamps, r.totalStampsEarned, r.freeDrinksRedeemed, r.spinsCompleted, r.updatedAt].map(esc).join(',')
  );
  return [header.join(','), ...body].join('\n');
}

function StatCard({ label, value, tone }: { label: string; value: number; tone?: 'accent' }) {
  return (
    <div className="rounded-2xl border border-[#EADBCB] bg-white p-3.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#7A6A5E]">{label}</div>
      <div className={`mt-1 font-mono-num text-2xl font-semibold ${tone === 'accent' ? 'text-[#B4553A]' : 'text-[#2A1A12]'}`}>{value}</div>
    </div>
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

export function AdminScreen({ onBack, onNotify }: { onBack: () => void; onNotify: (message: string) => void }) {
  const [pin, setPin] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(PIN_KEY);
    } catch {
      return null;
    }
  });
  const [pinInput, setPinInput] = useState('');
  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busyPhone, setBusyPhone] = useState<string | null>(null);

  const load = useCallback(
    async (activePin: string) => {
      setLoading(true);
      setError(null);
      try {
        setCustomers(await loyaltyStore.adminListCustomers(activePin));
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        if (msg.includes('ADMIN_PIN_WRONG')) {
          setPin(null);
          sessionStorage.removeItem(PIN_KEY);
          setError('Wrong PIN.');
        } else if (msg.includes('ADMIN_PIN_NOT_SET')) {
          setError('The admin PIN is not set on the server yet.');
        } else {
          setError('Could not load customers. Check the connection.');
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (pin) void load(pin);
  }, [pin, load]);

  const submitPin = (e: FormEvent) => {
    e.preventDefault();
    const entered = pinInput.trim();
    if (!entered) return;
    sessionStorage.setItem(PIN_KEY, entered);
    setPin(entered);
    setPinInput('');
  };

  const stats = useMemo(
    () => ({
      customers: customers.length,
      ready: customers.filter((c) => c.stamps >= STAMPS_FOR_FREE_DRINK).length,
      stampsGiven: customers.reduce((n, c) => n + c.totalStampsEarned, 0),
      drinksRedeemed: customers.reduce((n, c) => n + c.freeDrinksRedeemed, 0),
    }),
    [customers]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((c) => {
      if (filter === 'ready' && c.stamps < STAMPS_FOR_FREE_DRINK) return false;
      if (!q) return true;
      return c.firstName.toLowerCase().includes(q) || c.phone.includes(q.replace(/\s|-/g, ''));
    });
  }, [customers, query, filter]);

  const act = async (phone: string, run: () => Promise<LoyaltyCustomer>, done: string) => {
    if (!pin) return;
    setBusyPhone(phone);
    try {
      const updated = await run();
      setCustomers((list) => list.map((c) => (c.phone === phone ? updated : c)));
      onNotify(done);
    } catch {
      onNotify('Action failed. Try again.');
    } finally {
      setBusyPhone(null);
    }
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
        <div className="h-14 px-4 border-b border-[#EADBCB] bg-white flex items-center">
          <button type="button" onClick={onBack} className="min-h-[40px] px-2.5 -ml-2 rounded-xl text-sm font-medium text-[#2A1A12] hover:bg-[#FBF4EC] flex items-center gap-1.5">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to cafe</span>
          </button>
        </div>
        <form onSubmit={submitPin} className="flex-1 px-5 py-10 flex flex-col items-center justify-center gap-4 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#3B2418]/10 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-[#3B2418]" />
          </div>
          <h1 className="font-display text-xl font-semibold text-[#2A1A12]">Manager portal</h1>
          <p className="text-sm text-[#7A6A5E] max-w-xs">Enter the staff PIN to see customers and cards.</p>
          {error && <p className="text-sm text-[#B4553A]">{error}</p>}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Staff PIN"
            aria-label="Staff PIN"
            className="w-full max-w-xs rounded-xl border border-[#EADBCB] bg-white px-4 py-3 text-center text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30"
          />
          <button type="submit" disabled={!pinInput.trim()} className="w-full max-w-xs min-h-[48px] rounded-xl bg-[#3B2418] text-white font-semibold disabled:opacity-40 active:scale-[0.99] transition">
            Open admin
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FBF4EC] flex flex-col">
      <div className="h-14 px-4 border-b border-[#EADBCB] bg-white flex items-center justify-between">
        <button type="button" onClick={onBack} className="min-h-[40px] px-2.5 -ml-2 rounded-xl text-sm font-medium text-[#2A1A12] hover:bg-[#FBF4EC] flex items-center gap-1.5">
          <ArrowLeft className="w-4 h-4" />
          <span>Back to cafe</span>
        </button>
        <span className="text-xs font-semibold text-[#3B2418]">Manager portal</span>
      </div>

      <div className="px-4 py-5 space-y-4">
        <div className="grid grid-cols-2 gap-2.5">
          <StatCard label="Customers" value={stats.customers} />
          <StatCard label="Ready to redeem" value={stats.ready} tone="accent" />
          <StatCard label="Stamps given" value={stats.stampsGiven} />
          <StatCard label="Free drinks" value={stats.drinksRedeemed} />
        </div>

        <div className="flex gap-2">
          <label className="flex-1 flex items-center gap-2 rounded-xl border border-[#EADBCB] bg-white px-3">
            <Search className="w-4 h-4 text-[#7A6A5E]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or phone"
              aria-label="Search customers"
              className="w-full min-h-[44px] bg-transparent text-sm focus:outline-none"
            />
          </label>
          <button type="button" onClick={() => void load(pin)} aria-label="Refresh" className="min-h-[44px] min-w-[44px] rounded-xl border border-[#EADBCB] bg-white flex items-center justify-center hover:bg-[#FBF4EC]">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={exportCsv} aria-label="Export CSV" disabled={visible.length === 0} className="min-h-[44px] min-w-[44px] rounded-xl border border-[#EADBCB] bg-white flex items-center justify-center hover:bg-[#FBF4EC] disabled:opacity-40">
            <Download className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-2" role="tablist" aria-label="Filter customers">
          {(['all', 'ready'] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-[36px] px-3.5 rounded-full text-sm font-semibold border transition ${filter === f ? 'bg-[#3B2418] text-white border-[#3B2418]' : 'bg-white text-[#2A1A12] border-[#EADBCB]'}`}
            >
              {f === 'all' ? 'All' : 'Ready to redeem'}
            </button>
          ))}
        </div>

        {error && <div className="rounded-xl bg-[#B4553A]/10 text-[#8A4A2E] text-sm px-3.5 py-2.5">{error}</div>}

        {!loading && visible.length === 0 && !error && (
          <div className="rounded-2xl border border-dashed border-[#D9C7B4] p-6 text-center text-sm text-[#7A6A5E]">
            {customers.length === 0 ? 'No customers yet. They appear after they sign in on the Rewards tab.' : query.trim() ? 'No customers match this search.' : 'No customers are ready to redeem yet.'}
          </div>
        )}

        <ul className="space-y-2.5">
          {visible.map((c) => {
            const ready = c.stamps >= STAMPS_FOR_FREE_DRINK;
            const busy = busyPhone === c.phone;
            return (
              <li key={c.phone} className="rounded-2xl border border-[#EADBCB] bg-white p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#2A1A12] truncate">{c.firstName}</div>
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
                      {c.stamps}/{STAMPS_FOR_FREE_DRINK} stamps · {c.freeDrinksRedeemed} {c.freeDrinksRedeemed === 1 ? "drink" : "drinks"} redeemed
                    </div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy || ready}
                      onClick={() => act(c.phone, () => loyaltyStore.adminAddStamp(pin, c.phone), `+1 stamp for ${c.firstName}`)}
                      aria-label={`Add a stamp for ${c.firstName}`}
                      className="min-h-[40px] px-3 rounded-xl border border-[#EADBCB] bg-white text-sm font-semibold flex items-center gap-1 disabled:opacity-40 hover:bg-[#FBF4EC]"
                    >
                      <Plus className="w-4 h-4" /> Stamp
                    </button>
                    <button
                      type="button"
                      disabled={busy || !ready}
                      onClick={() => act(c.phone, () => loyaltyStore.adminRedeemFreeDrink(pin, c.phone), `Free drink redeemed for ${c.firstName}`)}
                      aria-label={`Redeem free drink for ${c.firstName}`}
                      className="min-h-[40px] px-3 rounded-xl bg-[#B4553A] text-white text-sm font-semibold flex items-center gap-1 disabled:opacity-40"
                    >
                      <Gift className="w-4 h-4" /> Redeem
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
