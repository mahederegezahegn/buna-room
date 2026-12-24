import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';

import {
  adminWaiterCheckIn,
  adminWaiterCheckOut,
  adminWaiterSave,
  adminWaiters,
  adminWaiterSetActive,
  type WaiterRow,
  type WaitersPayload,
  type WaiterStatus,
} from '../../services/adminApi';
import { describeAdminError, formatDayTime, formatTimeOfDay, Notice, Panel, StatusPill } from './adminUi';

const STATUS_LABEL: Record<WaiterStatus, string> = {
  on_shift: 'On shift',
  off_duty: 'Off duty',
  inactive: 'Inactive',
};

const STATUS_TONE: Record<WaiterStatus, 'green' | 'grey' | 'red'> = {
  on_shift: 'green',
  off_duty: 'grey',
  inactive: 'red',
};

type Draft = { id: string | null; name: string; phone: string };

function WaiterForm({ draft, busy, onCancel, onSave }: { draft: Draft; busy: boolean; onCancel: () => void; onSave: (d: Draft) => void }) {
  const [form, setForm] = useState<Draft>(draft);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (form.name.trim() && !busy) onSave({ ...form, name: form.name.trim(), phone: form.phone.trim() });
  };
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#2A1A12]/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={form.id ? 'Edit waiter' : 'Add waiter'}>
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="font-display text-lg font-semibold">{form.id ? 'Edit waiter' : 'Add waiter'}</h2>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#7A6A5E]">Name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-xl border border-[#EADBCB] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30" />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#7A6A5E]">Phone (optional)</span>
          <input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-[#EADBCB] px-3 py-2.5 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="min-h-[44px] rounded-xl border border-[#EADBCB] px-4 text-sm font-semibold hover:bg-[#FBF4EC]">Cancel</button>
          <button type="submit" disabled={!form.name.trim() || busy} className="min-h-[44px] rounded-xl bg-[#3B2418] px-4 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? 'Saving…' : 'Save waiter'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function WaitersSection({ pin, onNotify }: { pin: string; onNotify: (message: string) => void }) {
  const [data, setData] = useState<WaitersPayload>({ waiters: [], history: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reload = async () => {
    setError(null);
    try {
      setData(await adminWaiters(pin));
    } catch (e) {
      setError(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void reload();
    // reload when the PIN changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  // Runs one action for a waiter, then reloads so status and history stay accurate.
  const act = async (waiter: WaiterRow, run: () => Promise<void>, done: string) => {
    setBusyId(waiter.id);
    try {
      await run();
      onNotify(done);
      await reload();
    } catch (e) {
      onNotify(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setBusyId(null);
    }
  };

  const saveWaiter = async (d: Draft) => {
    setSaving(true);
    try {
      await adminWaiterSave(pin, { id: d.id, name: d.name, phone: d.phone });
      setDraft(null);
      onNotify(`Saved ${d.name}`);
      await reload();
    } catch (e) {
      onNotify(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setSaving(false);
    }
  };

  const onShift = data.waiters.filter((w) => w.status === 'on_shift').length;
  const active = data.waiters.filter((w) => w.active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[#5A4636]">
          <span className="font-mono-num font-semibold">{onShift}</span> of <span className="font-mono-num">{active}</span> active waiters on shift
        </p>
        <button type="button" onClick={() => setDraft({ id: null, name: '', phone: '' })} className="min-h-[44px] rounded-xl bg-[#3B2418] px-4 text-sm font-semibold text-white flex items-center justify-center gap-1.5">
          <Plus className="h-4 w-4" /> Add waiter
        </button>
      </div>

      {error && <Notice>{error}</Notice>}

      <Panel title="Waiter profiles">
        {loading ? (
          <p className="px-4 py-8 text-center text-sm text-[#7A6A5E]">Loading waiters…</p>
        ) : data.waiters.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[#7A6A5E]">No waiters yet. Add one to start tracking shifts.</p>
        ) : (
          <ul className="divide-y divide-[#F3EADF]">
            {data.waiters.map((w) => (
              <li key={w.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{w.name}</span>
                    <StatusPill tone={STATUS_TONE[w.status]}>{STATUS_LABEL[w.status]}</StatusPill>
                  </div>
                  <div className="text-xs text-[#7A6A5E]">
                    {w.phone ? <span className="font-mono-num">{w.phone}</span> : 'No phone'}
                    {w.status === 'on_shift' && w.checkedInAt && <> · since {formatTimeOfDay(w.checkedInAt)}</>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {w.active && w.status === 'off_duty' && (
                    <button type="button" disabled={busyId === w.id} onClick={() => void act(w, () => adminWaiterCheckIn(pin, w.id), `${w.name} checked in`)} className="min-h-[36px] rounded-lg bg-[#2E7D4F] px-3 text-sm font-semibold text-white disabled:opacity-40">
                      Check in to shift
                    </button>
                  )}
                  {w.status === 'on_shift' && (
                    <button type="button" disabled={busyId === w.id} onClick={() => void act(w, () => adminWaiterCheckOut(pin, w.id), `${w.name} checked out`)} className="min-h-[36px] rounded-lg border border-[#EADBCB] px-3 text-sm font-semibold hover:bg-[#FBF4EC] disabled:opacity-40">
                      Check out
                    </button>
                  )}
                  <button type="button" onClick={() => setDraft({ id: w.id, name: w.name, phone: w.phone ?? '' })} className="min-h-[36px] rounded-lg border border-[#EADBCB] px-3 text-sm font-semibold hover:bg-[#FBF4EC]">
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === w.id}
                    onClick={() => void act(w, () => adminWaiterSetActive(pin, w.id, !w.active), w.active ? `${w.name} deactivated` : `${w.name} reactivated`)}
                    className="min-h-[36px] rounded-lg border border-[#EADBCB] px-3 text-sm font-semibold hover:bg-[#FBF4EC] disabled:opacity-40"
                  >
                    {w.active ? 'Deactivate' : 'Reactivate'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Shift history">
        {data.history.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-[#7A6A5E]">No shifts recorded yet.</p>
        ) : (
          <ul className="divide-y divide-[#F3EADF]">
            {data.history.map((h, i) => (
              <li key={`${h.waiterName}-${h.checkedInAt}-${i}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="font-semibold">{h.waiterName}</span>
                <span className="text-right text-xs text-[#7A6A5E]">
                  {formatDayTime(h.checkedInAt)} → {h.checkedOutAt ? formatTimeOfDay(h.checkedOutAt) : 'on shift'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {draft && <WaiterForm draft={draft} busy={saving} onCancel={() => setDraft(null)} onSave={(d) => void saveWaiter(d)} />}
    </div>
  );
}
