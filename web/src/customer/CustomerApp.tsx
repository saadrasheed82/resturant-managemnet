// Customer phone (FR-1..12): opened by scanning the table's QR code, no login.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { api, ApiError, errorMessage, newIdempotencyKey } from '../lib/api';
import { useLive } from '../lib/live';
import { MenuBrowser, QtyStepper } from '../menu/MenuBrowser';
import { orderPayload, priceCart, useCart, MAX_NOTE } from '../menu/cart';
import { Button, ErrorText, OfflineBanner, StatusBadge, pkr } from '../ui';
import type {
  Branding,
  BillView,
  CustomerOrderView,
  CustomerSessionView,
  MenuView,
} from '../../../shared/views';
import type { CallType } from '../../../shared/enums';

type View = 'menu' | 'cart' | 'orders' | 'bill';

const keyStore = (token: string) => `rm.device.${token}`;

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
  const [toast, setToast] = useState('');

  const refresh = useCallback(async () => {
    if (!deviceKey) return;
    try {
      const [m, s] = await Promise.all([
        api<MenuView>('/api/public/menu'),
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
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const style = { '--accent': branding?.accentColor ?? '#b45309' } as CSSProperties;

  if (device.error) {
    const invalid = device.error.status === 404;
    return (
      <Shell style={style}>
        <div className="mt-20 text-center">
          <p className="text-5xl">{invalid ? '🚫' : '📶'}</p>
          <h1 className="mt-4 text-xl font-semibold">
            {invalid ? 'This code is not valid' : 'Could not connect'}
          </h1>
          <p className="mt-2 text-stone-600">{device.error.message}</p>
          {!invalid && (
            <Button className="mt-6" onClick={device.join}>
              Try again
            </Button>
          )}
        </div>
      </Shell>
    );
  }

  if (!state || !menu) {
    return (
      <Shell style={style}>
        <div className="mt-24 text-center text-stone-500">
          {loadError ? <ErrorText error={loadError} /> : 'Loading the menu…'}
        </div>
        {loadError ? (
          <div className="mt-4 text-center">
            <Button onClick={() => void refresh()}>Try again</Button>
          </div>
        ) : null}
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
            setToast(msg);
            void refresh();
          }}
        />
      </Header>

      <main className="px-4 pb-28 pt-2">
        {view === 'menu' && (
          <MenuBrowser
            menu={menu}
            onAdd={(sizeId, qty) => {
              cart.add(sizeId, qty);
              setToast('Added to your order');
            }}
          />
        )}
        {view === 'cart' && (
          <CartView
            menu={menu}
            cart={cart}
            trusted={state.trusted}
            deviceKey={deviceKey!}
            onPlaced={(msg) => {
              setToast(msg);
              setView('orders');
              void refresh();
            }}
            onMenuChanged={() => void refresh()}
            onVisitEnded={device.rejoin}
            onBrowse={() => setView('menu')}
          />
        )}
        {view === 'orders' && (
          <OrdersView orders={state.orders} deviceKey={deviceKey!} onChanged={() => void refresh()} />
        )}
        {view === 'bill' && <BillPanel bill={state.bill} />}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-24 z-30 mx-auto max-w-sm rounded-xl bg-stone-900 px-4 py-3 text-center text-white shadow-lg"
        >
          {toast}
        </div>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)]">
        <NavBtn icon="📖" label="Menu" active={view === 'menu'} onClick={() => setView('menu')} />
        <NavBtn
          icon="🛒"
          label="Cart"
          count={cart.count}
          active={view === 'cart'}
          onClick={() => setView('cart')}
        />
        <NavBtn
          icon="⏱️"
          label="My orders"
          count={activeItems || myPending}
          active={view === 'orders'}
          onClick={() => setView('orders')}
        />
        <NavBtn icon="🧾" label="Bill" active={view === 'bill'} onClick={() => setView('bill')} />
      </nav>
    </Shell>
  );
}

function Shell({ children, style }: { children: ReactNode; style: CSSProperties }) {
  return (
    <div style={style} className="mx-auto min-h-screen max-w-2xl bg-stone-50">
      {children}
    </div>
  );
}

function Header({ branding, table, children }: { branding: Branding; table: string; children?: ReactNode }) {
  return (
    <header className="bg-[var(--accent)] px-4 pb-4 pt-5 text-white">
      <div className="flex items-center gap-3">
        {branding.logoUrl ? (
          <img src={branding.logoUrl} alt="" className="h-11 w-11 rounded-full bg-white object-cover" />
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold">{branding.restaurantName}</h1>
          <p className="text-sm text-white/85">Table {table}</p>
        </div>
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
  icon: string;
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`relative flex flex-col items-center py-2 text-xs font-medium ${active ? 'text-[var(--accent)]' : 'text-stone-500'}`}
    >
      <span className="text-xl" aria-hidden>
        {icon}
      </span>
      {label}
      {count ? (
        <span className="absolute right-[22%] top-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">
          {count}
        </span>
      ) : null}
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
      onDone(type === 'WAITER' ? 'A waiter is on the way' : 'The bill has been requested');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  const waiting = (t: CallType) => state.openCalls.includes(t);
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-2">
        <button
          disabled={busy !== null || waiting('WAITER')}
          onClick={() => void call('WAITER')}
          className="rounded-lg bg-white/15 py-2 text-sm font-semibold ring-1 ring-white/40 disabled:opacity-70"
        >
          {waiting('WAITER') ? '✓ Waiter called' : '🙋 Call waiter'}
        </button>
        <button
          disabled={busy !== null || waiting('BILL') || !state.session}
          onClick={() => void call('BILL')}
          className="rounded-lg bg-white/15 py-2 text-sm font-semibold ring-1 ring-white/40 disabled:opacity-70"
        >
          {waiting('BILL') ? '✓ Bill requested' : '🧾 Request bill'}
        </button>
      </div>
      {error && <p className="mt-2 rounded bg-white/90 px-2 py-1 text-sm text-red-800">{error}</p>}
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
  // One key per order attempt: retries after a network failure reuse it, so the order is never doubled (FR-5).
  const idemKey = useRef<string | null>(null);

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
      cart.clear();
      onPlaced(
        r.status === 'PENDING'
          ? 'Order sent. A waiter will confirm it shortly.'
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
      <div className="mt-16 text-center">
        <p className="text-5xl">🛒</p>
        <p className="mt-3 text-stone-600">Your cart is empty.</p>
        <Button className="mt-5 !bg-[var(--accent)]" onClick={onBrowse}>
          Browse the menu
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Your order</h2>
      {priced.lines.map((l, i) => (
        <div key={`${l.sizeId}-${i}`} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-stone-200">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-semibold">
                {l.itemName}
                {l.showSize && <span className="font-normal text-stone-500"> · {l.sizeName}</span>}
              </p>
              <p className="text-sm text-stone-500">{pkr(l.unitPrice)} each</p>
              {l.soldOut && <p className="text-sm font-medium text-red-700">Sold out — please remove</p>}
            </div>
            <p className="font-semibold">{pkr(l.total)}</p>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <QtyStepper qty={l.qty} label={l.itemName} onChange={(q) => cart.setQty(i, q)} />
            <input
              placeholder="Note (e.g. less spicy)"
              aria-label={`Note for ${l.itemName}`}
              value={l.note}
              maxLength={MAX_NOTE}
              onChange={(e) => cart.setNote(i, e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
            />
            <button
              onClick={() => cart.remove(i)}
              aria-label={`Remove ${l.itemName}`}
              className="px-2 text-xl text-stone-400"
            >
              🗑
            </button>
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between rounded-xl bg-white p-4 text-lg font-semibold shadow-sm ring-1 ring-stone-200">
        <span>Total</span>
        <span data-testid="cart-total">{pkr(priced.total)}</span>
      </div>
      {!trusted && (
        <p className="text-sm text-stone-600">
          Your first order from this phone is checked by a waiter before it goes to the kitchen.
        </p>
      )}
      <ErrorText error={error} />
      <button
        onClick={() => void place()}
        disabled={busy || priced.lines.some((l) => l.soldOut)}
        className="w-full rounded-xl bg-[var(--accent)] py-4 text-lg font-bold text-white shadow disabled:opacity-60"
      >
        {busy ? 'Sending…' : `Place order · ${pkr(priced.total)}`}
      </button>
    </div>
  );
}

const ORDER_HEADLINE: Record<CustomerOrderView['status'], string> = {
  PENDING: 'Waiting for a waiter to confirm',
  CONFIRMED: 'Confirmed',
  REJECTED: 'Not accepted',
  CANCELLED: 'Cancelled',
};

function OrdersView({
  orders,
  deviceKey,
  onChanged,
}: {
  orders: CustomerOrderView[];
  deviceKey: string;
  onChanged: () => void;
}) {
  const [error, setError] = useState<unknown>(null);
  if (orders.length === 0)
    return <p className="mt-16 text-center text-stone-500">No orders yet for this table.</p>;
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
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Orders at this table</h2>
      <ErrorText error={error} />
      {[...orders].reverse().map((o) => (
        <section
          key={o.id}
          className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-stone-200"
          aria-label={`Order ${o.id}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p
              className={`text-sm font-semibold ${o.status === 'REJECTED' || o.status === 'CANCELLED' ? 'text-red-700' : 'text-stone-700'}`}
            >
              {ORDER_HEADLINE[o.status]}
              {o.byStaff && ' · placed by staff'}
              {!o.mine && !o.byStaff && ' · another phone'}
            </p>
            {o.status === 'PENDING' && o.mine && (
              <button
                onClick={() => void cancel(o.id)}
                className="rounded-lg border border-red-300 px-3 py-1 text-sm font-medium text-red-700"
              >
                Cancel order
              </button>
            )}
          </div>
          {o.rejectReason && <p className="mb-2 text-sm text-red-700">Reason: {o.rejectReason}</p>}
          <ul className="divide-y divide-stone-100">
            {o.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  {i.qty} × {i.name}
                  {i.size && i.size !== 'Regular' && <span className="text-stone-500"> · {i.size}</span>}
                  {i.note && <span className="block text-xs text-stone-500">“{i.note}”</span>}
                </span>
                <StatusBadge status={i.status} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function BillPanel({ bill }: { bill: BillView | null }) {
  if (!bill || bill.lines.length === 0)
    return <p className="mt-16 text-center text-stone-500">Nothing on the bill yet.</p>;
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <h2 className="mb-3 text-lg font-semibold">Bill · Table {bill.tableLabel}</h2>
      <ul className="space-y-1.5">
        {bill.lines.map((l) => (
          <li
            key={l.id}
            className={`flex justify-between gap-3 ${l.status === 'CANCELLED' ? 'text-stone-400 line-through' : ''}`}
          >
            <span>
              {l.qty} × {l.name}
              {l.size !== 'Regular' && ` (${l.size})`}
              <span className="ml-1 text-xs text-stone-500">@ {pkr(l.unitPrice)}</span>
            </span>
            <span>{pkr(l.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1 border-t border-stone-200 pt-3">
        <Row label="Subtotal" value={pkr(bill.subtotal)} />
        {bill.discounts.map((d) => (
          <Row
            key={d.id}
            label={`Discount${d.kind === 'PERCENT' ? ` ${d.value}%` : ''} · ${d.reason}`}
            value={`− ${pkr(d.amount)}`}
          />
        ))}
        <div className="flex justify-between pt-1 text-xl font-bold">
          <span>Total</span>
          <span data-testid="bill-total">{pkr(bill.total)}</span>
        </div>
      </div>
      {bill.payment && (
        <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-center font-medium text-emerald-800">
          Paid · Bill #{bill.payment.billNo}
        </p>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-sm text-stone-600">
      <span>{label}</span>
      <span>{value}</span>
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
    <main className="space-y-4 p-4">
      <div className="rounded-xl bg-white p-6 text-center shadow-sm ring-1 ring-stone-200">
        <p className="text-5xl">🙏</p>
        <h2 className="mt-3 text-2xl font-bold">Thank you for dining with us!</h2>
        <p className="mt-1 text-stone-600">Your bill is paid. We hope to see you again soon.</p>
      </div>

      <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
        {state.feedbackGiven || sent ? (
          <p className="text-center font-medium text-emerald-800">Thanks for your feedback!</p>
        ) : (
          <div className="space-y-3">
            <h3 className="font-semibold">How was your visit? (private, to the restaurant)</h3>
            <div className="flex justify-center gap-2" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} star${n > 1 ? 's' : ''}`}
                  onClick={() => setRating(n)}
                  className={`text-4xl ${n <= rating ? '' : 'opacity-30 grayscale'}`}
                >
                  ⭐
                </button>
              ))}
            </div>
            <textarea
              value={comment}
              maxLength={500}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Anything we should know? (optional)"
              className="w-full rounded-lg border border-stone-300 p-2"
              rows={3}
            />
            <ErrorText error={error} />
            <button
              disabled={rating === 0 || busy}
              onClick={() => void send()}
              className="w-full rounded-xl bg-[var(--accent)] py-3 font-bold text-white disabled:opacity-50"
            >
              Send feedback
            </button>
          </div>
        )}
      </div>

      {state.branding.googleReviewUrl && (
        <a
          href={state.branding.googleReviewUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-xl bg-white p-4 text-center font-semibold text-sky-800 shadow-sm ring-1 ring-stone-200"
        >
          ⭐ Review us on Google
        </a>
      )}

      <BillPanel bill={state.bill} />

      <button
        onClick={onNewVisit}
        className="w-full rounded-xl border border-stone-300 bg-white py-3 font-medium text-stone-700"
      >
        Start a new order
      </button>
    </main>
  );
}
