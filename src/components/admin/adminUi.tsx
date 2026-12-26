import type { ReactNode } from 'react';

export const CAFE_TIME_ZONE = 'Africa/Addis_Ababa';

export function formatEtb(amount: number): string {
  return `ETB ${amount.toLocaleString('en-US')}`;
}

export function formatTimeOfDay(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(undefined, { timeZone: CAFE_TIME_ZONE, hour: '2-digit', minute: '2-digit' });
}

export function formatDayTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString(undefined, { timeZone: CAFE_TIME_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Turns a database error message into something a manager can act on. */
export function describeAdminError(message: string): string {
  if (message.includes('ADMIN_PIN_WRONG')) return 'Your session has expired. Sign out and sign in again.';
  if (message.includes('BACKEND_NOT_CONFIGURED')) return 'This section needs the live backend. Connect Supabase to use it.';
  if (message.includes('WAITER_ALREADY_ON_SHIFT')) return 'This waiter is already on shift.';
  if (message.includes('WAITER_NOT_ON_SHIFT')) return 'This waiter is not on shift.';
  if (message.includes('WAITER_INACTIVE')) return 'This waiter is inactive. Reactivate them first.';
  if (message.includes('BILL_NOT_PENDING')) return 'Only pending bills can be verified.';
  if (message.includes('BILL_ALREADY_PAID')) return 'This bill is already paid.';
  if (message.includes('MENU_ITEM_NOT_FOUND')) return 'That menu item no longer exists.';
  if (message.includes('GAME_NOT_FOUND')) return 'That game no longer exists.';
  return 'Something went wrong. Check the connection and try again.';
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#EADBCB] bg-white">
      <header className="flex items-center justify-between gap-3 border-b border-[#EFE4D6] px-4 py-3">
        <h2 className="font-semibold text-[#2A1A12]">{title}</h2>
        {action}
      </header>
      <div>{children}</div>
    </section>
  );
}

export function Notice({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={`rounded-xl px-3.5 py-2.5 text-sm ${tone === 'error' ? 'bg-[#B4553A]/10 text-[#8A4A2E]' : 'bg-[#EADBCB]/50 text-[#5A4636]'}`}
    >
      {children}
    </div>
  );
}

export function StatusPill({ tone, children }: { tone: 'green' | 'amber' | 'red' | 'grey' | 'brown'; children: ReactNode }) {
  const styles = {
    green: 'bg-[#2E7D4F]/10 text-[#2E7D4F]',
    amber: 'bg-[#C98A1B]/15 text-[#8A5A0B]',
    red: 'bg-[#B4553A]/12 text-[#8A4A2E]',
    grey: 'bg-[#EADBCB]/60 text-[#6B5A4C]',
    brown: 'bg-[#3B2418]/10 text-[#3B2418]',
  } as const;
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles[tone]}`}>{children}</span>;
}

export function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-40 ${on ? 'bg-[#3B2418]' : 'bg-[#D9C7B4]'}`}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${on ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  );
}
