// Small shared UI pieces used by every screen.
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { ItemStatus } from '../../shared/enums';
import { formatPKR } from '../../shared/money';

export const pkr = formatPKR;

export function minutesAgo(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-amber-700 text-white hover:bg-amber-800',
  secondary: 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-50',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  success: 'bg-emerald-700 text-white hover:bg-emerald-800',
  ghost: 'text-stone-600 hover:bg-stone-100',
};

export function Button({
  variant = 'primary',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...rest}
      className={`rounded-lg px-4 py-2 font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200 ${className}`}>{children}</div>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-stone-300 p-8 text-center text-stone-500">
      {children}
    </p>
  );
}

export function OfflineBanner({ connected }: { connected: boolean }) {
  if (connected) return null;
  return (
    <div className="sticky top-0 z-50 bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 print:hidden">
      Connection lost — reconnecting…
    </div>
  );
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  AWAITING: 'Waiting confirmation',
  NEW: 'Confirmed',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

const STATUS_STYLE: Record<ItemStatus, string> = {
  AWAITING: 'bg-amber-100 text-amber-900',
  NEW: 'bg-sky-100 text-sky-900',
  PREPARING: 'bg-violet-100 text-violet-900',
  READY: 'bg-emerald-100 text-emerald-900',
  SERVED: 'bg-stone-200 text-stone-700',
  CANCELLED: 'bg-red-100 text-red-800 line-through',
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Centered dialog. Closes on Escape or the backdrop. */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center print:hidden"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label={title}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button
            aria-label="Close"
            onClick={onClose}
            className="rounded p-1 text-2xl leading-none text-stone-500 hover:bg-stone-100"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Asks for a reason (reject, cancel, discount). The server also insists on one. */
export function ReasonDialog({
  title,
  confirmLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  confirmLabel: string;
  onSubmit: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await onSubmit(reason.trim());
            onClose();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Reason">
          <input
            autoFocus
            className={inputCls}
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={2}
          />
        </Field>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button variant="danger" disabled={busy || reason.trim().length < 2}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export const inputCls =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:border-amber-600 focus:outline-none';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

/** Tab bar with optional count badges. */
export function Tabs<K extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: K; label: string; count?: number }[];
  active: K;
  onChange: (k: K) => void;
}) {
  return (
    <nav
      className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 shadow-sm ring-1 ring-stone-200 print:hidden"
      role="tablist"
    >
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={active === t.key}
          onClick={() => onChange(t.key)}
          className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium ${
            active === t.key ? 'bg-stone-800 text-white' : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          {t.label}
          {t.count ? (
            <span
              className={`rounded-full px-2 text-xs ${active === t.key ? 'bg-white text-stone-800' : 'bg-red-600 text-white'}`}
            >
              {t.count}
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}

/** Runs an async action with a busy flag and error capture. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

/** Emoji icons for the demo menu's categories (photos are optional, FR-70). */
export function categoryIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('bbq') || n.includes('grill')) return '🍢';
  if (n.includes('karahi') || n.includes('handi') || n.includes('curry')) return '🍲';
  if (n.includes('rice') || n.includes('biryani')) return '🍛';
  if (n.includes('pizza')) return '🍕';
  if (n.includes('naan') || n.includes('bread') || n.includes('roti')) return '🫓';
  if (n.includes('drink') || n.includes('beverage')) return '🥤';
  if (n.includes('dessert') || n.includes('sweet')) return '🍮';
  if (n.includes('burger')) return '🍔';
  return '🍽️';
}
