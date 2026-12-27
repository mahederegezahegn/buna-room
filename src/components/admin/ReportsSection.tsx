import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';

import { adminReports, type PaymentMethod, type ReportsPayload } from '../../services/adminApi';
import { describeAdminError, formatEtb, Notice, Panel } from './adminUi';

const RANGES = [7, 14, 30] as const;
type Range = (typeof RANGES)[number];

const METHOD_LABEL: Record<PaymentMethod, string> = { telebirr: 'Telebirr', cbe: 'CBE transfer', cash: 'Cash' };
const METHOD_COLOR: Record<PaymentMethod, string> = { telebirr: '#3B2418', cbe: '#8A5A3C', cash: '#C98A1B' };

function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
}

function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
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

function exportCsv(data: ReportsPayload) {
  const rows = [
    ['Day', 'Bills', 'Collected (ETB)', 'Pending (ETB)', 'Stamps'],
    ...data.daily.map((d) => [d.day, String(d.bills), String(d.collectedEtb), String(d.pendingEtb), String(d.stamps)]),
  ];
  const csv = rows.map((r) => r.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `buna-room-report-${data.from}-to-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReportsSection({ pin, onNotify }: { pin: string; onNotify: (message: string) => void }) {
  const [range, setRange] = useState<Range>(14);
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminReports(pin, range));
    } catch (err) {
      const message = describeAdminError(err instanceof Error ? err.message : '');
      setError(message);
      onNotify(message);
    } finally {
      setLoading(false);
    }
  }, [pin, range, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = data?.totals;
  const collectedEtb = totals?.collectedEtb ?? 0;
  const averageBill = totals && totals.bills > 0 ? Math.round(totals.collectedEtb / totals.bills) : 0;
  const maxDaily = Math.max(1, ...(data?.daily.map((d) => d.collectedEtb) ?? [0]));
  const methodTotal = (data?.methods ?? []).reduce((sum, m) => sum + m.collectedEtb, 0);
  const isEmpty = !!totals && totals.bills === 0 && totals.stamps === 0 && totals.pendingBills === 0;
  const labelStep = range > 14 ? 3 : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Report period" className="inline-flex rounded-full border border-[#EADBCB] bg-white p-1">
          {RANGES.map((r) => {
            const active = r === range;
            return (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRange(r)}
                className={`min-h-[36px] rounded-full px-4 text-sm font-semibold transition ${active ? 'bg-[#3B2418] text-white' : 'text-[#2A1A12]'}`}
              >
                Last {r} days
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => data && exportCsv(data)}
            disabled={!data || loading}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#EADBCB] bg-white px-4 text-sm font-semibold text-[#2A1A12] disabled:opacity-40"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh report"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#EADBCB] bg-white disabled:opacity-40"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && <Notice>{error}</Notice>}
      {data && (
        <p className="text-xs text-[#7A6A5E]">
          {dayLabel(data.from)} to {dayLabel(data.to)} · Addis Ababa time · Collected = paid or verified bills
        </p>
      )}

      {totals && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Stat label="Collected" value={formatEtb(collectedEtb)} hint={`${totals.bills} bills settled`} />
          <Stat label="Average bill" value={formatEtb(averageBill)} hint="Per settled bill" />
          <Stat label="Waiting for verification" value={formatEtb(totals.pendingEtb)} hint={`${totals.pendingBills} pending bills`} />
          <Stat label="Stamps given" value={String(totals.stamps)} hint={`${totals.activeCustomers} customers stamped · ${totals.newCustomers} new`} />
        </div>
      )}

      {isEmpty && <Notice tone="info">No bills or stamps in this period yet.</Notice>}

      {data && (
        <Panel title="Collected per day">
          <div className="overflow-x-auto p-4">
            <div className="flex h-56 items-end gap-1.5" style={{ minWidth: `${Math.max(data.daily.length, 1) * 28}px` }}>
              {data.daily.map((d, i) => {
                const pct = (d.collectedEtb / maxDaily) * 100;
                return (
                  <div key={d.day} className="flex h-full flex-1 flex-col justify-end" title={`${dayLabel(d.day)}: ${formatEtb(d.collectedEtb)} from ${d.bills} bills`}>
                    <div
                      className={`w-full rounded-t-md ${d.collectedEtb > 0 ? 'bg-[#3B2418]' : 'bg-[#EADBCB]'}`}
                      style={{ height: `${d.collectedEtb > 0 ? Math.max(pct, 3) : 3}%` }}
                    />
                    <div className="mt-2 h-4 text-center text-[10px] text-[#7A6A5E]">{i % labelStep === 0 ? dayLabel(d.day) : ''}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>
      )}

      {data && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Payment mix">
            {data.methods.length === 0 ? (
              <p className="p-6 text-center text-sm text-[#7A6A5E]">No settled payments in this period.</p>
            ) : (
              <ul className="divide-y divide-[#EFE4D6]">
                {data.methods.map((m) => {
                  const share = percent(m.collectedEtb, methodTotal);
                  return (
                    <li key={m.method} className="space-y-2 px-4 py-3">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-[#2A1A12]">{METHOD_LABEL[m.method]}</span>
                        <span className="font-mono-num text-[#5A4636]">
                          {formatEtb(m.collectedEtb)} · {share}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#EFE4D6]">
                        <div className="h-full rounded-full" style={{ width: `${share}%`, background: METHOD_COLOR[m.method] }} />
                      </div>
                      <div className="text-xs text-[#7A6A5E]">{m.bills} bills</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Waiters">
            {data.waiters.length === 0 ? (
              <p className="p-6 text-center text-sm text-[#7A6A5E]">No settled bills in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[#FBF6EF] text-left text-xs uppercase tracking-wide text-[#7A6A5E]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Waiter</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Bills</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Collected</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE4D6]">
                    {data.waiters.map((w) => (
                      <tr key={w.name}>
                        <td className="px-4 py-3 font-semibold text-[#2A1A12]">{w.name}</td>
                        <td className="px-4 py-3 text-right font-mono-num">{w.bills}</td>
                        <td className="px-4 py-3 text-right font-mono-num">{formatEtb(w.collectedEtb)}</td>
                        <td className="px-4 py-3 text-right font-mono-num text-[#5A4636]">{percent(w.collectedEtb, collectedEtb)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      {data && (
        <Panel title="Day by day">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="bg-[#FBF6EF] text-left text-xs uppercase tracking-wide text-[#7A6A5E]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Day</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Bills</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Collected</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Pending</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Stamps</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE4D6]">
                {[...data.daily].reverse().map((d) => (
                  <tr key={d.day} className={d.bills === 0 && d.stamps === 0 ? 'text-[#A8998B]' : ''}>
                    <td className="px-4 py-2.5 font-semibold">{dayLabel(d.day)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{d.bills}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{formatEtb(d.collectedEtb)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{formatEtb(d.pendingEtb)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{d.stamps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {loading && !data && <p className="text-center text-sm text-[#7A6A5E]">Loading report…</p>}
    </div>
  );
}
