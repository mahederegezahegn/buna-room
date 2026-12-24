import { useEffect, useState, type FormEvent } from 'react';

import {
  adminBillRecord,
  adminBillSetStatus,
  adminBillsForDay,
  adminWaiters,
  type BillRow,
  type BillsPayload,
  type PaymentMethod,
  type WaiterRow,
} from '../../services/adminApi';
import { CAFE_TIME_ZONE, describeAdminError, formatDayTime, formatEtb, Notice, Panel, StatusPill } from './adminUi';

const METHOD_LABEL: Record<PaymentMethod, string> = { cbe: 'CBE transfer', telebirr: 'Telebirr', cash: 'Cash' };

const STATUS_TONE = { pending: 'amber', verified: 'brown', paid: 'green' } as const;
const STATUS_LABEL = { pending: 'Pending', verified: 'Manually verified', paid: 'Paid' } as const;

function todayInCafe(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAFE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-[#EADBCB] bg-white p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-[#7A6A5E]">{label}</div>
      <div className="mt-2 font-mono-num text-2xl font-semibold">{value}</div>
      <div className="mt-1 text-xs text-[#7A6A5E]">{hint}</div>
    </div>
  );
}

function RecordForm({
  pin,
  waiters,
  busy,
  onSaved,
  onNotify,
}: {
  pin: string;
  waiters: WaiterRow[];
  busy: boolean;
  onSaved: () => void;
  onNotify: (m: string) => void;
}) {
  const [tableLabel, setTableLabel] = useState('');
  const [waiterId, setWaiterId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('telebirr');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);

  const amountNumber = Math.round(Number(amount));
  const valid = amountNumber > 0 && (method === 'cash' || reference.trim().length > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || saving || busy) return;
    setSaving(true);
    try {
      await adminBillRecord(pin, { tableLabel, waiterId: waiterId || null, amountEtb: amountNumber, method, reference: reference.trim() });
      setTableLabel('');
      setAmount('');
      setReference('');
      onNotify(method === 'cash' ? 'Cash payment recorded as paid' : 'Payment recorded, waiting for verification');
      onSaved();
    } catch (err) {
      onNotify(describeAdminError(err instanceof Error ? err.message : ''));
    } finally {
      setSaving(false);
    }
  };

  const field = 'w-full rounded-xl border border-[#EADBCB] bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30';

  return (
    <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-6 xl:items-end">
      <label className="space-y-1">
        <span className="text-xs font-semibold text-[#7A6A5E]">Table</span>
        <input value={tableLabel} onChange={(e) => setTableLabel(e.target.value)} placeholder="e.g. Table 4" className={field} />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-semibold text-[#7A6A5E]">Waiter</span>
        <select value={waiterId} onChange={(e) => setWaiterId(e.target.value)} className={field}>
          <option value="">Not set</option>
          {waiters.filter((w) => w.active).map((w) => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </select>
      </label>
      <label className="space-y-1">
        <span className="text-xs font-semibold text-[#7A6A5E]">Amount (ETB)</span>
        <input type="number" min={1} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} font-mono-num`} />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-semibold text-[#7A6A5E]">Method</span>
        <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={field}>
          <option value="telebirr">Telebirr</option>
          <option value="cbe">CBE transfer</option>
          <option value="cash">Cash</option>
        </select>
      </label>
      <label className="space-y-1">
        <span className="text-xs font-semibold text-[#7A6A5E]">{method === 'cash' ? 'Note (optional)' : 'Transaction reference'}</span>
        <input value={reference} onChange={(e) => setReference(e.target.value)} className={`${field} font-mono-num`} />
      </label>
      <button type="submit" disabled={!valid || saving || busy} className="min-h-[44px] rounded-xl bg-[#3B2418] px-4 text-sm font-semibold text-white disabled:opacity-40">
        {saving ? 'Recording…' : 'Record payment'}
      </button>
    </form>
  );
}

export function FinanceSection({ pin, onNotify }: { pin: string; onNotify: (message: string) => void }) {
  const [day, setDay] = useState(todayInCafe());
  const [data, setData] = useState<BillsPayload | null>(null);
  const [waiters, setWaiters] = useState<WaiterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [bills, staff] = await Promise.all([adminBillsForDay(pin, day), adminWaiters(pin)]);
        if (!cancelled) {
          setData(bills);
          setWaiters(staff.waiters);
        }
      } catch (e) {
        if (!cancelled) setError(describeAdminError(e instanceof Error ? e.message : ''));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pin, day, reloadKey]);

  const setStatus = async (bill: BillRow, status: 'verified' | 'paid') => {
    setBusyId(bill.id);
    try {
      await adminBillSetStatus(pin, bill.id, status);
      onNotify(status === 'verified' ? `Bill #${bill.billNo} verified` : `Bill #${bill.billNo} marked paid`);
      setReloadKey((k) => k + 1);
    } catch (e) {
      onNotify(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setBusyId(null);
    }
  };

  const totals = data?.totals ?? { pendingCount: 0, pendingEtb: 0, verifiedEtb: 0, paidEtb: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-center gap-2 text-sm">
          <span className="font-semibold text-[#7A6A5E]">Day</span>
          <input type="date" value={day} max={todayInCafe()} onChange={(e) => e.target.value && setDay(e.target.value)} className="rounded-xl border border-[#EADBCB] bg-white px-3 py-2 font-mono-num" />
        </label>
        <span className="text-xs text-[#7A6A5E]">Figures are Addis Ababa time. Digital payments need a manual check of the reference.</span>
      </div>

      {error && <Notice>{error}</Notice>}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Paid (settled)" value={formatEtb(totals.paidEtb)} hint="Cash and verified payments" />
        <Stat label="Manually verified" value={formatEtb(totals.verifiedEtb)} hint="Reference checked, not yet paid" />
        <Stat label="Pending verification" value={formatEtb(totals.pendingEtb)} hint={`${totals.pendingCount} bill${totals.pendingCount === 1 ? '' : 's'} waiting`} />
        <Stat label="Bills today" value={String(data?.bills.length ?? 0)} hint="Recorded for this day" />
      </div>

      <Panel title="Record a payment">
        <RecordForm pin={pin} waiters={waiters} busy={loading} onSaved={() => setReloadKey((k) => k + 1)} onNotify={onNotify} />
      </Panel>

      <Panel title="Bills">
        {loading ? (
          <p className="px-4 py-8 text-center text-sm text-[#7A6A5E]">Loading bills…</p>
        ) : !data || data.bills.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[#7A6A5E]">No bills recorded for this day.</p>
        ) : (
          <ul className="divide-y divide-[#F3EADF]">
            {data.bills.map((b) => (
              <li key={b.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num font-semibold">#{b.billNo}</span>
                    <StatusPill tone={STATUS_TONE[b.status]}>{STATUS_LABEL[b.status]}</StatusPill>
                  </div>
                  <div className="text-xs text-[#7A6A5E]">
                    {b.tableLabel || 'No table'} · {b.waiterName ?? 'No waiter'} · {METHOD_LABEL[b.method]}
                    {b.reference && <> · <span className="font-mono-num">{b.reference}</span></>}
                  </div>
                  <div className="text-xs text-[#7A6A5E]">{formatDayTime(b.createdAt)}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-num font-semibold">{formatEtb(b.amountEtb)}</span>
                  {b.status === 'pending' && (
                    <button type="button" disabled={busyId === b.id} onClick={() => void setStatus(b, 'verified')} className="min-h-[36px] rounded-lg border border-[#EADBCB] px-3 text-sm font-semibold hover:bg-[#FBF4EC] disabled:opacity-40">
                      Verify
                    </button>
                  )}
                  {b.status !== 'paid' && (
                    <button type="button" disabled={busyId === b.id} onClick={() => void setStatus(b, 'paid')} className="min-h-[36px] rounded-lg bg-[#2E7D4F] px-3 text-sm font-semibold text-white disabled:opacity-40">
                      Mark paid
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
