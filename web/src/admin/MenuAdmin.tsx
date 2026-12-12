// Admin: menu items with sizes, categories and stations (FR-50..52, FR-59).
import { useState } from 'react';
import { api } from '../lib/api';
import { useLoad } from '../lib/live';
import { Button, Card, ErrorText, Field, Modal, inputCls, pkr, useAction } from '../ui';
import type { AdminMenuView } from '../../../shared/views';

type Item = AdminMenuView['items'][number];
type SizeDraft = { id?: number; name: string; price: string };

export function MenuAdmin() {
  const menu = useLoad(() => api<AdminMenuView>('/api/admin/menu'));
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const act = useAction();
  const m = menu.data;
  if (!m) return <ErrorText error={menu.error} />;
  const reload = () => void menu.reload();
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Menu items</h2>
        <Button onClick={() => setEditing('new')}>+ Add item</Button>
      </div>
      <ErrorText error={act.error} />
      {m.categories.map((c) => {
        const items = m.items.filter((i) => i.categoryId === c.id);
        return (
          <Card key={c.id}>
            <h3 className="mb-2 font-semibold">
              {c.name} {!c.active && <span className="text-sm font-normal text-stone-500">(hidden)</span>}
            </h3>
            {items.length === 0 && <p className="text-sm text-stone-500">No items.</p>}
            <table className="w-full text-sm">
              <tbody className="divide-y divide-stone-100">
                {items.map((i) => (
                  <tr key={i.id} className={i.active ? '' : 'text-stone-400'}>
                    <td className="py-2 font-medium">
                      {i.name}
                      {!i.active && ' (hidden)'}
                    </td>
                    <td className="py-2 text-stone-600">
                      {i.sizes
                        .filter((s) => s.active)
                        .map((s) =>
                          i.sizes.filter((x) => x.active).length > 1
                            ? `${s.name} ${pkr(s.price)}`
                            : pkr(s.price),
                        )
                        .join(' · ')}
                    </td>
                    <td className="py-2 text-stone-500">
                      {m.stations.find((s) => s.id === i.stationId)?.name}
                    </td>
                    <td className="py-2">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          aria-label={`${i.name} sold out`}
                          checked={i.soldOut}
                          onChange={(e) => {
                            const soldOut = e.target.checked;
                            // Show the change at once; the reload afterwards corrects it if the save failed.
                            menu.setData({
                              ...m,
                              items: m.items.map((x) => (x.id === i.id ? { ...x, soldOut } : x)),
                            });
                            void act
                              .run(() => api(`/api/menu-items/${i.id}/sold-out`, { body: { soldOut } }))
                              .then(reload);
                          }}
                        />
                        Sold out
                      </label>
                    </td>
                    <td className="py-2 text-right">
                      <button className="text-amber-800 hover:underline" onClick={() => setEditing(i)}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        );
      })}
      {editing && (
        <ItemDialog
          menu={m}
          item={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <SimpleList
          title="Categories"
          rows={m.categories.map((c) => ({ id: c.id, name: c.name, active: c.active, extra: c.sortOrder }))}
          extraLabel="Order"
          path="/api/admin/categories"
          toBody={(r) => ({ name: r.name, active: r.active, sortOrder: r.extra })}
          onSaved={reload}
        />
        <SimpleList
          title="Stations"
          rows={m.stations.map((s) => ({ id: s.id, name: s.name, active: s.active, extra: s.delayMinutes }))}
          extraLabel="Late after (min)"
          defaultExtra={15}
          path="/api/admin/stations"
          toBody={(r) => ({ name: r.name, active: r.active, delayMinutes: r.extra })}
          onSaved={reload}
        />
      </div>
    </div>
  );
}

function ItemDialog({
  menu,
  item,
  onClose,
  onSaved,
}: {
  menu: AdminMenuView;
  item: Item | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [imageUrl, setImageUrl] = useState(item?.imageUrl ?? '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? menu.categories[0]?.id);
  const [stationId, setStationId] = useState(item?.stationId ?? menu.stations[0]?.id);
  const [active, setActive] = useState(item?.active ?? true);
  const [sortOrder, setSortOrder] = useState(item?.sortOrder ?? 0);
  const [sizes, setSizes] = useState<SizeDraft[]>(
    item
      ? item.sizes.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, price: String(s.price) }))
      : [{ name: 'Regular', price: '' }],
  );
  const act = useAction();

  async function save() {
    const body = {
      name,
      description,
      imageUrl,
      categoryId,
      stationId,
      active,
      sortOrder,
      sizes: sizes.map((s) => ({ ...(s.id ? { id: s.id } : {}), name: s.name, price: Number(s.price) })),
    };
    const ok = await act.run(() =>
      item ? api(`/api/admin/items/${item.id}`, { method: 'PUT', body }) : api('/api/admin/items', { body }),
    );
    if (ok) {
      onSaved();
      onClose();
    }
  }

  return (
    <Modal title={item ? `Edit ${item.name}` : 'New menu item'} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name">
          <input
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
          />
        </Field>
        <Field label="Description">
          <input
            className={inputCls}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select
              className={inputCls}
              value={categoryId}
              onChange={(e) => setCategoryId(Number(e.target.value))}
            >
              {menu.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Station">
            <select
              className={inputCls}
              value={stationId}
              onChange={(e) => setStationId(Number(e.target.value))}
            >
              {menu.stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          label="Photo URL (optional)"
          hint="A link to an image (https://…). Leave empty to show an icon."
        >
          <input
            className={inputCls}
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            maxLength={500}
          />
        </Field>
        <fieldset>
          <legend className="text-sm font-medium text-stone-700">Sizes and prices (Rs)</legend>
          <p className="mb-2 text-xs text-stone-500">Changing a price never changes bills already ordered.</p>
          {sizes.map((s, i) => (
            <div key={i} className="mb-2 flex gap-2">
              <input
                aria-label="Size name"
                className={`${inputCls} mt-0`}
                value={s.name}
                onChange={(e) =>
                  setSizes(sizes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                }
                required
                maxLength={40}
              />
              <input
                aria-label="Price"
                inputMode="numeric"
                className={`${inputCls} mt-0 w-32`}
                value={s.price}
                onChange={(e) =>
                  setSizes(
                    sizes.map((x, j) => (j === i ? { ...x, price: e.target.value.replace(/\D/g, '') } : x)),
                  )
                }
                required
              />
              <button
                type="button"
                aria-label="Remove size"
                disabled={sizes.length === 1}
                onClick={() => setSizes(sizes.filter((_, j) => j !== i))}
                className="px-2 text-stone-500 disabled:opacity-30"
              >
                ✕
              </button>
            </div>
          ))}
          {sizes.length < 10 && (
            <button
              type="button"
              className="text-sm text-amber-800 hover:underline"
              onClick={() => setSizes([...sizes, { name: '', price: '' }])}
            >
              + Add size
            </button>
          )}
        </fieldset>
        <div className="flex items-center gap-6">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Shown on
            menu
          </label>
          <label className="flex items-center gap-2 text-sm">
            Order
            <input
              type="number"
              min={0}
              max={999}
              className="w-20 rounded border border-stone-300 px-2 py-1"
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
            />
          </label>
        </div>
        <ErrorText error={act.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={act.busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

type Row = { id: number; name: string; active: boolean; extra: number };

/** Editable list for categories and stations: name, a number column, active. */
function SimpleList({
  title,
  rows,
  extraLabel,
  defaultExtra = 0,
  path,
  toBody,
  onSaved,
}: {
  title: string;
  rows: Row[];
  extraLabel: string;
  defaultExtra?: number;
  path: string;
  toBody: (r: Row) => unknown;
  onSaved: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<number, Row>>({});
  const [newName, setNewName] = useState('');
  const act = useAction();
  const row = (r: Row) => drafts[r.id] ?? r;
  const set = (r: Row, patch: Partial<Row>) => setDrafts({ ...drafts, [r.id]: { ...row(r), ...patch } });
  return (
    <Card>
      <h3 className="mb-2 text-lg font-semibold">{title}</h3>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-stone-500">
            <th className="font-normal">Name</th>
            <th className="font-normal">{extraLabel}</th>
            <th className="font-normal">Active</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const d = row(r);
            const dirty = drafts[r.id] !== undefined;
            return (
              <tr key={r.id}>
                <td className="py-1 pr-2">
                  <input
                    aria-label={`${title} name`}
                    className="w-full rounded border border-stone-300 px-2 py-1"
                    value={d.name}
                    onChange={(e) => set(r, { name: e.target.value })}
                  />
                </td>
                <td className="py-1 pr-2">
                  <input
                    type="number"
                    aria-label={extraLabel}
                    className="w-20 rounded border border-stone-300 px-2 py-1"
                    value={d.extra}
                    onChange={(e) => set(r, { extra: Number(e.target.value) || 0 })}
                  />
                </td>
                <td className="py-1">
                  <input
                    type="checkbox"
                    aria-label="Active"
                    checked={d.active}
                    onChange={(e) => set(r, { active: e.target.checked })}
                  />
                </td>
                <td className="py-1 text-right">
                  {dirty && (
                    <Button
                      className="!px-3 !py-1 text-sm"
                      disabled={act.busy}
                      onClick={async () => {
                        if (await act.run(() => api(`${path}/${r.id}`, { method: 'PUT', body: toBody(d) }))) {
                          const { [r.id]: _, ...rest } = drafts;
                          void _;
                          setDrafts(rest);
                          onSaved();
                        }
                      }}
                    >
                      Save
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(() =>
              api(path, { body: toBody({ id: 0, name: newName, active: true, extra: defaultExtra }) }),
            )
          ) {
            setNewName('');
            onSaved();
          }
        }}
      >
        <input
          aria-label={`New ${title.toLowerCase()} name`}
          placeholder={`New ${title.toLowerCase().replace(/s$/, '')}`}
          className="flex-1 rounded border border-stone-300 px-2 py-1"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          required
        />
        <Button className="!py-1" disabled={act.busy}>
          Add
        </Button>
      </form>
      <div className="mt-2">
        <ErrorText error={act.error} />
      </div>
    </Card>
  );
}
