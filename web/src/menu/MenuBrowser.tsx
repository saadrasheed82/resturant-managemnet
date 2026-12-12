// The menu card (FR-2, FR-59): category tabs that jump to their section, dishes set like a printed
// menu with dotted leaders, and a size sheet. Used by the customer phone and by the waiter's
// "order for a table" screen.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MenuItemView, MenuView } from '../../../shared/views';
import { lineTotal } from '../../../shared/money';
import { pkr } from '../ui';
import { IconCheck, IconClose, IconMinus, IconPlus } from '../icons';

export function MenuBrowser({
  menu,
  onAdd,
}: {
  menu: MenuView;
  onAdd: (sizeId: number, qty: number) => void;
}) {
  const [picking, setPicking] = useState<MenuItemView | null>(null);
  const cats = menu.categories.filter((c) => menu.items.some((i) => i.categoryId === c.id));
  const [current, setCurrent] = useState<number | null>(cats[0]?.id ?? null);
  const sections = useRef(new Map<number, HTMLElement>());
  const tabs = useRef(new Map<number, HTMLButtonElement>());

  // The tab follows the section being read.
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(Number((top.target as HTMLElement).dataset.cat));
      },
      { rootMargin: '-90px 0px -60% 0px' },
    );
    sections.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [menu]);

  useEffect(() => {
    if (current != null) tabs.current.get(current)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [current]);

  const jump = (id: number) => {
    setCurrent(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sections.current.get(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="paper">
      <nav
        aria-label="Menu sections"
        className="sticky top-0 z-10 flex gap-5 overflow-x-auto border-b border-[var(--line)] bg-[var(--paper)] px-5 [scrollbar-width:none]"
      >
        {cats.map((c) => (
          <button
            key={c.id}
            ref={(el) => void (el ? tabs.current.set(c.id, el) : tabs.current.delete(c.id))}
            aria-current={current === c.id}
            onClick={() => jump(c.id)}
            className="cat-tab mono shrink-0 text-[0.8125rem] font-semibold uppercase tracking-wide"
          >
            {c.name}
          </button>
        ))}
      </nav>

      {cats.map((c) => {
        const items = menu.items.filter((i) => i.categoryId === c.id);
        return (
          <section
            key={c.id}
            data-cat={c.id}
            aria-labelledby={`cat-${c.id}`}
            ref={(el) => void (el ? sections.current.set(c.id, el) : sections.current.delete(c.id))}
            className="scroll-mt-12 px-5 pb-4 pt-7"
          >
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <h2 id={`cat-${c.id}`} className="display text-[1.75rem] font-extrabold">
                {c.name}
              </h2>
              <span className="mono text-xs text-[var(--muted)]">
                {items.length} {items.length === 1 ? 'dish' : 'dishes'}
              </span>
            </div>
            <ul>
              {items.map((item) => (
                <li key={item.id} className="border-b border-[var(--line)] last:border-0">
                  <ItemRow
                    item={item}
                    onPick={() => (item.sizes.length === 1 ? onAdd(item.sizes[0]!.id, 1) : setPicking(item))}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {picking && (
        <SizeSheet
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

function ItemRow({ item, onPick }: { item: MenuItemView; onPick: () => void }) {
  const from = Math.min(...item.sizes.map((s) => s.price));
  return (
    <article className="flex items-center gap-3 py-4" aria-label={item.name}>
      {item.imageUrl && (
        <img src={item.imageUrl} alt="" loading="lazy" className="h-16 w-16 shrink-0 object-cover" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex [align-items:last_baseline]">
          <h3
            className={`text-[1.0625rem] font-semibold leading-snug ${item.soldOut ? 'text-[var(--muted)]' : ''}`}
          >
            {item.name}
          </h3>
          <span className="leader" aria-hidden />
          {item.soldOut ? (
            <span className="stamp" data-s="SOLD" style={{ '--tilt': '-4deg' } as CSSProperties}>
              Sold out
            </span>
          ) : (
            <span className="mono price text-[0.9375rem] font-semibold">
              {item.sizes.length > 1 && (
                <span className="mr-1 text-[0.6875rem] font-normal text-[var(--muted)]">from</span>
              )}
              {pkr(from)}
            </span>
          )}
        </div>
        {item.description && (
          <p className="mt-1 line-clamp-2 pr-2 text-[0.875rem] leading-snug text-[var(--muted)]">
            {item.description}
          </p>
        )}
        {item.sizes.length > 1 && !item.soldOut && (
          <p className="mono mt-1.5 text-[0.6875rem] uppercase tracking-wide text-[var(--muted)]">
            {item.sizes.map((s) => s.name).join(' / ')}
          </p>
        )}
      </div>
      {!item.soldOut && (
        <button onClick={onPick} aria-label={`Add ${item.name}`} className="add-btn shrink-0">
          <IconPlus size={18} />
        </button>
      )}
    </article>
  );
}

/** Bottom sheet of paper: pick a size and how many. Closes on Escape or the backdrop.
 *  Rendered at the end of <body> so it sits above the header, bottom bar and toasts; the accent
 *  colours are copied from where the menu sits, because the customer and waiter screens set their own. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const [vars, setVars] = useState<CSSProperties | null>(null);
  /** Reads the accent colours where the menu sits (the sheet itself renders at the end of <body>). */
  const readVars = (el: HTMLSpanElement | null) => {
    if (!el || vars) return;
    const cs = getComputedStyle(el);
    const out: Record<string, string> = {};
    for (const k of ['--accent', '--on-accent', '--accent-ink']) {
      const v = cs.getPropertyValue(k).trim();
      if (v) out[k] = v;
    }
    setVars(out as CSSProperties);
  };

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, []);
  useEffect(() => {
    if (vars) panel.current?.querySelector<HTMLElement>('input:checked, button')?.focus();
  }, [vars]);

  return (
    <>
      <span ref={readVars} hidden />
      {vars &&
        createPortal(
          <div
            style={vars}
            className="pad-sheet fade-in fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
            onMouseDown={(e) => e.target === e.currentTarget && close.current()}
          >
            <div className="sheet-in paper-shadow w-full max-w-[560px]">
              <div
                ref={panel}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className="paper perf-top max-h-[88dvh] overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-[var(--ink)]"
              >
                <div className="mb-4 flex items-start justify-between gap-3">
                  <h2 className="display text-[1.625rem] font-extrabold">{title}</h2>
                  <button
                    aria-label="Close"
                    onClick={onClose}
                    className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--muted)] hover:bg-black/5 hover:text-[var(--ink)]"
                  >
                    <IconClose size={20} />
                  </button>
                </div>
                {children}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function SizeSheet({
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
    <Sheet title={item.name} onClose={onClose}>
      {item.description && <p className="-mt-2 mb-4 text-[var(--muted)]">{item.description}</p>}
      <fieldset>
        <legend className="mono mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
          Choose a size
        </legend>
        {item.sizes.map((s) => {
          const on = s.id === sizeId;
          return (
            <label
              key={s.id}
              className="flex cursor-pointer items-center gap-3 border-b border-[var(--line)] py-3.5 last:border-0"
            >
              <input
                type="radio"
                name="size"
                className="peer sr-only"
                checked={on}
                onChange={() => setSizeId(s.id)}
              />
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-[1.5px] transition peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--accent-ink,var(--accent))] ${
                  on
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent,#fff)]'
                    : 'border-[var(--ink)]/40'
                }`}
                aria-hidden
              >
                {on && <IconCheck size={14} />}
              </span>
              <span className={`text-[1.0625rem] ${on ? 'font-semibold' : ''}`}>{s.name}</span>
              <span className="leader" aria-hidden />
              <span className="mono price font-semibold">{pkr(s.price)}</span>
            </label>
          );
        })}
      </fieldset>
      <div className="mt-5 flex items-center justify-between gap-3">
        <QtyStepper qty={qty} onChange={(q) => setQty(Math.max(1, Math.min(20, q)))} />
        <button
          className="pill btn-accent mono flex-1 py-3.5 text-[0.9375rem] font-bold"
          onClick={() => onAdd(sizeId, qty)}
        >
          Add {pkr(lineTotal(size.price, qty))}
        </button>
      </div>
    </Sheet>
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
  const btn =
    'pill grid h-9 w-9 place-items-center text-[var(--ink)] hover:bg-black/5 active:bg-black/10 disabled:opacity-35';
  return (
    <div className="flex shrink-0 items-center rounded-full border-[1.5px] border-[var(--line)] bg-[var(--paper)]">
      <button aria-label={`Decrease ${label}`.trim()} onClick={() => onChange(qty - 1)} className={btn}>
        <IconMinus size={16} />
      </button>
      <span className="mono w-7 text-center font-bold" aria-label="Quantity">
        {qty}
      </span>
      <button
        aria-label={`Increase ${label}`.trim()}
        onClick={() => onChange(qty + 1)}
        disabled={qty >= 20}
        className={btn}
      >
        <IconPlus size={16} />
      </button>
    </div>
  );
}
