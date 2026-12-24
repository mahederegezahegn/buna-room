import { useEffect, useState } from 'react';

import { adminGameSetEnabled, adminGamesList, type GameRow } from '../../services/adminApi';
import { describeAdminError, Notice, Panel, StatusPill, Toggle } from './adminUi';

const GROUPS: { key: GameRow['group']; title: string; hint: string }[] = [
  { key: 'digital', title: 'Digital customer app games', hint: 'Games that appear in the Buna Room customer app.' },
  { key: 'lounge', title: 'Additional lounge games', hint: 'Table games played at the lounge. Not shown in the customer app.' },
];

export function GamesSection({ pin, onNotify }: { pin: string; onNotify: (message: string) => void }) {
  const [games, setGames] = useState<GameRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<GameRow | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const list = await adminGamesList(pin);
        if (!cancelled) setGames(list);
      } catch (e) {
        if (!cancelled) setError(describeAdminError(e instanceof Error ? e.message : ''));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pin]);

  const apply = async (game: GameRow, enabled: boolean) => {
    setBusyKey(game.gameKey);
    try {
      const updated = await adminGameSetEnabled(pin, game.gameKey, enabled);
      setGames((list) => list.map((g) => (g.gameKey === game.gameKey ? updated : g)));
      onNotify(`${game.label} ${enabled ? 'switched on' : 'switched off'}`);
    } catch (e) {
      onNotify(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setBusyKey(null);
      setPending(null);
    }
  };

  const onToggle = (game: GameRow, next: boolean) => {
    // Switching a game off asks first, so one tap cannot remove a game from customers.
    if (!next) setPending(game);
    else void apply(game, true);
  };

  const digitalActive = games.filter((g) => g.group === 'digital' && g.enabled).length;
  const digitalTotal = games.filter((g) => g.group === 'digital').length;

  return (
    <div className="space-y-6">
      {error && <Notice>{error}</Notice>}
      {loading && <p className="text-sm text-[#7A6A5E]">Loading games…</p>}

      {GROUPS.map((group) => {
        const list = games.filter((g) => g.group === group.key);
        return (
          <Panel
            key={group.key}
            title={group.title}
            action={group.key === 'digital' && digitalTotal > 0 ? <StatusPill tone="brown">{digitalActive} of {digitalTotal} active</StatusPill> : undefined}
          >
            <p className="border-b border-[#F3EADF] px-4 py-2.5 text-xs text-[#7A6A5E]">{group.hint}</p>
            <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((game) => (
                <li key={game.gameKey} className="flex flex-col justify-between gap-4 rounded-xl border border-[#EADBCB] bg-[#FBF4EC]/50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold">{game.label}</div>
                      <div className="text-xs text-[#7A6A5E]">{game.gameKey}</div>
                    </div>
                    <StatusPill tone={game.enabled ? 'green' : 'grey'}>{game.enabled ? 'Active' : 'Off'}</StatusPill>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-[#5A4636]">{game.enabled ? 'On for customers' : 'Hidden'}</span>
                    <Toggle on={game.enabled} label={`${game.label} on`} disabled={busyKey === game.gameKey} onChange={(next) => onToggle(game, next)} />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        );
      })}

      {pending && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#2A1A12]/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Confirm switch off">
          <div className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="font-display text-lg font-semibold">Switch off {pending.label}?</h2>
            <p className="text-sm text-[#5A4636]">
              {pending.group === 'digital'
                ? 'Customers will no longer see this game in the app until you switch it back on.'
                : 'This game will be marked off for staff. It does not appear in the customer app.'}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPending(null)} className="min-h-[44px] rounded-xl border border-[#EADBCB] px-4 text-sm font-semibold hover:bg-[#FBF4EC]">Keep on</button>
              <button type="button" onClick={() => void apply(pending, false)} disabled={busyKey === pending.gameKey} className="min-h-[44px] rounded-xl bg-[#B4553A] px-4 text-sm font-semibold text-white disabled:opacity-40">
                Switch off
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
