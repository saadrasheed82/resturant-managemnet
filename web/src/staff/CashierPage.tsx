// Cashier (FR-40..45, FR-51): open tables, bills, cancellations/discounts, payment, cash closing.
import { useCallback, useState } from 'react';
import { api } from '../lib/api';
import { useLive, useLoad, useNow } from '../lib/live';
import {
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Modal,
  OfflineBanner,
  PillMeter,
  StatCard,
  ReasonDialog,
  StatusBadge,
  Tabs,
  inputCls,
  minutesAgo,
  pkr,
  useAction,
} from '../ui';
import { StaffLayout } from './StaffLayout';
import { IconCheck, IconPrinter, IconReceipt, IconTable, IconWallet, IconWarning } from '../icons';
import { sum } from '../../../shared/money';
import { karachiDateTime } from '../../../shared/time';
import type {
  BillLineView,
  BillView,
  CashSummaryView,
  MenuView,
  TableSummaryView,
} from '../../../shared/views';
import type { DiscountKind, PaymentMethod } from '../../../shared/enums';

type Tab = 'tables' | 'cash' | 'soldout';

export function CashierPage() {
  const [tab, setTab] = useState<Tab>('tables');
  const tables = useLoad(() => api<TableSummaryView[]>('/api/tables'));
  const [sessionId, setSessionId] = useState<number | null>(null);
  const bill = useLoad(
    () => (sessionId ? api<BillView>(`/api/sessions/${sessionId}/bill`) : Promise.resolve(null)),
    [sessionId],
  );
  const [rt, rb] = [tables.reload, bill.reload];
  const refresh = useCallback(() => {
    void rt();
    void rb();
  }, [rt, rb]);
  const connected = useLive(refresh);
  const openTables = tables.data?.filter((t) => t.sessionId) ?? [];

  return (
    <StaffLayout title="Cashier" icon={<IconWallet size={24} />} lead={['open tables and', 'bills']}>
      <OfflineBanner connected={connected} />
      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'tables', label: 'Tables', count: openTables.filter((t) => t.billRequested).length },
          { key: 'cash', label: 'Cash closing' },
          { key: 'soldout', label: 'Sold out' },
        ]}
      />
      {tab === 'tables' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_460px]">
          <div className="space-y-4 print:hidden">
            <ErrorText error={tables.error} />
            {tables.data && <FloorStats tables={tables.data} />}
            <TableGrid tables={tables.data ?? []} selected={sessionId} onSelect={setSessionId} />
          </div>
          <div>
            {sessionId && bill.data ? (
              <BillDetail bill={bill.data} onChanged={refresh} onClose={() => setSessionId(null)} />
            ) : (
              <div className="grid min-h-64 place-items-center rounded-[28px] border-[1.5px] border-dashed border-black/15 p-8 text-center text-muted print:hidden">
                <div>
                  <IconReceipt size={28} className="mx-auto mb-3" />
                  Choose an open table to see its bill.
                </div>
              </div>
            )}
            {sessionId && <ErrorText error={bill.error} />}
          </div>
        </div>
      )}
      {tab === 'cash' && <CashClosing />}
      {tab === 'soldout' && <SoldOut />}
    </StaffLayout>
  );
}

/** Headline cards over the floor: open tables, food served, money still to collect. */
function FloorStats({ tables }: { tables: TableSummaryView[] }) {
  const open = tables.filter((t) => t.sessionId);
  const items = sum(open.map((t) => t.itemCount));
  const unserved = sum(open.map((t) => t.unservedCount));
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard
        icon={<IconTable size={20} />}
        label="Open tables"
        value={String(open.length)}
        sub={`/ ${tables.length}`}
      >
        <PillMeter value={open.length} max={tables.length} />
      </StatCard>
      <StatCard
        tone="zest"
        icon={<IconCheck size={20} />}
        label="Served"
        value={String(items - unserved)}
        sub={`/ ${items} items`}
      >
        <PillMeter value={items - unserved} max={items} />
      </StatCard>
      <StatCard
        tone="ink"
        icon={<IconWallet size={20} />}
        label="To collect"
        value={pkr(sum(open.map((t) => t.total))).replace('Rs ', '')}
        sub="Rs"
      >
        <p className="mt-auto text-sm text-white/60">
          {open.filter((t) => t.billRequested).length} asked for the bill
        </p>
      </StatCard>
    </div>
  );
}

function TableGrid({
  tables,
  selected,
  onSelect,
}: {
  tables: TableSummaryView[];
  selected: number | null;
  onSelect: (id: number) => void;
}) {
  const now = useNow();
  if (tables.length === 0) return <Empty>No tables.</Empty>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {tables.map((t) =>
        t.sessionId ? (
          <button
            key={t.tableId}
            onClick={() => onSelect(t.sessionId!)}
            aria-label={`Table ${t.label} bill`}
            aria-pressed={selected === t.sessionId}
            className={`flex flex-col gap-3 rounded-[24px] p-4 text-left ring-2 transition hover:-translate-y-0.5 ${
              t.billRequested ? 'bg-zest' : 'bg-card'
            } ${selected === t.sessionId ? 'ring-ink' : 'ring-transparent'}`}
          >
            <div className="flex items-center justify-between">
              <span className="board-display text-3xl">{t.label}</span>
              <span className="text-xs text-muted">{t.openedAt ? minutesAgo(t.openedAt, now) : ''}</span>
            </div>
            <div>
              <p className="num text-xl font-medium">{pkr(t.total)}</p>
              <p className="text-xs text-muted">
                {t.itemCount} items{t.unservedCount ? ` · ${t.unservedCount} unserved` : ''}
              </p>
            </div>
            <PillMeter small value={t.itemCount - t.unservedCount} max={t.itemCount} segments={6} />
            <div className="flex flex-wrap gap-1">
              {t.billRequested && (
                <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs font-medium text-zest">
                  Bill requested
                </span>
              )}
              {t.waiterCalled && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-ink ring-1 ring-black/10">
                  Calling waiter
                </span>
              )}
              {t.pendingOrders > 0 && (
                <span className="rounded-full border border-dashed border-black/35 bg-white px-2.5 py-0.5 text-xs font-medium text-ink">
                  {t.pendingOrders} to confirm
                </span>
              )}
            </div>
          </button>
        ) : (
          <div
            key={t.tableId}
            className="flex flex-col justify-between rounded-[24px] border-[1.5px] border-dashed border-black/15 p-4 text-muted"
          >
            <span className="board-display text-3xl">{t.label}</span>
            <p className="mt-6 text-sm">Free</p>
          </div>
        ),
      )}
    </div>
  );
}

function BillDetail({
  bill,
  onChanged,
  onClose,
}: {
  bill: BillView;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [cancelling, setCancelling] = useState<BillLineView | null>(null);
  const [discounting, setDiscounting] = useState<{ line: BillLineView | null } | null>(null);
  const [paying, setPaying] = useState<PaymentMethod | null>(null);
  const [paid, setPaid] = useState<{ billNo: number; total: number } | null>(null);
  const open = bill.status === 'OPEN';

  return (
    <>
      <Card className="print:hidden">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="board-display text-4xl">Table {bill.tableLabel}</h2>
          <button
            onClick={onClose}
            className="rounded-full bg-white px-4 py-2 text-sm ring-1 ring-black/10 hover:ring-black/30"
          >
            Close
          </button>
        </div>
        {paid && (
          <p role="status" className="mb-3 rounded-2xl bg-zest p-3 font-medium text-ink">
            Paid · Bill #{paid.billNo} · {pkr(paid.total)}. The table is free again.
          </p>
        )}
        {bill.pendingOrders > 0 && (
          <p className="mb-3 rounded-2xl border border-dashed border-black/30 bg-white p-3 text-sm">
            {bill.pendingOrders} order(s) waiting for confirmation — confirm or reject them on the Waiter
            screen before taking payment.
          </p>
        )}
        <ul className="divide-y divide-stone-100 rounded-[20px] bg-white px-4">
          {bill.lines.map((l) => (
            <li key={l.id} className="py-3">
              <div
                className={`flex justify-between gap-2 ${l.status === 'CANCELLED' ? 'text-muted line-through' : ''}`}
              >
                <span>
                  {l.qty} × {l.name}
                  {l.size !== 'Regular' && ` (${l.size})`}{' '}
                  <span className="text-xs text-muted">@ {pkr(l.unitPrice)}</span>
                </span>
                <span className="num whitespace-nowrap">{pkr(l.lineTotal)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={l.status} />
                {l.discount > 0 && <span className="text-muted">− {pkr(l.discount)} discount</span>}
                {l.cancelReason && <span className="text-muted">({l.cancelReason})</span>}
                {open && ['NEW', 'PREPARING', 'READY'].includes(l.status) && (
                  <button
                    onClick={() => setCancelling(l)}
                    className="ml-auto text-[#b42318] underline-offset-4 hover:underline"
                  >
                    Cancel
                  </button>
                )}
                {open && l.status !== 'CANCELLED' && l.status !== 'AWAITING' && l.net > 0 && (
                  <button
                    onClick={() => setDiscounting({ line: l })}
                    className={`${['NEW', 'PREPARING', 'READY'].includes(l.status) ? '' : 'ml-auto'} font-medium underline-offset-4 hover:underline`}
                  >
                    Discount
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-1 px-1">
          <div className="flex justify-between text-muted">
            <span>Subtotal</span>
            <span>{pkr(bill.subtotal)}</span>
          </div>
          {bill.discounts.map((d) => (
            <div key={d.id} className="flex justify-between gap-3 text-sm text-muted">
              <span>
                {d.orderItemId ? 'Item' : 'Bill'} discount {d.kind === 'PERCENT' ? `${d.value}%` : ''} ·{' '}
                {d.reason} · {d.staffName}
              </span>
              <span>− {pkr(d.amount)}</span>
            </div>
          ))}
          <div className="flex items-baseline justify-between pt-2">
            <span className="text-lg">Total</span>
            <span data-testid="cashier-total" className="board-display num text-4xl">
              {pkr(bill.total)}
            </span>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {open && (
            <>
              <Button
                variant="secondary"
                onClick={() => setDiscounting({ line: null })}
                disabled={bill.total === 0}
              >
                Bill discount
              </Button>
              <Button variant="success" onClick={() => setPaying('CASH')}>
                Paid · Cash
              </Button>
              <Button variant="success" onClick={() => setPaying('CARD')}>
                Paid · Card
              </Button>
            </>
          )}
          <Button variant="ghost" onClick={() => window.print()}>
            <IconPrinter size={18} /> Print bill
          </Button>
        </div>
      </Card>

      <Receipt bill={bill} />

      {cancelling && (
        <ReasonDialog
          title={`Cancel ${cancelling.qty} × ${cancelling.name}`}
          confirmLabel="Cancel item"
          onClose={() => setCancelling(null)}
          onSubmit={async (reason) => {
            await api(`/api/items/${cancelling.id}/cancel`, { body: { reason } });
            onChanged();
          }}
        />
      )}
      {discounting && (
        <DiscountDialog
          sessionId={bill.sessionId}
          line={discounting.line}
          onClose={() => setDiscounting(null)}
          onDone={onChanged}
        />
      )}
      {paying && (
        <PayDialog
          bill={bill}
          method={paying}
          onClose={() => setPaying(null)}
          onPaid={(r) => {
            setPaid(r);
            setPaying(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

function DiscountDialog({
  sessionId,
  line,
  onClose,
  onDone,
}: {
  sessionId: number;
  line: BillLineView | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<DiscountKind>('PERCENT');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const act = useAction();
  const n = Number(value);
  const valid = Number.isInteger(n) && n > 0 && (kind === 'AMOUNT' || n <= 100) && reason.trim().length >= 2;
  return (
    <Modal title={line ? `Discount on ${line.name}` : 'Discount on the whole bill'} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act.run(() =>
            api(`/api/sessions/${sessionId}/discounts`, {
              body: { orderItemId: line?.id ?? null, kind, value: n, reason: reason.trim() },
            }),
          );
          if (ok) {
            onDone();
            onClose();
          }
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          {(['PERCENT', 'AMOUNT'] as const).map((k) => (
            <label
              key={k}
              className={`cursor-pointer rounded-full p-2.5 text-center ring-1 transition ${kind === k ? 'bg-ink text-white ring-ink' : 'bg-white ring-black/10'}`}
            >
              <input type="radio" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
              {k === 'PERCENT' ? 'Percent (%)' : 'Amount (Rs)'}
            </label>
          ))}
        </div>
        <Field label={kind === 'PERCENT' ? 'Percent off' : 'Rupees off'}>
          <input
            className={inputCls}
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
            required
          />
        </Field>
        <Field label="Reason">
          <input
            className={inputCls}
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </Field>
        <ErrorText error={act.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button disabled={!valid || act.busy}>Apply discount</Button>
        </div>
      </form>
    </Modal>
  );
}

function PayDialog({
  bill,
  method,
  onClose,
  onPaid,
}: {
  bill: BillView;
  method: PaymentMethod;
  onClose: () => void;
  onPaid: (r: { billNo: number; total: number }) => void;
}) {
  const act = useAction();
  const [needConfirm, setNeedConfirm] = useState(false);
  async function pay(confirmUnserved: boolean) {
    let result: { billNo: number; total: number } | null = null;
    const ok = await act.run(async () => {
      result = await api(`/api/sessions/${bill.sessionId}/pay`, { body: { method, confirmUnserved } });
    });
    if (ok && result) onPaid(result);
  }
  return (
    <Modal title={`Take payment · ${method === 'CASH' ? 'Cash' : 'Card'}`} onClose={onClose}>
      <p className="board-display num text-center text-6xl">{pkr(bill.total)}</p>
      <p className="mt-2 text-center text-muted">Table {bill.tableLabel}</p>
      {bill.unservedCount > 0 && (
        <p className="mt-4 rounded-2xl bg-zest p-4 text-sm text-ink">
          <IconWarning size={18} className="mr-1 inline align-[-3px]" />
          {bill.unservedCount} item(s) are not served yet. Cancel them first, or tick the box to charge for
          them anyway.
          <label className="mt-2 flex items-center gap-2 font-medium">
            <input type="checkbox" checked={needConfirm} onChange={(e) => setNeedConfirm(e.target.checked)} />{' '}
            Charge for unserved items
          </label>
        </p>
      )}
      <div className="mt-3">
        <ErrorText error={act.error} />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Back
        </Button>
        <Button
          variant="success"
          disabled={act.busy || (bill.unservedCount > 0 && !needConfirm)}
          onClick={() => void pay(needConfirm)}
        >
          Mark paid
        </Button>
      </div>
    </Modal>
  );
}

/** Printed receipt (FR-43): only visible when printing. */
function Receipt({ bill }: { bill: BillView }) {
  const now = useNow(60_000);
  const live = bill.lines.filter((l) => l.status !== 'CANCELLED');
  return (
    <div className="hidden font-mono text-sm text-black print:block">
      <div className="mx-auto max-w-[80mm]">
        <h1 className="text-center text-lg font-bold">{bill.restaurantName}</h1>
        <p className="text-center">
          Table {bill.tableLabel}
          {bill.payment ? ` · Bill #${bill.payment.billNo}` : ''}
        </p>
        <p className="text-center">{karachiDateTime(bill.payment?.paidAt ?? now)}</p>
        <hr className="my-2 border-dashed border-black" />
        {live.map((l) => (
          <div key={l.id} className="flex justify-between gap-2">
            <span>
              {l.qty} {l.name}
              {l.size !== 'Regular' && ` (${l.size})`}
            </span>
            <span>{pkr(l.lineTotal)}</span>
          </div>
        ))}
        <hr className="my-2 border-dashed border-black" />
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{pkr(bill.subtotal)}</span>
        </div>
        {bill.discountTotal > 0 && (
          <div className="flex justify-between">
            <span>Discount</span>
            <span>− {pkr(bill.discountTotal)}</span>
          </div>
        )}
        <div className="flex justify-between text-base font-bold">
          <span>TOTAL</span>
          <span>{pkr(bill.total)}</span>
        </div>
        {bill.payment && <p className="mt-1">Paid by {bill.payment.method === 'CASH' ? 'cash' : 'card'}</p>}
        <p className="mt-3 text-center">Thank you!</p>
      </div>
    </div>
  );
}

function CashClosing() {
  const summary = useLoad(() => api<CashSummaryView>('/api/cash-closing'));
  useLive(() => void summary.reload());
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();
  const s = summary.data;
  if (!s) return <ErrorText error={summary.error} />;
  return (
    <div className="grid max-w-4xl gap-4 md:grid-cols-2">
      <StatCard
        tone="zest"
        icon={<IconWallet size={20} />}
        label={`Expected cash · ${s.businessDate}`}
        value={pkr(s.expectedCash).replace('Rs ', '')}
        sub="Rs in drawer"
      >
        <dl className="space-y-2 rounded-[20px] bg-white/60 p-4">
          <Stat label="Bills paid" value={String(s.billCount)} />
          <Stat label="Card" value={pkr(s.cardTotal)} />
        </dl>
      </StatCard>
      <Card>
        {s.closing ? (
          <div>
            <h2 className="board-display mb-3 text-3xl">Closed ✓</h2>
            <dl className="space-y-2">
              <Stat label="Counted" value={pkr(s.closing.countedCash)} />
              <Stat label="Expected" value={pkr(s.closing.expectedCash)} />
              <Stat
                label="Difference"
                value={`${s.closing.difference > 0 ? '+' : ''}${pkr(s.closing.difference)}`}
                big
              />
            </dl>
            <p className="mt-2 text-sm text-muted">
              By {s.closing.staffName} at {karachiDateTime(s.closing.at)}
              {s.closing.note && ` · “${s.closing.note}”`}
            </p>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!confirm('Close cash for this business day? This cannot be changed later.')) return;
              if (
                await act.run(() =>
                  api('/api/cash-closing', { body: { countedCash: Number(counted), note } }),
                )
              )
                void summary.reload();
            }}
          >
            <h2 className="board-display text-3xl">Close the day</h2>
            <Field label="Counted cash (Rs)">
              <input
                className={inputCls}
                inputMode="numeric"
                value={counted}
                onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))}
                required
              />
            </Field>
            {counted !== '' && (
              <p className="text-sm">
                Difference: <b>{pkr(Number(counted) - s.expectedCash)}</b>
              </p>
            )}
            <Field label="Note (optional)">
              <input
                className={inputCls}
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <ErrorText error={act.error} />
            <Button disabled={counted === '' || act.busy}>Save cash closing</Button>
          </form>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className={`num ${big ? 'board-display text-3xl' : 'font-medium'}`}>{value}</dd>
    </div>
  );
}

/** Sold-out switches (FR-51); customers' menus update at once. */
export function SoldOut() {
  const menu = useLoad(() => api<MenuView>('/api/staff/menu'));
  useLive(() => void menu.reload());
  const act = useAction();
  if (!menu.data) return <ErrorText error={menu.error} />;
  return (
    <Card className="max-w-3xl">
      <ErrorText error={act.error} />
      {menu.data.categories.map((c) => (
        <section key={c.id} className="mb-4">
          <h3 className="mb-1 text-lg font-medium">{c.name}</h3>
          <ul className="divide-y divide-stone-100">
            {menu
              .data!.items.filter((i) => i.categoryId === c.id)
              .map((i) => (
                <li key={i.id} className="flex items-center justify-between py-2">
                  <span className={i.soldOut ? 'text-muted line-through' : ''}>{i.name}</span>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      aria-label={`${i.name} sold out`}
                      checked={i.soldOut}
                      disabled={act.busy}
                      onChange={(e) => {
                        const soldOut = e.target.checked;
                        menu.setData({
                          ...menu.data!,
                          items: menu.data!.items.map((x) => (x.id === i.id ? { ...x, soldOut } : x)),
                        });
                        void act
                          .run(() => api(`/api/menu-items/${i.id}/sold-out`, { body: { soldOut } }))
                          .then(() => menu.reload());
                      }}
                    />
                    Sold out
                  </label>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </Card>
  );
}
