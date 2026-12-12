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
  ReasonDialog,
  StatusBadge,
  Tabs,
  inputCls,
  minutesAgo,
  pkr,
  useAction,
} from '../ui';
import { StaffLayout } from './StaffLayout';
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
    <StaffLayout title="Cashier">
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
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_480px]">
          <div className="print:hidden">
            <ErrorText error={tables.error} />
            <TableGrid tables={tables.data ?? []} selected={sessionId} onSelect={setSessionId} />
          </div>
          <div>
            {sessionId && bill.data ? (
              <BillDetail bill={bill.data} onChanged={refresh} onClose={() => setSessionId(null)} />
            ) : (
              <Card className="print:hidden">
                <p className="text-center text-stone-500">Choose an open table to see its bill.</p>
              </Card>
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
            className={`rounded-xl bg-white p-4 text-left shadow-sm ring-2 transition hover:shadow ${selected === t.sessionId ? 'ring-amber-600' : t.billRequested ? 'ring-red-500' : 'ring-stone-200'}`}
          >
            <div className="flex items-baseline justify-between">
              <span className="text-xl font-bold">{t.label}</span>
              <span className="text-xs text-stone-500">{t.openedAt ? minutesAgo(t.openedAt, now) : ''}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold">{pkr(t.total)}</p>
            <p className="text-xs text-stone-500">
              {t.itemCount} items{t.unservedCount ? ` · ${t.unservedCount} unserved` : ''}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {t.billRequested && (
                <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                  Bill requested
                </span>
              )}
              {t.waiterCalled && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  Calling waiter
                </span>
              )}
              {t.pendingOrders > 0 && (
                <span className="rounded bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900">
                  {t.pendingOrders} to confirm
                </span>
              )}
            </div>
          </button>
        ) : (
          <div
            key={t.tableId}
            className="rounded-xl border border-dashed border-stone-300 p-4 text-stone-400"
          >
            <span className="text-xl font-bold">{t.label}</span>
            <p className="mt-2 text-sm">Free</p>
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
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold">Table {bill.tableLabel}</h2>
          <button onClick={onClose} className="text-sm text-stone-500 hover:underline">
            Close
          </button>
        </div>
        {paid && (
          <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 font-medium text-emerald-800">
            Paid · Bill #{paid.billNo} · {pkr(paid.total)}. The table is free again.
          </p>
        )}
        {bill.pendingOrders > 0 && (
          <p className="mb-3 rounded-lg bg-sky-50 p-2 text-sm text-sky-900">
            {bill.pendingOrders} order(s) waiting for confirmation — confirm or reject them on the Waiter
            screen before taking payment.
          </p>
        )}
        <ul className="divide-y divide-stone-100">
          {bill.lines.map((l) => (
            <li key={l.id} className="py-2">
              <div
                className={`flex justify-between gap-2 ${l.status === 'CANCELLED' ? 'text-stone-400 line-through' : ''}`}
              >
                <span>
                  {l.qty} × {l.name}
                  {l.size !== 'Regular' && ` (${l.size})`}{' '}
                  <span className="text-xs text-stone-500">@ {pkr(l.unitPrice)}</span>
                </span>
                <span>{pkr(l.lineTotal)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={l.status} />
                {l.discount > 0 && <span className="text-emerald-700">− {pkr(l.discount)} discount</span>}
                {l.cancelReason && <span className="text-stone-500">({l.cancelReason})</span>}
                {open && ['NEW', 'PREPARING', 'READY'].includes(l.status) && (
                  <button onClick={() => setCancelling(l)} className="ml-auto text-red-700 hover:underline">
                    Cancel
                  </button>
                )}
                {open && l.status !== 'CANCELLED' && l.status !== 'AWAITING' && l.net > 0 && (
                  <button
                    onClick={() => setDiscounting({ line: l })}
                    className={`${['NEW', 'PREPARING', 'READY'].includes(l.status) ? '' : 'ml-auto'} text-emerald-700 hover:underline`}
                  >
                    Discount
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-1 border-t border-stone-200 pt-3">
          <div className="flex justify-between text-stone-600">
            <span>Subtotal</span>
            <span>{pkr(bill.subtotal)}</span>
          </div>
          {bill.discounts.map((d) => (
            <div key={d.id} className="flex justify-between text-sm text-emerald-700">
              <span>
                {d.orderItemId ? 'Item' : 'Bill'} discount {d.kind === 'PERCENT' ? `${d.value}%` : ''} ·{' '}
                {d.reason} · {d.staffName}
              </span>
              <span>− {pkr(d.amount)}</span>
            </div>
          ))}
          <div className="flex justify-between text-2xl font-bold">
            <span>Total</span>
            <span data-testid="cashier-total">{pkr(bill.total)}</span>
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
            🖨 Print bill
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
              className={`cursor-pointer rounded-lg p-2 text-center ring-1 ${kind === k ? 'bg-amber-50 ring-amber-600' : 'ring-stone-300'}`}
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
      <p className="text-center text-4xl font-bold">{pkr(bill.total)}</p>
      <p className="mt-1 text-center text-stone-500">Table {bill.tableLabel}</p>
      {bill.unservedCount > 0 && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          ⚠ {bill.unservedCount} item(s) are not served yet. Cancel them first, or tick the box to charge for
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
    <div className="grid max-w-3xl gap-4 md:grid-cols-2">
      <Card>
        <h2 className="mb-3 text-lg font-semibold">Business day {s.businessDate}</h2>
        <dl className="space-y-2">
          <Stat label="Bills paid" value={String(s.billCount)} />
          <Stat label="Card" value={pkr(s.cardTotal)} />
          <Stat label="Expected cash in drawer" value={pkr(s.expectedCash)} big />
        </dl>
      </Card>
      <Card>
        {s.closing ? (
          <div>
            <h2 className="mb-3 text-lg font-semibold">Closed ✓</h2>
            <dl className="space-y-2">
              <Stat label="Counted" value={pkr(s.closing.countedCash)} />
              <Stat label="Expected" value={pkr(s.closing.expectedCash)} />
              <Stat
                label="Difference"
                value={`${s.closing.difference > 0 ? '+' : ''}${pkr(s.closing.difference)}`}
                big
              />
            </dl>
            <p className="mt-2 text-sm text-stone-500">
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
            <h2 className="text-lg font-semibold">Close the day</h2>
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
      <dt className="text-stone-600">{label}</dt>
      <dd className={big ? 'text-2xl font-bold' : 'font-semibold'}>{value}</dd>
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
          <h3 className="mb-1 font-semibold text-stone-700">{c.name}</h3>
          <ul className="divide-y divide-stone-100">
            {menu
              .data!.items.filter((i) => i.categoryId === c.id)
              .map((i) => (
                <li key={i.id} className="flex items-center justify-between py-2">
                  <span className={i.soldOut ? 'text-stone-400' : ''}>{i.name}</span>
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
