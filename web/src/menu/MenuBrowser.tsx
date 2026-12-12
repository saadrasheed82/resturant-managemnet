// Menu with category tabs, item cards and a size picker (FR-2, FR-59). Used by the customer
// phone and by the waiter's "order for a table" screen.
import { useState } from 'react';
import type { MenuItemView, MenuView } from '../../../shared/views';
import { lineTotal } from '../../../shared/money';
import { Button, Modal, categoryIcon, pkr } from '../ui';

export function MenuBrowser({
  menu,
  onAdd,
}: {
  menu: MenuView;
  onAdd: (sizeId: number, qty: number) => void;
}) {
  const [catId, setCatId] = useState<number | 'all'>('all');
  const [picking, setPicking] = useState<MenuItemView | null>(null);
  const cats = menu.categories.filter((c) => menu.items.some((i) => i.categoryId === c.id));
  const shown = catId === 'all' ? cats : cats.filter((c) => c.id === catId);

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 mb-3 flex gap-2 overflow-x-auto bg-stone-50/95 px-4 py-2 backdrop-blur">
        <Chip active={catId === 'all'} onClick={() => setCatId('all')}>
          All
        </Chip>
        {cats.map((c) => (
          <Chip key={c.id} active={catId === c.id} onClick={() => setCatId(c.id)}>
            {categoryIcon(c.name)} {c.name}
          </Chip>
        ))}
      </div>

      {shown.map((c) => (
        <section key={c.id} className="mb-6">
          <h2 className="mb-2 text-lg font-semibold text-stone-800">
            {categoryIcon(c.name)} {c.name}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {menu.items
              .filter((i) => i.categoryId === c.id)
              .map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  icon={categoryIcon(c.name)}
                  onPick={() => (item.sizes.length === 1 ? onAdd(item.sizes[0]!.id, 1) : setPicking(item))}
                />
              ))}
          </div>
        </section>
      ))}

      {picking && (
        <SizePicker
          item={picking}
          onClose={() => setPicking(null)}
          onAdd={(sizeId, qty) => {
            onAdd(sizeId, qty);
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium ring-1 ${
        active ? 'bg-[var(--accent)] text-white ring-transparent' : 'bg-white text-stone-700 ring-stone-300'
      }`}
    >
      {children}
    </button>
  );
}

function ItemCard({ item, icon, onPick }: { item: MenuItemView; icon: string; onPick: () => void }) {
  const prices = item.sizes.map((s) => s.price);
  const from = Math.min(...prices);
  return (
    <article
      className={`flex gap-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-stone-200 ${item.soldOut ? 'opacity-60' : ''}`}
      aria-label={item.name}
    >
      {item.imageUrl ? (
        <img
          src={item.imageUrl}
          alt=""
          loading="lazy"
          className="h-20 w-20 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <div
          className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-4xl"
          aria-hidden
        >
          {icon}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="font-semibold leading-tight">{item.name}</h3>
        {item.description && <p className="mt-0.5 line-clamp-2 text-sm text-stone-500">{item.description}</p>}
        <div className="mt-auto flex items-center justify-between pt-2">
          <span className="font-semibold text-stone-800">
            {item.sizes.length > 1 && <span className="text-xs font-normal text-stone-500">from </span>}
            {pkr(from)}
          </span>
          {item.soldOut ? (
            <span className="rounded-full bg-stone-200 px-3 py-1 text-xs font-semibold uppercase text-stone-600">
              Sold out
            </span>
          ) : (
            <button
              onClick={onPick}
              aria-label={`Add ${item.name}`}
              className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-white active:scale-95"
            >
              Add
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function SizePicker({
  item,
  onClose,
  onAdd,
}: {
  item: MenuItemView;
  onClose: () => void;
  onAdd: (sizeId: number, qty: number) => void;
}) {
  const [sizeId, setSizeId] = useState(item.sizes[0]!.id);
  const [qty, setQty] = useState(1);
  const size = item.sizes.find((s) => s.id === sizeId)!;
  return (
    <Modal title={item.name} onClose={onClose}>
      {item.description && <p className="mb-3 text-sm text-stone-500">{item.description}</p>}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-stone-700">Choose a size</legend>
        {item.sizes.map((s) => (
          <label
            key={s.id}
            className={`flex cursor-pointer items-center justify-between rounded-lg p-3 ring-1 ${s.id === sizeId ? 'bg-amber-50 ring-[var(--accent)]' : 'ring-stone-200'}`}
          >
            <span className="flex items-center gap-2">
              <input type="radio" name="size" checked={s.id === sizeId} onChange={() => setSizeId(s.id)} />
              {s.name}
            </span>
            <span className="font-medium">{pkr(s.price)}</span>
          </label>
        ))}
      </fieldset>
      <div className="mt-4 flex items-center justify-between">
        <QtyStepper qty={qty} onChange={(q) => setQty(Math.max(1, Math.min(20, q)))} />
        <Button className="!bg-[var(--accent)]" onClick={() => onAdd(sizeId, qty)}>
          Add {pkr(lineTotal(size.price, qty))}
        </Button>
      </div>
    </Modal>
  );
}

export function QtyStepper({
  qty,
  onChange,
  label = '',
}: {
  qty: number;
  onChange: (q: number) => void;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-1 rounded-full bg-stone-100 p-1">
      <button
        aria-label={`Decrease ${label}`.trim()}
        onClick={() => onChange(qty - 1)}
        className="h-8 w-8 rounded-full bg-white text-lg font-semibold shadow-sm"
      >
        −
      </button>
      <span className="w-7 text-center font-semibold" aria-label="Quantity">
        {qty}
      </span>
      <button
        aria-label={`Increase ${label}`.trim()}
        onClick={() => onChange(qty + 1)}
        disabled={qty >= 20}
        className="h-8 w-8 rounded-full bg-white text-lg font-semibold shadow-sm disabled:opacity-40"
      >
        +
      </button>
    </div>
  );
}
