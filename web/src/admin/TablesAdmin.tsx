// Admin: tables and their QR codes (FR-53). Regenerating a code makes the old printed one stop working.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../lib/api';
import { useLoad } from '../lib/live';
import { Button, Card, ErrorText, Field, inputCls, useAction } from '../ui';
import type { AdminTableView } from '../../../shared/views';

const BASE_KEY = 'rm.qrBase';

export function TablesAdmin({ restaurantName }: { restaurantName: string }) {
  const tables = useLoad(() => api<AdminTableView[]>('/api/admin/tables'));
  const [base, setBase] = useState(() => localStorage.getItem(BASE_KEY) ?? window.location.origin);
  const [label, setLabel] = useState('');
  const [codes, setCodes] = useState<Record<number, string>>({});
  const act = useAction();

  useEffect(() => {
    localStorage.setItem(BASE_KEY, base);
  }, [base]);

  useEffect(() => {
    if (!tables.data) return;
    let stop = false;
    void Promise.all(
      tables.data.map(
        async (t) =>
          [t.id, await QRCode.toDataURL(tableUrl(base, t.qrToken), { margin: 1, width: 360 })] as const,
      ),
    ).then((pairs) => {
      if (!stop) setCodes(Object.fromEntries(pairs));
    });
    return () => {
      stop = true;
    };
  }, [tables.data, base]);

  if (!tables.data) return <ErrorText error={tables.error} />;
  const reload = () => void tables.reload();
  const active = tables.data.filter((t) => t.active);

  return (
    <div>
      <div className="space-y-4 print:hidden">
        <Card>
          <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
            <Field
              label="Address customers' phones open"
              hint="Use the address phones can reach, e.g. http://192.168.1.20:5173 on the restaurant Wi-Fi, or your public site."
            >
              <input
                className={inputCls}
                value={base}
                onChange={(e) => setBase(e.target.value.replace(/\/+$/, ''))}
              />
            </Field>
            <Button onClick={() => window.print()}>🖨 Print QR sheet</Button>
          </div>
        </Card>
        <ErrorText error={act.error} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {tables.data.map((t) => (
            <TableCard
              key={t.id}
              table={t}
              qr={codes[t.id]}
              url={tableUrl(base, t.qrToken)}
              busy={act.busy}
              run={act.run}
              onSaved={reload}
            />
          ))}
        </div>
        <Card>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act.run(() => api('/api/admin/tables', { body: { label, active: true } }))) {
                setLabel('');
                reload();
              }
            }}
          >
            <input
              aria-label="New table label"
              placeholder="New table label, e.g. T11"
              className={`${inputCls} mt-0`}
              value={label}
              maxLength={20}
              onChange={(e) => setLabel(e.target.value)}
              required
            />
            <Button disabled={act.busy}>Add table</Button>
          </form>
        </Card>
      </div>

      {/* Print sheet: two codes per row, table name large. */}
      <div className="hidden print:block">
        <div className="grid grid-cols-2 gap-6">
          {active.map((t) => (
            <div
              key={t.id}
              className="break-inside-avoid rounded-xl border-2 border-black p-4 text-center text-black"
            >
              <p className="text-lg font-semibold">{restaurantName}</p>
              <p className="text-4xl font-extrabold">Table {t.label}</p>
              {codes[t.id] && <img src={codes[t.id]} alt="" className="mx-auto my-2 h-56 w-56" />}
              <p className="text-sm">Scan to see the menu and order</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const tableUrl = (base: string, token: string) => `${base}/t/${token}`;

function TableCard({
  table,
  qr,
  url,
  busy,
  run,
  onSaved,
}: {
  table: AdminTableView;
  qr?: string;
  url: string;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  onSaved: () => void;
}) {
  const [label, setLabel] = useState(table.label);
  return (
    <Card className={table.active ? '' : 'opacity-60'}>
      <section aria-label={`Table ${table.label}`}>
        <div className="flex items-center gap-2">
          <input
            aria-label="Table label"
            className="w-24 rounded border border-stone-300 px-2 py-1 font-bold"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          {table.open && <span className="rounded bg-emerald-100 px-2 text-xs text-emerald-800">In use</span>}
          {label !== table.label && (
            <Button
              className="!px-3 !py-1 text-sm"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  api(`/api/admin/tables/${table.id}`, {
                    method: 'PUT',
                    body: { label, active: table.active },
                  }),
                ).then(onSaved)
              }
            >
              Save
            </Button>
          )}
        </div>
        {qr && (
          <a href={url} target="_blank" rel="noreferrer" title="Open the customer page">
            <img src={qr} alt={`QR code for table ${table.label}`} className="mx-auto my-2 h-40 w-40" />
          </a>
        )}
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <button
            className="text-red-700 hover:underline disabled:opacity-50"
            disabled={busy}
            onClick={() => {
              if (confirm(`Make a new code for table ${table.label}? The printed code will stop working.`))
                void run(() => api(`/api/admin/tables/${table.id}/regenerate-qr`, { method: 'POST' })).then(
                  onSaved,
                );
            }}
          >
            New code
          </button>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={table.active}
              disabled={busy}
              onChange={(e) =>
                void run(() =>
                  api(`/api/admin/tables/${table.id}`, {
                    method: 'PUT',
                    body: { label: table.label, active: e.target.checked },
                  }),
                ).then(onSaved)
              }
            />
            In service
          </label>
        </div>
      </section>
    </Card>
  );
}
