import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';

import { MENU_CATEGORIES, type MenuCategory } from '../../data/menu';
import {
  adminMenuList,
  adminMenuSave,
  adminMenuSetAvailable,
  type MenuItemInput,
  type MenuItemRow,
} from '../../services/adminApi';
import { describeAdminError, formatEtb, Notice, Panel, StatusPill, Toggle } from './adminUi';

type CategoryFilter = 'all' | MenuCategory;

const EMPTY_FORM: MenuItemInput = {
  id: null,
  name: '',
  amharicName: '',
  description: '',
  category: 'Hot Drinks',
  priceEtb: 0,
  available: true,
};

function ItemForm({
  initial,
  busy,
  onCancel,
  onSave,
}: {
  initial: MenuItemInput;
  busy: boolean;
  onCancel: () => void;
  onSave: (item: MenuItemInput) => void;
}) {
  const [form, setForm] = useState<MenuItemInput>(initial);
  const valid = form.name.trim().length > 0 && form.priceEtb > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !busy) onSave({ ...form, name: form.name.trim(), priceEtb: Math.round(form.priceEtb) });
  };

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#2A1A12]/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={form.id ? 'Edit menu item' : 'Add menu item'}>
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="font-display text-lg font-semibold">{form.id ? 'Edit menu item' : 'Add menu item'}</h2>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#7A6A5E]">Name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-xl border border-[#EADBCB] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30" />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#7A6A5E]">Amharic name (optional)</span>
          <input value={form.amharicName} onChange={(e) => setForm({ ...form, amharicName: e.target.value })} className="w-full rounded-xl border border-[#EADBCB] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30" />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#7A6A5E]">Description</span>
          <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-xl border border-[#EADBCB] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#7A6A5E]">Category</span>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as MenuCategory })} className="w-full rounded-xl border border-[#EADBCB] bg-white px-3 py-2.5 text-sm">
              {MENU_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#7A6A5E]">Price (ETB)</span>
            <input type="number" min={1} inputMode="numeric" value={form.priceEtb || ''} onChange={(e) => setForm({ ...form, priceEtb: Number(e.target.value) })} className="w-full rounded-xl border border-[#EADBCB] px-3 py-2.5 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-[#3B2418]/30" />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.available} onChange={(e) => setForm({ ...form, available: e.target.checked })} />
          Available to order
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="min-h-[44px] rounded-xl border border-[#EADBCB] px-4 text-sm font-semibold hover:bg-[#FBF4EC]">Cancel</button>
          <button type="submit" disabled={!valid || busy} className="min-h-[44px] rounded-xl bg-[#3B2418] px-4 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? 'Saving…' : 'Save item'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function MenuSection({ pin, onNotify }: { pin: string; onNotify: (message: string) => void }) {
  const [items, setItems] = useState<MenuItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [editing, setEditing] = useState<MenuItemInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await adminMenuList(pin));
    } catch (e) {
      setError(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
    // reload when the PIN changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  const visible = filter === 'all' ? items : items.filter((i) => i.category === filter);

  const toggleAvailable = async (item: MenuItemRow, next: boolean) => {
    setTogglingId(item.id);
    try {
      const updated = await adminMenuSetAvailable(pin, item.id, next);
      setItems((list) => list.map((i) => (i.id === item.id ? updated : i)));
      onNotify(`${item.name} ${next ? 'available' : 'marked sold out'}`);
    } catch (e) {
      onNotify(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setTogglingId(null);
    }
  };

  const save = async (input: MenuItemInput) => {
    setBusy(true);
    try {
      const saved = await adminMenuSave(pin, input);
      setItems((list) => {
        const exists = list.some((i) => i.id === saved.id);
        return exists ? list.map((i) => (i.id === saved.id ? saved : i)) : [...list, saved];
      });
      setEditing(null);
      onNotify(`Saved ${saved.name}`);
    } catch (e) {
      onNotify(describeAdminError(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Menu categories">
          {(['all', ...MENU_CATEGORIES] as CategoryFilter[]).map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={filter === c}
              onClick={() => setFilter(c)}
              className={`min-h-[40px] rounded-full border px-3.5 text-sm font-semibold transition ${filter === c ? 'border-[#3B2418] bg-[#3B2418] text-white' : 'border-[#EADBCB] bg-white text-[#2A1A12]'}`}
            >
              {c === 'all' ? 'All' : c}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setEditing({ ...EMPTY_FORM })} className="min-h-[44px] rounded-xl bg-[#3B2418] px-4 text-sm font-semibold text-white flex items-center justify-center gap-1.5">
          <Plus className="h-4 w-4" /> Add menu item
        </button>
      </div>

      {error && <Notice>{error}</Notice>}

      <Panel title={`${visible.length} item${visible.length === 1 ? '' : 's'}`}>
        {loading ? (
          <p className="px-4 py-8 text-center text-sm text-[#7A6A5E]">Loading menu…</p>
        ) : visible.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[#7A6A5E]">No items in this category.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-[#FBF4EC] text-left text-xs font-semibold uppercase tracking-wide text-[#7A6A5E]">
                  <tr>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Price</th>
                    <th className="px-4 py-3">Availability</th>
                    <th className="px-4 py-3 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EADF]">
                  {visible.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{item.name}</div>
                        {item.amharicName && <div className="text-xs text-[#7A6A5E]">{item.amharicName}</div>}
                        <div className="max-w-md truncate text-xs text-[#7A6A5E]">{item.description}</div>
                      </td>
                      <td className="px-4 py-3 text-[#7A6A5E]">{item.category}</td>
                      <td className="px-4 py-3 font-mono-num">{formatEtb(item.priceEtb)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Toggle on={item.available} label={`${item.name} available`} disabled={togglingId === item.id} onChange={(next) => void toggleAvailable(item, next)} />
                          <StatusPill tone={item.available ? 'green' : 'red'}>{item.available ? 'Available' : 'Sold out'}</StatusPill>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={() => setEditing({ id: item.id, name: item.name, amharicName: item.amharicName ?? '', description: item.description, category: item.category, priceEtb: item.priceEtb, available: item.available })} className="min-h-[36px] rounded-lg border border-[#EADBCB] px-3 text-sm font-semibold hover:bg-[#FBF4EC]">
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-[#F3EADF] md:hidden">
              {visible.map((item) => (
                <li key={item.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold">{item.name}</div>
                      <div className="text-xs text-[#7A6A5E]">{item.category} · <span className="font-mono-num">{formatEtb(item.priceEtb)}</span></div>
                    </div>
                    <StatusPill tone={item.available ? 'green' : 'red'}>{item.available ? 'Available' : 'Sold out'}</StatusPill>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Toggle on={item.available} label={`${item.name} available`} disabled={togglingId === item.id} onChange={(next) => void toggleAvailable(item, next)} />
                    <button type="button" onClick={() => setEditing({ id: item.id, name: item.name, amharicName: item.amharicName ?? '', description: item.description, category: item.category, priceEtb: item.priceEtb, available: item.available })} className="min-h-[36px] rounded-lg border border-[#EADBCB] px-3 text-sm font-semibold">
                      Edit
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      {editing && <ItemForm initial={editing} busy={busy} onCancel={() => setEditing(null)} onSave={(item) => void save(item)} />}
    </div>
  );
}
