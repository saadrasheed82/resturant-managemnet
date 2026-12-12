// Admin: settings & branding (FR-57), daily report (FR-55), audit log (FR-56), feedback (FR-58), demo reset (FR-71).
import { useState } from 'react';
import { api } from '../lib/api';
import { useLoad } from '../lib/live';
import {
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  IconChip,
  PillMeter,
  StatCard,
  inputCls,
  pkr,
  useAction,
} from '../ui';
import { IconChart, IconReceipt, IconStar, IconWallet } from '../icons';
import { karachiDateTime, karachiTime } from '../../../shared/time';
import type {
  AdminStaffView,
  AuditRowView,
  DailyReportView,
  FeedbackView,
  SettingsView,
} from '../../../shared/views';

export function SettingsAdmin({ onSaved }: { onSaved: () => void }) {
  const settings = useLoad(() => api<SettingsView>('/api/admin/settings'));
  if (!settings.data) return <ErrorText error={settings.error} />;
  return <SettingsForm initial={settings.data} onSaved={onSaved} />;
}

function SettingsForm({ initial, onSaved }: { initial: SettingsView; onSaved: () => void }) {
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const set = (patch: Partial<SettingsView>) => {
    setS({ ...s, ...patch });
    setSaved(false);
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Card>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const body = {
              restaurantName: s.restaurantName,
              logoUrl: s.logoUrl ?? '',
              accentColor: s.accentColor,
              businessDayCutoff: s.businessDayCutoff,
              googleReviewUrl: s.googleReviewUrl ?? '',
            };
            if (await act.run(() => api('/api/admin/settings', { method: 'PUT', body }))) {
              setSaved(true);
              onSaved();
            }
          }}
        >
          <h2 className="board-display text-3xl">Settings & branding</h2>
          <Field label="Restaurant name">
            <input
              className={inputCls}
              value={s.restaurantName}
              onChange={(e) => set({ restaurantName: e.target.value })}
              required
              maxLength={80}
            />
          </Field>
          <Field label="Logo URL (optional)" hint="A link to a square image (https://…)">
            <input
              className={inputCls}
              value={s.logoUrl ?? ''}
              onChange={(e) => set({ logoUrl: e.target.value })}
            />
          </Field>
          <Field label="Accent colour">
            <div className="mt-1 flex items-center gap-2">
              <input
                type="color"
                aria-label="Accent colour picker"
                value={s.accentColor}
                onChange={(e) => set({ accentColor: e.target.value })}
                className="h-11 w-14 cursor-pointer rounded-xl border border-black/10 bg-white p-1"
              />
              <input
                className={`${inputCls} mt-0 w-32`}
                value={s.accentColor}
                onChange={(e) => set({ accentColor: e.target.value })}
              />
            </div>
          </Field>
          <Field
            label="Business day ends at"
            hint="Sales after midnight until this time count for the day before (HH:MM)."
          >
            <input
              className={`${inputCls} w-32`}
              value={s.businessDayCutoff}
              onChange={(e) => set({ businessDayCutoff: e.target.value })}
            />
          </Field>
          <Field label="Google review link" hint="Shown to every customer after paying.">
            <input
              className={inputCls}
              value={s.googleReviewUrl ?? ''}
              onChange={(e) => set({ googleReviewUrl: e.target.value })}
            />
          </Field>
          <ErrorText error={act.error} />
          {saved && <p className="text-ink">Saved. Customer pages show the new branding straight away.</p>}
          <Button disabled={act.busy}>Save settings</Button>
        </form>
      </Card>
      <div className="space-y-4">
        <Card>
          <p className="mb-2 text-sm text-muted">Customer page preview</p>
          <div className="overflow-hidden rounded-[20px] ring-1 ring-black/5">
            <div
              className="flex items-center gap-3 p-4 text-white"
              style={{ background: /^#[0-9a-f]{6}$/i.test(s.accentColor) ? s.accentColor : '#b45309' }}
            >
              {s.logoUrl ? (
                <img src={s.logoUrl} alt="" className="h-10 w-10 rounded-full bg-white object-cover" />
              ) : null}
              <div>
                <p className="text-lg font-bold">{s.restaurantName || 'Restaurant'}</p>
                <p className="text-sm opacity-85">Table T1</p>
              </div>
            </div>
            <div className="bg-white p-4 text-sm text-muted">Menu…</div>
          </div>
        </Card>
        {initial.demoMode && <DemoReset />}
      </div>
    </div>
  );
}

function DemoReset() {
  const act = useAction();
  return (
    <Card className="ring-red-200">
      <h3 className="font-semibold text-[#b42318]">Demo reset</h3>
      <p className="my-2 text-sm text-muted">
        Restores the demo menu, tables and staff, and deletes all orders, bills and feedback. Everyone is
        logged out.
      </p>
      <ErrorText error={act.error} />
      <Button
        variant="danger"
        disabled={act.busy}
        onClick={async () => {
          if (!confirm('Reset all demo data? Orders, bills and changes will be lost.')) return;
          if (await act.run(() => api('/api/admin/demo-reset', { method: 'POST' })))
            window.location.assign('/login');
        }}
      >
        Reset demo data
      </Button>
    </Card>
  );
}

export function DailyReport() {
  const [date, setDate] = useState('');
  const report = useLoad(
    () => api<DailyReportView>(`/api/admin/reports/daily${date ? `?date=${date}` : ''}`),
    [date],
  );
  const r = report.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <h2 className="board-display text-3xl">Daily sales</h2>
        <label className="text-sm">
          Business day{' '}
          <input
            type="date"
            aria-label="Business day"
            value={date || r?.businessDate || ''}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      </div>
      <ErrorText error={report.error} />
      {r && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <StatCard
              tone="zest"
              icon={<IconWallet size={20} />}
              label="Total sales"
              value={pkr(r.total).replace('Rs ', '')}
              sub={`Rs · ${r.billCount} bills`}
            >
              <p className="text-sm">
                {pkr(r.subtotal)} before {pkr(r.discountTotal)} discounts
              </p>
            </StatCard>
            <StatCard
              icon={<IconChart size={20} />}
              label="Cash"
              value={pkr(r.cash).replace('Rs ', '')}
              sub={`Rs · ${share(r.cash, r.total)}% of sales`}
            >
              <PillMeter value={r.cash} max={r.total} />
            </StatCard>
            <StatCard
              icon={<IconReceipt size={20} />}
              label="Card"
              value={pkr(r.card).replace('Rs ', '')}
              sub={`Rs · ${share(r.card, r.total)}% of sales`}
            >
              <PillMeter value={r.card} max={r.total} />
            </StatCard>
          </div>
          <p className="px-1 text-sm text-muted">
            Cancelled items: {r.cancelled.count} · {pkr(r.cancelled.value)}
          </p>
          <BestSellerChart items={r.bestSellers} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h3 className="mb-2 text-lg font-medium">Best sellers</h3>
              {r.bestSellers.length === 0 ? (
                <p className="text-sm text-muted">No sales.</p>
              ) : (
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-stone-100">
                    {r.bestSellers.map((b) => (
                      <tr key={b.name}>
                        <td className="py-1.5">{b.name}</td>
                        <td className="text-right">{b.qty}</td>
                        <td className="text-right">{pkr(b.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card>
              <h3 className="mb-2 text-lg font-medium">Bills</h3>
              {r.bills.length === 0 ? (
                <p className="text-sm text-muted">No paid bills.</p>
              ) : (
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-stone-100">
                    {r.bills.map((b) => (
                      <tr key={b.billNo}>
                        <td className="py-1.5">#{b.billNo}</td>
                        <td>{karachiTime(b.paidAt)}</td>
                        <td>{b.method === 'CASH' ? 'Cash' : 'Card'}</td>
                        <td className="text-right">{pkr(b.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

/** Whole-number percentage of a total, for labels only (not money). */
function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/**
 * Best sellers as capsule bars (one series, so no legend). The top seller is lime and labelled;
 * every bar shows its count on hover/focus, and the table below carries the exact numbers.
 */
function BestSellerChart({ items }: { items: DailyReportView['bestSellers'] }) {
  const top = items.slice(0, 8);
  if (top.length === 0) return null;
  const max = Math.max(...top.map((b) => b.qty));
  const ticks = [1, 0.75, 0.5, 0.25].map((f) => Math.round(max * f));
  return (
    <Card className="!p-6">
      <div className="mb-6 flex items-center gap-3">
        <IconChip>
          <IconChart size={20} />
        </IconChip>
        <h3 className="board-display text-3xl">Best sellers</h3>
        <span className="ml-auto rounded-full bg-white px-4 py-2 text-sm ring-1 ring-black/5">
          Portions sold
        </span>
      </div>
      <div
        className="relative grid grid-cols-[2rem_1fr] gap-3"
        role="img"
        aria-label={`Best sellers: ${top.map((b) => `${b.name} ${b.qty}`).join(', ')}`}
      >
        <div className="relative h-60 text-right text-xs text-muted" aria-hidden>
          {ticks.map((t, i) => (
            <span key={i} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / 4) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="relative">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-60" aria-hidden>
            {ticks.map((_, i) => (
              <div
                key={i}
                className="absolute inset-x-0 border-t border-black/[0.06]"
                style={{ top: `${(i / 4) * 100}%` }}
              />
            ))}
            <div className="absolute inset-x-0 bottom-0 border-t border-black/10" />
          </div>
          <div className="flex items-end" style={{ height: '15rem' }}>
            {top.map((b, i) => (
              <div
                key={b.name}
                tabIndex={0}
                title={`${b.name}: ${b.qty} sold · ${pkr(b.revenue)}`}
                className="capsule-col group relative flex h-full flex-1 flex-col items-center justify-end outline-offset-4"
              >
                <span
                  className="pointer-events-none absolute z-10 -translate-y-2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"
                  style={{ bottom: `${(b.qty / max) * 100}%` }}
                >
                  {b.qty} · {pkr(b.revenue)}
                </span>
                {i === 0 && (
                  <span className="mb-2 rounded-full bg-ink px-2.5 py-1 text-xs text-zest group-hover:invisible">
                    {b.qty} sold
                  </span>
                )}
                <div
                  className="capsule"
                  data-top={i === 0 || undefined}
                  style={{ height: `${(b.qty / max) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-3 flex" aria-hidden>
            {top.map((b) => (
              <span key={b.name} className="flex-1 truncate px-1 text-center text-xs text-muted">
                {b.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

const ACTIONS = [
  'cash.closing',
  'category.save',
  'discount.add',
  'item.cancel',
  'menu.create',
  'menu.price_change',
  'menu.sold_out',
  'menu.update',
  'order.cancel_by_customer',
  'order.confirm',
  'order.reject',
  'order.staff_place',
  'payment.record',
  'settings.update',
  'staff.create',
  'staff.password_reset',
  'staff.update',
  'station.save',
  'table.regenerate_qr',
  'table.save',
];

export function AuditLog() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [staffId, setStaffId] = useState('');
  const [action, setAction] = useState('');
  const qs = new URLSearchParams(
    Object.entries({ from, to, staffId, action }).filter(([, v]) => v),
  ).toString();
  const rows = useLoad(() => api<AuditRowView[]>(`/api/admin/audit${qs ? `?${qs}` : ''}`), [qs]);
  const people = useLoad(() => api<AdminStaffView[]>('/api/admin/staff'));
  const knownActions = [...new Set([...ACTIONS, ...(rows.data?.map((r) => r.action) ?? [])])].sort();
  return (
    <Card>
      <h2 className="board-display mb-3 text-3xl">Audit log</h2>
      <div className="mb-3 flex flex-wrap gap-3 text-sm">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label>
          Staff{' '}
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">Everyone</option>
            {people.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Action{' '}
          <select aria-label="Action" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All</option>
            {knownActions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorText error={rows.error} />
      {rows.data && rows.data.length === 0 && <Empty>No entries.</Empty>}
      {rows.data && rows.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/10 text-left text-muted">
                <th className="py-2 font-normal">When</th>
                <th className="font-normal">Who</th>
                <th className="font-normal">Action</th>
                <th className="font-normal">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 align-top">
              {rows.data.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap py-1.5 pr-3">{karachiDateTime(r.at)}</td>
                  <td className="pr-3">{r.staffName ?? '—'}</td>
                  <td className="whitespace-nowrap pr-3 font-mono text-xs">{r.action}</td>
                  <td className="text-xs text-muted">{describe(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function describe(r: AuditRowView): string {
  const d = r.details ?? {};
  const parts = Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
    .map(([k, v]) => `${k}: ${String(v)}`);
  return [`${r.entity}${r.entityId ? ` #${r.entityId}` : ''}`, ...parts].join(' · ');
}

export function FeedbackList() {
  const list = useLoad(() => api<FeedbackView[]>('/api/admin/feedback'));
  if (!list.data) return <ErrorText error={list.error} />;
  const avg = list.data.length
    ? (list.data.reduce((s, f) => s + f.rating, 0) / list.data.length).toFixed(1)
    : '—';
  return (
    <Card>
      <h2 className="board-display mb-1 text-3xl">Customer feedback</h2>
      <p className="mb-3 text-sm text-muted">
        {list.data.length} responses · average {avg} / 5
      </p>
      {list.data.length === 0 ? (
        <Empty>No feedback yet.</Empty>
      ) : (
        <ul className="divide-y divide-stone-100">
          {list.data.map((f) => (
            <li key={f.id} className="py-2">
              <p>
                <span aria-label={`${f.rating} stars`} className="inline-flex align-[-3px]">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <IconStar
                      key={n}
                      size={16}
                      filled={n <= f.rating}
                      className={n <= f.rating ? 'text-ink' : 'text-black/20'}
                    />
                  ))}
                </span>
                <span className="ml-2 text-sm text-muted">
                  Table {f.tableLabel} · {karachiDateTime(f.createdAt)}
                </span>
              </p>
              {f.comment && <p className="text-muted">{f.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
