// Small shared UI pieces used by every screen.
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { ItemStatus } from '../../shared/enums';
import { formatPKR } from '../../shared/money';
import { IconClose } from './icons';

export const pkr = formatPKR;

export function minutesAgo(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-[#2e2e2c]',
  secondary: 'bg-white text-ink ring-1 ring-black/10 hover:ring-black/30',
  danger: 'bg-[#b42318] text-white hover:bg-[#9a1d14]',
  success: 'bg-zest text-ink hover:bg-zest-deep',
  ghost: 'text-ink hover:bg-black/5',
};

export function Button({
  variant = 'primary',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100 ${VARIANTS[variant]} ${className}`}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[28px] bg-card p-5 ring-1 ring-black/[0.04] ${className}`}>{children}</div>;
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-2.5 text-sm text-[#8a1c12]">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-[28px] border-[1.5px] border-dashed border-black/15 p-10 text-center text-muted">
      {children}
    </p>
  );
}

export function OfflineBanner({ connected }: { connected: boolean }) {
  if (connected) return null;
  return (
    <div className="sticky top-2 z-50 mx-auto mb-3 w-fit rounded-full bg-ink px-5 py-2 text-center text-sm text-zest print:hidden">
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

// Restrained on purpose: the label carries the state; shape and fill only back it up.
const STATUS_STYLE: Record<ItemStatus, string> = {
  AWAITING: 'border border-dashed border-black/35 bg-white text-ink',
  NEW: 'bg-white text-ink ring-1 ring-black/10',
  PREPARING: 'bg-ink text-white',
  READY: 'bg-zest text-ink',
  SERVED: 'bg-black/[0.06] text-muted',
  CANCELLED: 'bg-[#fde8e6] text-[#8a1c12] line-through',
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}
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
      className="board fixed inset-0 z-40 flex items-end justify-center !bg-black/45 backdrop-blur-[2px] sm:items-center print:hidden"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label={title}
        className="board-in max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[32px] bg-card p-6 shadow-2xl sm:rounded-[32px]"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="board-display text-2xl">{title}</h2>
          <button
            aria-label="Close"
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-white text-ink ring-1 ring-black/10 hover:ring-black/30"
          >
            <IconClose size={18} />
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

/** Field look comes from `.board input` in index.css; this only sets layout. */
export const inputCls = 'mt-1.5 w-full';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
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
    <nav className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1 print:hidden" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={active === t.key}
          onClick={() => onChange(t.key)}
          className={`flex items-center gap-2 whitespace-nowrap rounded-full px-5 py-3 text-[0.9375rem] transition ${
            active === t.key ? 'bg-ink text-white' : 'bg-white text-ink hover:bg-white/60'
          }`}
        >
          {t.label}
          {t.count ? (
            <span className="num min-w-6 rounded-full bg-zest px-2 py-0.5 text-center text-xs font-semibold text-ink">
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

/** White rounded-square chip holding a line icon, as in the card headers of the brief. */
export function IconChip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white text-ink ring-1 ring-black/5 ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * Pill meter: `segments` capsules, filled up to `value / max`. Decorative: the number it stands
 * for is always printed next to it, so screen readers skip it.
 */
export function PillMeter({
  value,
  max,
  segments = 8,
  small,
}: {
  value: number;
  max: number;
  segments?: number;
  small?: boolean;
}) {
  const on = max > 0 ? Math.round((Math.min(value, max) / max) * segments) : 0;
  return (
    <div className={`meter ${small ? 'meter-sm' : ''}`} aria-hidden>
      {Array.from({ length: segments }, (_, i) => (
        <i key={i} data-on={i < on || undefined} />
      ))}
    </div>
  );
}

/** Headline number card: icon chip + label, a big light number, optional meter or footnote. */
export function StatCard({
  icon,
  label,
  value,
  sub,
  children,
  tone = 'card',
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  children?: ReactNode;
  tone?: 'card' | 'zest' | 'ink';
}) {
  const bg = tone === 'zest' ? 'bg-zest text-ink' : tone === 'ink' ? 'bg-ink text-white' : 'bg-card text-ink';
  return (
    <div className={`flex flex-col gap-4 rounded-[28px] p-5 ring-1 ring-black/[0.04] ${bg}`}>
      <div className="flex items-center gap-3">
        <IconChip className={tone === 'ink' ? '!bg-white/10 !text-white !ring-0' : ''}>{icon}</IconChip>
        <span className="text-[0.9375rem] font-medium">{label}</span>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="board-display num text-[2.6rem] sm:text-5xl">{value}</span>
        {sub && <span className={`text-sm ${tone === 'ink' ? 'text-white/60' : 'text-muted'}`}>{sub}</span>}
      </p>
      {children}
    </div>
  );
}
