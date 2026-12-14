// Customer phone (FR-1..12): opened by scanning the table's QR code, no login.
// Look: the phone is the waiter's order pad. The cart is a chit; placing the order tears it off onto
// the kitchen rail, where it gets stamped as the food moves on; the bill is a printed receipt.
// See docs/DESIGN.md, "Customer screens: visual design".
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useParams } from 'react-router';
import { api, ApiError, errorMessage, newIdempotencyKey } from '../lib/api';
import { useLive } from '../lib/live';
import { MenuBrowser, QtyStepper } from '../menu/MenuBrowser';
import { orderPayload, priceCart, useCart, MAX_NOTE } from '../menu/cart';
import { ErrorText, OfflineBanner, STATUS_LABEL, pkr } from '../ui';
import {
  IconArrow,
  IconBell,
  IconCheck,
  IconChit,
  IconClose,
  IconMenu,
  IconRail,
  IconReceipt,
  IconStar,
} from '../icons';
import { accentTokens } from './color';
import type {
  Branding,
  BillView,
  CustomerOrderView,
  CustomerSessionView,
  MenuView,
} from '../../../shared/views';
import type { CallType, ItemStatus } from '../../../shared/enums';

type View = 'menu' | 'cart' | 'orders' | 'bill';
const VIEWS: View[] = ['menu', 'cart', 'orders', 'bill'];

const keyStore = (token: string) => `rm.device.${token}`;

// The menu needs no device key, so a phone that just scanned the QR code fetches it while it is
// still joining the table: one round trip less on slow restaurant Wi-Fi (NFR-6).
let earlyMenu: Promise<MenuView> | null =
  typeof location !== 'undefined' && location.pathname.startsWith('/t/')
    ? api<MenuView>('/api/public/menu')
    : null;
earlyMenu?.catch(() => undefined);
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** A slightly different angle for every stamp, so they look pressed by hand. */
const tilt = (n: number) => ({ '--tilt': `${((n * 37) % 7) - 4}deg` }) as CSSProperties;

/** Joins the table once and remembers the phone's device key in this browser. */
function useDevice(token: string) {
  const [deviceKey, setDeviceKey] = useState<string | null>(() => localStorage.getItem(keyStore(token)));
  const [error, setError] = useState<ApiError | null>(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (deviceKey) return;
    let stop = false;
    api<{ deviceKey: string }>('/api/public/join', { body: { tableToken: token } }).then(
      (r) => {
        if (stop) return;
        localStorage.setItem(keyStore(token), r.deviceKey);
        setDeviceKey(r.deviceKey);
        setError(null);
      },
      (e: ApiError) => {
        if (!stop) setError(e);
      },
    );
    return () => {
      stop = true;
    };
  }, [deviceKey, token, attempt]);

  /** Try joining again after a connection problem. */
  const join = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  /** Forget the old key (visit ended or expired) and join the table's current visit. */
  const rejoin = useCallback(() => {
    localStorage.removeItem(keyStore(token));
    setDeviceKey(null);
  }, [token]);

  return { deviceKey, error, join, rejoin };
}

export function CustomerApp() {
  const { token = '' } = useParams();
  const device = useDevice(token);
  const { deviceKey, rejoin } = device;
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [state, setState] = useState<CustomerSessionView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [view, setView] = useState<View>('menu');
  const cart = useCart(`rm.cart.${token}`);
  const [toast, setToast] = useState<{ msg: string; n: number } | null>(null);
  const say = useCallback((msg: string) => setToast((t) => ({ msg, n: (t?.n ?? 0) + 1 })), []);

  const refresh = useCallback(async () => {
    if (!deviceKey) return;
    try {
      const first = earlyMenu;
      earlyMenu = null;
      const [m, s] = await Promise.all([
        first ?? api<MenuView>('/api/public/menu'),
        api<CustomerSessionView>('/api/public/session', { deviceKey }),
      ]);
      setMenu(m);
      setState(s);
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'DEVICE_UNKNOWN' || e.code === 'VISIT_ENDED')) rejoin();
      else setLoadError(e);
    }
  }, [deviceKey, rejoin]);

  // Loads straight away, then again on every change pushed by the server.
  const connected = useLive(() => void refresh(), { deviceKey, enabled: !!deviceKey, initial: true });

  const branding: Branding | undefined = state?.branding ?? menu?.branding;
  useEffect(() => {
    if (branding) document.title = branding.restaurantName;
  }, [branding]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /** Switch tabs; the paper slides across where the browser supports View Transitions. */
  const go = useCallback(
    (next: View) => {
      if (next === view) return;
      document.documentElement.dataset.dir = VIEWS.indexOf(next) >= VIEWS.indexOf(view) ? 'fwd' : 'back';
      const apply = () => {
        flushSync(() => setView(next));
        window.scrollTo(0, 0);
      };
      if (!reducedMotion() && document.startViewTransition) {
        const vt = document.startViewTransition(apply);
        // A transition can be skipped (e.g. the screen rotates); the new view is already in place.
        vt.ready.catch(() => undefined);
        vt.finished.catch(() => undefined);
      } else apply();
    },
    [view],
  );

  const t = accentTokens(branding?.accentColor);
  const style = {
    '--accent': t.accent,
    '--on-accent': t.onAccent,
    '--accent-ink': t.accentInk,
  } as CSSProperties;

  if (device.error) {
    const invalid = device.error.status === 404;
    return (
      <Shell style={style}>
        <main className="flex min-h-dvh items-center px-5 py-10">
          <Slip className="w-full">
            <div className="relative px-6 pb-8 pt-2">
              <p className="mono text-xs uppercase tracking-wide text-[var(--muted)]">
                {invalid ? 'Table code' : 'Connection'}
              </p>
              <h1 className="display mt-3 text-[2rem] font-extrabold">
                {invalid ? 'This code is not valid' : 'Could not connect'}
              </h1>
              <p className="mt-3 text-[var(--muted)]">
                {invalid
                  ? 'This table’s QR code has been replaced or is not ours. Please ask a member of staff.'
                  : device.error.message}
              </p>
              {invalid ? (
                <span className="stamp stamp-big absolute right-5 top-0" data-s="VOID" style={tilt(3)}>
                  Void
                </span>
              ) : (
                <button className="pill btn-accent mt-6 px-6 py-3 font-bold" onClick={device.join}>
                  Try again
                </button>
              )}
            </div>
          </Slip>
        </main>
      </Shell>
    );
  }

  if (!state || !menu) {
    return (
      <Shell style={style}>
        <main className="px-5 pt-20">
          <Slip className="print-in">
            <div className="space-y-4 px-6 pb-8" role="status">
              {loadError ? (
                <>
                  <ErrorText error={loadError} />
                  <button className="pill btn-accent px-6 py-3 font-bold" onClick={() => void refresh()}>
                    Try again
                  </button>
                </>
              ) : (
                <>
                  <p className="mono text-sm text-[var(--muted)]">Loading the menu…</p>
                  {[70, 52, 64, 40].map((w) => (
                    <div key={w} className="h-3 bg-black/[0.06]" style={{ width: `${w}%` }} />
                  ))}
                </>
              )}
            </div>
          </Slip>
        </main>
      </Shell>
    );
  }

  if (state.session?.status === 'CLOSED') {
    return (
      <Shell style={style}>
        <Header branding={state.branding} table={state.table.label} />
        <ThankYou
          state={state}
          deviceKey={deviceKey!}
          onDone={() => void refresh()}
          onNewVisit={device.rejoin}
        />
      </Shell>
    );
  }

  const myPending = state.orders.filter((o) => o.status === 'PENDING').length;
  const activeItems = state.orders
    .flatMap((o) => o.items)
    .filter((i) => i.status !== 'CANCELLED' && i.status !== 'SERVED').length;

  return (
    <Shell style={style}>
      <OfflineBanner connected={connected} />
      <Header branding={state.branding} table={state.table.label}>
        <CallButtons
          state={state}
          deviceKey={deviceKey!}
          onDone={(msg) => {
            say(msg);
            void refresh();
          }}
        />
      </Header>

      <main
        className="pb-[calc(6.5rem+env(safe-area-inset-bottom))]"
        style={{ viewTransitionName: 'pad-main' }}
      >
        {view === 'menu' && (
          <div className="paper-shadow mx-3">
            <MenuBrowser
              menu={menu}
              onAdd={(sizeId, qty) => {
                cart.add(sizeId, qty);
                say('Added to your order');
              }}
            />
          </div>
        )}
        {view === 'cart' && (
          <CartView
            menu={menu}
            cart={cart}
            trusted={state.trusted}
            deviceKey={deviceKey!}
            onPlaced={(msg) => {
              say(msg);
              go('orders');
              void refresh();
            }}
            onMenuChanged={() => void refresh()}
            onVisitEnded={device.rejoin}
            onBrowse={() => go('menu')}
          />
        )}
        {view === 'orders' && (
          <OrdersView
            orders={state.orders}
            deviceKey={deviceKey!}
            onChanged={() => void refresh()}
            onBrowse={() => go('menu')}
          />
        )}
        {view === 'bill' && <Receipt bill={state.bill} />}
      </main>

      {toast && (
        <div
          key={toast.n}
          role="status"
          className="toast-in paper-shadow fixed inset-x-5 top-[calc(env(safe-area-inset-top)+0.75rem)] z-30 mx-auto max-w-sm"
        >
          <p className="paper flex items-center gap-2.5 px-4 py-3 font-semibold">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
              <IconCheck size={14} />
            </span>
            {toast.msg}
          </p>
        </div>
      )}

      <nav
        aria-label="Your table"
        className="on-table fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-[var(--table)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto grid max-w-[560px] grid-cols-4">
          <NavBtn icon={<IconMenu />} label="Menu" active={view === 'menu'} onClick={() => go('menu')} />
          <NavBtn
            icon={<IconChit />}
            label="Cart"
            count={cart.count}
            active={view === 'cart'}
            onClick={() => go('cart')}
          />
          <NavBtn
            icon={<IconRail />}
            label="My orders"
            count={activeItems || myPending}
            active={view === 'orders'}
            onClick={() => go('orders')}
          />
          <NavBtn icon={<IconReceipt />} label="Bill" active={view === 'bill'} onClick={() => go('bill')} />
        </div>
      </nav>
    </Shell>
  );
}

function Shell({ children, style }: { children: ReactNode; style: CSSProperties }) {
  return (
    <div style={style} className="pad min-h-dvh">
      <div className="mx-auto max-w-[560px]">{children}</div>
    </div>
  );
}

/** A piece of paper with a perforated top edge. */
function Slip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`paper-shadow ${className}`}>
      <div className="paper perf-top">{children}</div>
    </div>
  );
}

function Header({ branding, table, children }: { branding: Branding; table: string; children?: ReactNode }) {
  return (
    <header className="on-table px-5 pb-5 pt-[calc(env(safe-area-inset-top)+1.25rem)]">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3 pt-1">
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt=""
              className="h-11 w-11 shrink-0 rounded-full bg-white object-cover"
            />
          ) : null}
          <h1 className="display min-w-0 text-[1.5rem] font-extrabold [overflow-wrap:anywhere]">
            {branding.restaurantName}
          </h1>
        </div>
        <p className="shrink-0 text-right leading-none">
          <span className="mono block text-[0.6875rem] uppercase tracking-[0.14em] text-[var(--on-table-muted)]">
            Table
          </span>{' '}
          <span className="mono display mt-1 block max-w-[40vw] truncate text-[3.25rem] font-bold">
            {table}
          </span>
        </p>
      </div>
      {children}
    </header>
  );
}

function NavBtn({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="nav-tab relative flex flex-col items-center gap-1 pb-2 pt-3 text-[0.75rem] font-semibold"
    >
      <span className="relative">
        {icon}
        {count ? (
          <span
            key={count}
            className="count-bump mono absolute -right-3 -top-1.5 min-w-5 rounded-full bg-[var(--accent)] px-1 text-center text-[0.6875rem] font-bold leading-5 text-[var(--on-accent)]"
          >
            {count}
          </span>
        ) : null}
      </span>
      {label}
    </button>
  );
}

function CallButtons({
  state,
  deviceKey,
  onDone,
}: {
  state: CustomerSessionView;
  deviceKey: string;
  onDone: (msg: string) => void;
}) {
  const [busy, setBusy] = useState<CallType | null>(null);
  const [error, setError] = useState('');
  async function call(type: CallType) {
    setBusy(type);
    setError('');
    try {
      await api('/api/public/calls', { body: { type }, deviceKey });
      onDone(type === 'WAITER' ? 'Someone is on the way' : 'The bill has been requested');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  const waiting = (t: CallType) => state.openCalls.includes(t);
  const cls =
    'call-btn pill flex items-center justify-center gap-2 py-2.5 text-[0.875rem] font-semibold disabled:cursor-default';
  return (
    <div className="mt-5">
      <div className="grid grid-cols-2 gap-2.5">
        <button
          disabled={busy !== null || waiting('WAITER')}
          data-done={waiting('WAITER')}
          onClick={() => void call('WAITER')}
          className={cls}
        >
          {waiting('WAITER') ? <IconCheck size={17} /> : <IconBell size={18} />}
          {waiting('WAITER') ? 'Staff called' : 'Call staff'}
        </button>
        <button
          disabled={busy !== null || waiting('BILL') || !state.session}
          data-done={waiting('BILL')}
          onClick={() => void call('BILL')}
          className={`${cls} disabled:opacity-50 data-[done=true]:opacity-100`}
        >
          {waiting('BILL') ? <IconCheck size={17} /> : <IconReceipt size={18} />}
          {waiting('BILL') ? 'Bill requested' : 'Request bill'}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 bg-[var(--paper)] px-3 py-2 text-sm text-[var(--void)]">
          {error}
        </p>
      )}
    </div>
  );
}

function CartView({
  menu,
  cart,
  trusted,
  deviceKey,
  onPlaced,
  onMenuChanged,
  onVisitEnded,
  onBrowse,
}: {
  menu: MenuView;
  cart: ReturnType<typeof useCart>;
  trusted: boolean;
  deviceKey: string;
  onPlaced: (msg: string) => void;
  onMenuChanged: () => void;
  onVisitEnded: () => void;
  onBrowse: () => void;
}) {
  const priced = priceCart(menu, cart.lines);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [startedAt] = useState(() => Date.now());
  // One key per order attempt: retries after a network failure reuse it, so the order is never doubled (FR-5).
  const idemKey = useRef<string | null>(null);
  const body = useRef<HTMLDivElement>(null);

  async function place() {
    if (busy) return;
    setBusy(true);
    setError(null);
    idemKey.current ??= newIdempotencyKey();
    try {
      const r = await api<{ status: string }>('/api/public/orders', {
        body: { idempotencyKey: idemKey.current, items: orderPayload(cart.lines) },
        deviceKey,
      });
      idemKey.current = null;
      // The signature moment: the chit tears off at the perforation and goes up to the rail.
      if (body.current && !reducedMotion()) {
        await body.current
          .animate(
            [
              { transform: 'none', opacity: 1 },
              { transform: 'translateY(8px) rotate(0.8deg)', opacity: 1, offset: 0.2 },
              { transform: 'translateY(-110vh) rotate(-8deg)', opacity: 0.85 },
            ],
            { duration: 620, easing: 'cubic-bezier(.55,0,.75,.2)', fill: 'forwards' },
          )
          .finished.catch(() => undefined);
      }
      cart.clear();
      onPlaced(
        r.status === 'PENDING'
          ? 'Order sent. The counter will confirm it shortly.'
          : 'Order sent to the kitchen',
      );
    } catch (e) {
      if (e instanceof ApiError && e.status !== 0) idemKey.current = null; // definite answer: a new tap is a new order
      if (e instanceof ApiError && e.code === 'VISIT_ENDED') onVisitEnded();
      if (e instanceof ApiError && e.code === 'SOLD_OUT') onMenuChanged();
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  if (priced.lines.length === 0) {
    return (
      <div className="px-5 pt-4">
        <Slip className="slide-in">
          <div className="px-6 pb-8">
            <p className="mono text-xs uppercase tracking-wide text-[var(--muted)]">Your chit</p>
            <h2 className="display mt-3 text-[2rem] font-extrabold">Nothing written yet.</h2>
            <p className="mt-2 text-[var(--muted)]">Tap the + next to a dish and it lands here.</p>
            <div className="mt-6 space-y-4" aria-hidden>
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-px bg-[var(--line)]" />
              ))}
            </div>
            <button className="pill btn-accent mt-7 px-6 py-3 font-bold" onClick={onBrowse}>
              Browse the menu
            </button>
          </div>
        </Slip>
      </div>
    );
  }

  return (
    <div className="px-3 pt-1">
      <h2 className="sr-only">Your order</h2>
      <div className="paper-shadow">
        {/* The stub stays behind on the pad when the chit is torn off. */}
        <div className="paper perf-top flex items-baseline justify-between px-5 pb-3">
          <p className="mono text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Your chit</p>
          <p className="mono text-xs text-[var(--muted)]">{clock(startedAt)}</p>
        </div>
        <div ref={body} className="paper relative will-change-transform">
          <div className="perf-line" aria-hidden />
          <ul className="px-5">
            {priced.lines.map((l, i) => (
              <li key={`${l.sizeId}-${i}`} className="border-b border-[var(--line)] py-4">
                <div className="flex [align-items:last_baseline]">
                  <p className="text-[1.0625rem] font-semibold leading-snug">
                    <span className="mono mr-1.5 font-bold">{l.qty}×</span>
                    {l.itemName}
                    {l.showSize && <span className="font-normal text-[var(--muted)]"> · {l.sizeName}</span>}
                  </p>
                  <span className="leader" aria-hidden />
                  <span className="mono price font-semibold">{pkr(l.total)}</span>
                </div>
                <p className="mono mt-0.5 text-xs text-[var(--muted)]">{pkr(l.unitPrice)} each</p>
                {l.soldOut && (
                  <p className="mt-1.5 text-sm font-semibold text-[var(--void)]">
                    Sold out since you added it. Please remove it.
                  </p>
                )}
                <div className="mt-3 flex items-center gap-2">
                  <QtyStepper qty={l.qty} label={l.itemName} onChange={(q) => cart.setQty(i, q)} />
                  <input
                    placeholder="add a note"
                    aria-label={`Note for ${l.itemName}`}
                    value={l.note}
                    maxLength={MAX_NOTE}
                    onChange={(e) => cart.setNote(i, e.target.value)}
                    className="hand note-input min-w-0 flex-1 border-b-[1.5px] border-dashed border-[var(--line)] bg-transparent px-1 py-1 text-[1.3125rem] leading-tight text-[#1d3a8a] placeholder:text-[var(--muted)] placeholder:opacity-80 focus:border-solid focus:border-[var(--ink)] focus:outline-none"
                  />
                  <button
                    onClick={() => cart.remove(i)}
                    aria-label={`Remove ${l.itemName}`}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--muted)] transition hover:bg-black/5 hover:text-[var(--void)]"
                  >
                    <IconClose size={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="px-5 pb-6 pt-4">
            <div className="flex items-baseline justify-between">
              <span className="mono text-sm font-semibold uppercase tracking-wide">Total</span>
              <span data-testid="cart-total" className="mono display price text-[1.75rem] font-bold">
                {pkr(priced.total)}
              </span>
            </div>
            {!trusted && (
              <p className="mt-3 text-sm text-[var(--muted)]">
                Your first order from this phone is checked by the counter before it goes to the kitchen.
              </p>
            )}
            <div className="mt-3">
              <ErrorText error={error} />
            </div>
            <button
              onClick={() => void place()}
              disabled={busy || priced.lines.some((l) => l.soldOut)}
              className="pill btn-accent mt-3 flex w-full items-center justify-center gap-2 py-4 text-[1.0625rem] font-bold"
            >
              {busy ? 'Sending…' : `Place order · ${pkr(priced.total)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const ORDER_HEADLINE: Record<CustomerOrderView['status'], string> = {
  PENDING: 'Waiting for the counter to confirm',
  CONFIRMED: 'Confirmed',
  REJECTED: 'Not accepted',
  CANCELLED: 'Cancelled',
};

function Stamp({ status, n }: { status: ItemStatus; n: number }) {
  return (
    <span key={status} className="stamp" data-s={status} style={tilt(n)}>
      {status === 'PREPARING' && <i className="tick" aria-hidden />}
      {status === 'CANCELLED' ? <span>{STATUS_LABEL[status]}</span> : STATUS_LABEL[status]}
    </span>
  );
}

function OrdersView({
  orders,
  deviceKey,
  onChanged,
  onBrowse,
}: {
  orders: CustomerOrderView[];
  deviceKey: string;
  onChanged: () => void;
  onBrowse: () => void;
}) {
  const [error, setError] = useState<unknown>(null);
  if (orders.length === 0)
    return (
      <div className="px-5 pt-2">
        <div className="rail" aria-hidden />
        <div className="py-14 text-center">
          <h2 className="display text-[1.75rem] font-extrabold">The rail is empty.</h2>
          <p className="mt-2 text-[var(--on-table-muted)]">
            Orders from this table hang here while the kitchen works.
          </p>
          <button className="pill btn-accent mt-6 px-6 py-3 font-bold" onClick={onBrowse}>
            Browse the menu
          </button>
        </div>
      </div>
    );
  async function cancel(id: number) {
    if (!confirm('Cancel this order?')) return;
    setError(null);
    try {
      await api(`/api/public/orders/${id}/cancel`, { method: 'POST', deviceKey });
    } catch (e) {
      setError(e);
    }
    onChanged();
  }
  return (
    <div className="pt-1">
      <div className="flex items-baseline justify-between px-5 pb-3">
        <h2 className="display text-[1.75rem] font-extrabold">On the rail</h2>
        <p className="mono text-xs text-[var(--on-table-muted)]">
          {orders.length} {orders.length === 1 ? 'chit' : 'chits'} · live
        </p>
      </div>
      {error ? (
        <div className="px-5 pb-3">
          <ErrorText error={error} />
        </div>
      ) : null}
      <div className="rail mx-3" aria-hidden />
      <div className="flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-5 pb-8 [scrollbar-width:none]">
        {[...orders].reverse().map((o, idx) => {
          const dead = o.status === 'REJECTED' || o.status === 'CANCELLED';
          return (
            <section
              key={o.id}
              aria-label={`Order ${o.id}`}
              className="slide-in w-[84%] max-w-[420px] shrink-0 snap-center"
              style={{ '--i': idx } as CSSProperties}
            >
              <div className="clip" aria-hidden />
              <div className="paper-shadow -mt-1">
                <div className={`paper px-5 pb-5 pt-4 ${dead ? 'opacity-75' : ''}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="mono text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Chit #{o.id}
                    </p>
                    <p className="mono text-xs text-[var(--muted)]">{clock(o.createdAt)}</p>
                  </div>
                  <p
                    className={`mt-2 text-[1.0625rem] font-semibold leading-snug ${dead ? 'text-[var(--void)]' : ''}`}
                  >
                    {ORDER_HEADLINE[o.status]}
                  </p>
                  {(o.byStaff || !o.mine) && (
                    <p className="text-sm text-[var(--muted)]">
                      {o.byStaff ? 'Placed by staff' : 'From another phone at this table'}
                    </p>
                  )}
                  {o.rejectReason && (
                    <p className="hand mt-1 text-[1.25rem] leading-tight text-[var(--void)]">
                      Reason: {o.rejectReason}
                    </p>
                  )}
                  <ul className="mt-3 border-t border-dashed border-[var(--line)]">
                    {o.items.map((i) => (
                      <li
                        key={i.id}
                        className="flex items-center justify-between gap-3 border-b border-dashed border-[var(--line)] py-2.5"
                      >
                        <span className="min-w-0">
                          <span className="mono mr-1 font-bold">{i.qty}×</span>
                          {i.name}
                          {i.size && i.size !== 'Regular' && (
                            <span className="text-[var(--muted)]"> · {i.size}</span>
                          )}
                          {i.note && (
                            <span className="hand block text-[1.1875rem] leading-tight text-[#1d3a8a]">
                              {i.note}
                            </span>
                          )}
                        </span>
                        <Stamp status={i.status} n={i.id} />
                      </li>
                    ))}
                  </ul>
                  {o.status === 'PENDING' && o.mine && (
                    <button
                      onClick={() => void cancel(o.id)}
                      className="pill mt-4 border-[1.5px] border-[var(--void)] px-4 py-2 text-sm font-semibold text-[var(--void)] hover:bg-[var(--void)] hover:text-white"
                    >
                      Cancel order
                    </button>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** The bill as a printed receipt (FR-10). Same lines and totals as the counter's. */
function Receipt({ bill, paidStamp = true }: { bill: BillView | null; paidStamp?: boolean }) {
  if (!bill || bill.lines.length === 0)
    return (
      <div className="px-5 py-14 text-center">
        <h2 className="display text-[1.75rem] font-extrabold">Nothing on the bill yet.</h2>
        <p className="mt-2 text-[var(--on-table-muted)]">Dishes appear here once they are ordered.</p>
      </div>
    );
  return (
    <div className="print-in paper-shadow mx-5">
      <div className="paper zigzag-bottom px-5 pt-6">
        <div className="text-center">
          <p className="display text-[1.375rem] font-extrabold">{bill.restaurantName}</p>
          <h2 className="mono mt-1 text-xs uppercase tracking-wide text-[var(--muted)]">
            Bill · Table {bill.tableLabel} · {clock(bill.openedAt)}
          </h2>
        </div>
        <ul className="mono mt-5 space-y-2.5 border-t border-dashed border-[var(--ink)]/30 pt-4 text-[0.8125rem]">
          {bill.lines.map((l) => (
            <li key={l.id} className={l.status === 'CANCELLED' ? 'text-[var(--muted)] line-through' : ''}>
              <div className="flex justify-between gap-3">
                <span>
                  {l.qty} {l.name}
                  {l.size !== 'Regular' && ` (${l.size})`}
                </span>
                <span className="price">{pkr(l.lineTotal)}</span>
              </div>
              <span className="text-[0.6875rem] text-[var(--muted)]">@ {pkr(l.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <div className="mono mt-4 space-y-1.5 border-t border-dashed border-[var(--ink)]/30 pt-3 text-[0.8125rem]">
          <Row label="Subtotal" value={pkr(bill.subtotal)} />
          {bill.discounts.map((d) => (
            <Row
              key={d.id}
              label={`Discount${d.kind === 'PERCENT' ? ` ${d.value}%` : ''} · ${d.reason}`}
              value={`− ${pkr(d.amount)}`}
            />
          ))}
        </div>
        <div className="mt-3 flex items-baseline justify-between border-t-2 border-[var(--ink)] pt-3">
          <span className="mono text-sm font-bold uppercase tracking-wide">Total</span>
          <span data-testid="bill-total" className="mono display price text-[1.75rem] font-bold">
            {pkr(bill.total)}
          </span>
        </div>
        {bill.payment && (
          <div className="mt-5 flex items-center justify-between">
            {paidStamp ? (
              <span className="stamp stamp-big" data-s="PAID" style={tilt(5)}>
                Paid
              </span>
            ) : (
              <span />
            )}
            <span className="mono text-xs text-[var(--muted)]">Bill #{bill.payment.billNo}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-[var(--muted)]">
      <span>{label}</span>
      <span className="price">{value}</span>
    </div>
  );
}

/** After payment: private feedback and the Google review link, shown to everyone whatever the rating (FR-11). */
function ThankYou({
  state,
  deviceKey,
  onDone,
  onNewVisit,
}: {
  state: CustomerSessionView;
  deviceKey: string;
  onDone: () => void;
  onNewVisit: () => void;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api('/api/public/feedback', { body: { rating, comment }, deviceKey });
      setSent(true);
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="space-y-5 pb-10">
      <div className="px-5">
        <h2 className="display text-[2.25rem] font-extrabold">Thank you for dining with us!</h2>
        <p className="mt-2 text-[var(--on-table-muted)]">Your bill is paid. We hope to see you again soon.</p>
      </div>

      <Receipt bill={state.bill} />

      <div className="px-3">
        <Slip>
          <div className="px-5 pb-6">
            {state.feedbackGiven || sent ? (
              <p className="flex items-center gap-2 py-2 font-semibold">
                <IconCheck size={18} /> Thanks for your feedback!
              </p>
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[1.125rem] font-bold">How was your visit?</h3>
                  <p className="text-sm text-[var(--muted)]">Private, only the restaurant reads it.</p>
                </div>
                <div className="flex gap-1" role="radiogroup" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      role="radio"
                      aria-checked={rating === n}
                      aria-label={`${n} star${n > 1 ? 's' : ''}`}
                      onClick={() => setRating(n)}
                      className={`pill grid h-12 w-12 place-items-center hover:scale-110 ${
                        n <= rating ? 'text-[var(--accent)]' : 'text-[var(--ink)]/30'
                      }`}
                    >
                      <IconStar size={34} filled={n <= rating} />
                    </button>
                  ))}
                </div>
                <textarea
                  value={comment}
                  maxLength={500}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Anything we should know? (optional)"
                  aria-label="Comment"
                  className="w-full border-[1.5px] border-[var(--line)] p-3 focus:border-[var(--ink)] focus:outline-none"
                  rows={3}
                />
                <ErrorText error={error} />
                <button
                  disabled={rating === 0 || busy}
                  onClick={() => void send()}
                  className="pill btn-accent w-full py-3.5 font-bold"
                >
                  Send feedback
                </button>
              </div>
            )}
          </div>
        </Slip>
      </div>

      <div className="space-y-3 px-5">
        {state.branding.googleReviewUrl && (
          <a
            href={state.branding.googleReviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="pill group flex items-center justify-center gap-2 bg-[var(--paper)] py-3.5 font-semibold text-[var(--ink)]"
          >
            Review us on Google
            <IconArrow
              size={18}
              className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            />
          </a>
        )}
        <button onClick={onNewVisit} className="call-btn pill w-full py-3.5 font-semibold">
          Start a new order
        </button>
      </div>
    </main>
  );
}
