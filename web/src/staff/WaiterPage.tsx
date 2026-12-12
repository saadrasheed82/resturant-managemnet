// Waiter (FR-20..23): confirm first orders, serve ready items, answer calls, order for a table.
import { useCallback, useRef, useState } from 'react';
import { api, newIdempotencyKey } from '../lib/api';
import { useLive, useLoad, useNow } from '../lib/live';
import { MenuBrowser, QtyStepper } from '../menu/MenuBrowser';
import { orderPayload, priceCart, useCart } from '../menu/cart';
import {
  Button,
  Card,
  Empty,
  ErrorText,
  OfflineBanner,
  ReasonDialog,
  Tabs,
  minutesAgo,
  pkr,
  useAction,
} from '../ui';
import { StaffLayout } from './StaffLayout';
import { IconCloche, IconHand, IconReceipt } from '../icons';
import { lineTotal } from '../../../shared/money';
import type {
  CallView,
  MenuView,
  PendingOrderView,
  ReadyItemView,
  TableSummaryView,
} from '../../../shared/views';

type Tab = 'confirm' | 'ready' | 'calls' | 'order';

export function WaiterPage() {
  const [tab, setTab] = useState<Tab>('confirm');
  const pending = useLoad(() => api<PendingOrderView[]>('/api/waiter/pending'));
  const ready = useLoad(() => api<ReadyItemView[]>('/api/waiter/ready'));
  const calls = useLoad(() => api<CallView[]>('/api/calls'));
  const [p, r, c] = [pending.reload, ready.reload, calls.reload];
  const refreshAll = useCallback(() => {
    void p();
    void r();
    void c();
  }, [p, r, c]);
  const connected = useLive(refreshAll);

  return (
    <StaffLayout title="Waiter" icon={<IconCloche size={24} />} lead={['orders, calls and', 'tables']}>
      <OfflineBanner connected={connected} />
      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'confirm', label: 'Confirm', count: pending.data?.length },
          { key: 'ready', label: 'Ready to serve', count: ready.data?.length },
          { key: 'calls', label: 'Table calls', count: calls.data?.length },
          { key: 'order', label: 'New order' },
        ]}
      />
      {tab === 'confirm' && (
        <PendingList orders={pending.data} error={pending.error} onChanged={refreshAll} />
      )}
      {tab === 'ready' && <ReadyList items={ready.data} error={ready.error} onChanged={refreshAll} />}
      {tab === 'calls' && <CallList calls={calls.data} error={calls.error} onChanged={refreshAll} />}
      {tab === 'order' && <StaffOrder onPlaced={refreshAll} />}
    </StaffLayout>
  );
}

function PendingList({
  orders,
  error,
  onChanged,
}: {
  orders: PendingOrderView[] | null;
  error: unknown;
  onChanged: () => void;
}) {
  const now = useNow();
  const act = useAction();
  const [rejecting, setRejecting] = useState<number | null>(null);
  if (!orders) return <ErrorText error={error} />;
  if (orders.length === 0) return <Empty>No orders waiting for confirmation.</Empty>;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <div className="md:col-span-2 xl:col-span-3">
        <ErrorText error={act.error} />
      </div>
      {orders.map((o) => (
        <Card key={o.id}>
          <section aria-label={`Pending order table ${o.tableLabel}`}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="board-display text-3xl">Table {o.tableLabel}</h3>
              <span className="rounded-full bg-white px-3 py-1 text-xs text-muted ring-1 ring-black/5">
                {minutesAgo(o.createdAt, now)}
              </span>
            </div>
            <ul className="mb-3 space-y-2 rounded-[20px] bg-white p-4">
              {o.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-2">
                  <span>
                    <b>{i.qty} ×</b> {i.name}
                    {i.size !== 'Regular' && <span className="text-muted"> · {i.size}</span>}
                    {i.note && (
                      <span className="mt-1 block w-fit rounded-full bg-zest px-2.5 py-0.5 text-sm">
                        “{i.note}”
                      </span>
                    )}
                  </span>
                  <span className="num whitespace-nowrap text-muted">
                    {pkr(lineTotal(i.unitPrice, i.qty))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mb-4 flex items-baseline justify-between px-1">
              <span className="text-muted">Total</span>
              <span className="num text-2xl">{pkr(o.total)}</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" disabled={act.busy} onClick={() => setRejecting(o.id)}>
                Reject
              </Button>
              <Button
                variant="success"
                disabled={act.busy}
                onClick={() =>
                  void act.run(() => api(`/api/orders/${o.id}/confirm`, { method: 'POST' })).then(onChanged)
                }
              >
                Confirm
              </Button>
            </div>
          </section>
        </Card>
      ))}
      {rejecting !== null && (
        <ReasonDialog
          title="Reject order"
          confirmLabel="Reject order"
          onClose={() => setRejecting(null)}
          onSubmit={async (reason) => {
            await api(`/api/orders/${rejecting}/reject`, { body: { reason } });
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function ReadyList({
  items,
  error,
  onChanged,
}: {
  items: ReadyItemView[] | null;
  error: unknown;
  onChanged: () => void;
}) {
  const now = useNow();
  const act = useAction();
  if (!items) return <ErrorText error={error} />;
  if (items.length === 0) return <Empty>Nothing ready to serve.</Empty>;
  const tables = [...new Set(items.map((i) => i.tableLabel))];
  return (
    <div className="space-y-3">
      <ErrorText error={act.error} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {tables.map((t) => (
          <Card key={t}>
            <section aria-label={`Ready for table ${t}`}>
              <h3 className="board-display mb-3 text-3xl">Table {t}</h3>
              <ul className="divide-y divide-stone-100 rounded-[20px] bg-white px-4">
                {items
                  .filter((i) => i.tableLabel === t)
                  .map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-2 py-3">
                      <span>
                        <b>{i.qty} ×</b> {i.name}
                        {i.size !== 'Regular' && <span className="text-muted"> · {i.size}</span>}
                        <span className="block text-xs text-muted">
                          {i.stationName} · ready {minutesAgo(i.readyAt, now)}
                        </span>
                      </span>
                      <Button
                        variant="success"
                        disabled={act.busy}
                        onClick={() =>
                          void act
                            .run(() => api(`/api/items/${i.id}/served`, { method: 'POST' }))
                            .then(onChanged)
                        }
                      >
                        Served
                      </Button>
                    </li>
                  ))}
              </ul>
            </section>
          </Card>
        ))}
      </div>
    </div>
  );
}

function CallList({
  calls,
  error,
  onChanged,
}: {
  calls: CallView[] | null;
  error: unknown;
  onChanged: () => void;
}) {
  const now = useNow();
  const act = useAction();
  if (!calls) return <ErrorText error={error} />;
  if (calls.length === 0) return <Empty>No tables are calling.</Empty>;
  return (
    <div className="space-y-2">
      <ErrorText error={act.error} />
      {calls.map((c) => (
        <Card
          key={c.id}
          className={`flex items-center justify-between gap-4 ${c.type === 'BILL' ? '!bg-zest' : ''}`}
        >
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white ring-1 ring-black/5">
              {c.type === 'BILL' ? <IconReceipt size={22} /> : <IconHand size={22} />}
            </span>
            <div>
              <p className="board-display text-2xl">Table {c.tableLabel}</p>
              <p className="text-sm text-muted">
                {c.type === 'BILL' ? 'Asked for the bill' : 'Called a waiter'} ·{' '}
                {minutesAgo(c.createdAt, now)}
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            disabled={act.busy}
            onClick={() =>
              void act.run(() => api(`/api/calls/${c.id}/done`, { method: 'POST' })).then(onChanged)
            }
          >
            Done
          </Button>
        </Card>
      ))}
    </div>
  );
}

/** Waiter orders on a customer's behalf; staff orders go straight to the stations (FR-23). */
function StaffOrder({ onPlaced }: { onPlaced: () => void }) {
  const menu = useLoad(() => api<MenuView>('/api/staff/menu'));
  const tables = useLoad(() => api<TableSummaryView[]>('/api/tables'));
  useLive(() => void menu.reload());
  const [tableId, setTableId] = useState<number | null>(null);
  const cart = useCart(null);
  const act = useAction();
  const [done, setDone] = useState('');
  const idemKey = useRef<string | null>(null);
  const priced = priceCart(menu.data, cart.lines);

  async function place() {
    idemKey.current ??= newIdempotencyKey();
    const ok = await act.run(() =>
      api('/api/staff-orders', {
        body: { tableId, idempotencyKey: idemKey.current, items: orderPayload(cart.lines) },
      }),
    );
    if (ok) {
      idemKey.current = null;
      cart.clear();
      setDone(`Order sent for table ${tables.data?.find((t) => t.tableId === tableId)?.label}.`);
      onPlaced();
    }
  }

  if (!menu.data || !tables.data) return <ErrorText error={menu.error ?? tables.error} />;
  return (
    <div
      className="grid gap-4 lg:grid-cols-[1fr_380px]"
      style={
        { '--accent': '#141414', '--on-accent': '#e4f88a', '--accent-ink': '#141414' } as React.CSSProperties
      }
    >
      <div className="min-w-0 overflow-clip rounded-[28px] ring-1 ring-black/[0.04]">
        <MenuBrowser
          menu={menu.data}
          onAdd={(sizeId, qty) => {
            cart.add(sizeId, qty);
            setDone('');
          }}
        />
      </div>
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <Card>
          <label className="block">
            <span className="board-display text-2xl">Order for</span>
            <select
              aria-label="Table"
              className="mt-3 w-full"
              value={tableId ?? ''}
              onChange={(e) => setTableId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Choose a table…</option>
              {tables.data.map((t) => (
                <option key={t.tableId} value={t.tableId}>
                  {t.label}
                  {t.sessionId ? ' (open)' : ''}
                </option>
              ))}
            </select>
          </label>
          <ul className="my-4 divide-y divide-stone-100 rounded-[20px] bg-white px-4">
            {priced.lines.map((l, i) => (
              <li key={i} className="py-2">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">
                    {l.itemName}
                    {l.showSize && <span className="text-muted"> · {l.sizeName}</span>}
                  </span>
                  <span className="num whitespace-nowrap">{pkr(l.total)}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <QtyStepper qty={l.qty} label={l.itemName} onChange={(q) => cart.setQty(i, q)} />
                  <input
                    aria-label={`Note for ${l.itemName}`}
                    placeholder="Note"
                    value={l.note}
                    onChange={(e) => cart.setNote(i, e.target.value)}
                    className="min-w-0 flex-1 text-sm"
                  />
                </div>
              </li>
            ))}
            {priced.lines.length === 0 && (
              <li className="py-6 text-center text-sm text-muted">Tap items on the menu to add them.</li>
            )}
          </ul>
          <p className="mb-4 flex items-baseline justify-between px-1">
            <span className="text-muted">Total</span>
            <span className="board-display num text-4xl">{pkr(priced.total)}</span>
          </p>
          <ErrorText error={act.error} />
          {done && <p className="mb-2 rounded-2xl bg-zest p-3 text-sm text-ink">{done}</p>}
          <Button
            className="w-full !py-3.5"
            disabled={!tableId || priced.lines.length === 0 || act.busy}
            onClick={() => void place()}
          >
            Send order to kitchen
          </Button>
        </Card>
      </aside>
    </div>
  );
}
