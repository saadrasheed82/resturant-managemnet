// Station screen (FR-30..33, NFR-10): own items only, oldest first, big and readable from 2 m.
// Tap once to start preparing, again when ready. Late items turn red. A beep plays for new items
// once the "Start" button has been tapped (browsers block sound until the user taps).
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useLive, useLoad, useNow } from '../lib/live';
import { ErrorText, OfflineBanner, useAction } from '../ui';
import { useAuth } from './auth';
import { IconLogout, IconPlay, IconSound, IconWarning } from '../icons';
import type { StationItemView, StationView } from '../../../shared/views';

function beep(ctx: AudioContext) {
  const t = ctx.currentTime;
  for (const [i, f] of [880, 1320].entries()) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, t + i * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.4, t + i * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t + i * 0.18);
    osc.stop(t + i * 0.18 + 0.17);
  }
}

export function StationPage() {
  const { me, logout } = useAuth();
  const { data, error, reload } = useLoad(() =>
    api<StationView>('/api/station/items').then((v) => ({ ...v, skew: v.serverTime - Date.now() })),
  );
  const connected = useLive(() => void reload());
  const now = useNow(10_000);
  const act = useAction();
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const seen = useRef<Set<number> | null>(null);

  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.items.map((i) => i.id));
    if (seen.current && audio && [...ids].some((id) => !seen.current!.has(id))) beep(audio);
    seen.current = ids;
  }, [data, audio]);

  function start() {
    const ctx = new AudioContext();
    void ctx.resume();
    beep(ctx);
    setAudio(ctx);
  }

  const items = data?.items ?? [];
  const limitMs = (data?.station.delayMinutes ?? 15) * 60_000;
  const serverNow = now + (data?.skew ?? 0);
  const lateCount = items.filter((i) => serverNow - i.sentAt > limitMs).length;

  return (
    <div className="board board-rail min-h-screen !bg-[#0e0e0d] p-3 !text-white sm:p-4">
      <OfflineBanner connected={connected} />
      <header className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-[28px] bg-[#1c1c1a] px-5 py-4 sm:px-7">
        <div>
          <h1 className="board-display text-4xl sm:text-5xl">{data?.station.name ?? me?.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-lg text-white/60">
            <span className="rounded-full bg-zest px-3 py-0.5 font-medium text-ink">
              {items.length} to make
            </span>
            {lateCount > 0 && (
              <span className="rounded-full bg-[#e5484d] px-3 py-0.5 font-medium text-white">
                {lateCount} late
              </span>
            )}
            late after {data?.station.delayMinutes ?? '…'} min
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!audio ? (
            <button
              onClick={start}
              className="flex animate-pulse items-center gap-3 rounded-full bg-zest px-7 py-4 text-xl font-semibold text-ink"
            >
              <IconPlay size={22} /> Start (turn on sound)
            </button>
          ) : (
            <span className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm text-zest">
              <IconSound size={18} /> Sound on
            </span>
          )}
          <button
            onClick={() => void logout()}
            className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm hover:bg-white/20"
          >
            <IconLogout size={18} /> Log out
          </button>
        </div>
      </header>

      <main>
        <ErrorText error={error ?? act.error} />
        {items.length === 0 ? (
          <p className="board-display mt-24 text-center text-5xl text-white/40">All caught up ✓</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {items.map((i) => (
              <StationCard
                key={i.id}
                item={i}
                ageMs={serverNow - i.sentAt}
                late={serverNow - i.sentAt > limitMs}
                busy={act.busy}
                onAdvance={() =>
                  void act
                    .run(() =>
                      api(`/api/items/${i.id}/status`, {
                        body: { status: i.status === 'NEW' ? 'PREPARING' : 'READY' },
                      }),
                    )
                    .then(() => reload())
                }
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function StationCard({
  item,
  ageMs,
  late,
  busy,
  onAdvance,
}: {
  item: StationItemView;
  ageMs: number;
  late: boolean;
  busy: boolean;
  onAdvance: () => void;
}) {
  const mins = Math.max(0, Math.floor(ageMs / 60_000));
  const preparing = item.status === 'PREPARING';
  return (
    <article
      aria-label={`${item.name} for table ${item.tableLabel}`}
      data-late={late || undefined}
      className={`flex flex-col rounded-[28px] p-6 ring-4 ${
        late
          ? 'bg-[#3a1212] ring-[#e5484d]'
          : preparing
            ? 'bg-zest text-ink ring-transparent'
            : 'bg-[#1c1c1a] ring-transparent'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="board-display text-3xl">Table {item.tableLabel}</span>
        <span
          className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xl font-medium tabular-nums ${
            late ? 'bg-[#e5484d] text-white' : preparing ? 'bg-ink/10' : 'bg-white/10 text-white/80'
          }`}
        >
          {late && <IconWarning size={20} />}
          {mins} min
        </span>
      </div>
      <p className="mt-4 text-4xl font-semibold leading-tight tracking-[-0.02em]">
        {item.qty} × {item.name}
      </p>
      {item.size !== 'Regular' && (
        <p className={`text-2xl ${preparing ? 'text-ink/70' : 'text-zest'}`}>{item.size}</p>
      )}
      {item.note && (
        <p
          className={`mt-3 rounded-2xl px-4 py-2.5 text-xl font-semibold ${preparing ? 'bg-ink text-zest' : 'bg-white text-ink'}`}
        >
          “{item.note}”
        </p>
      )}
      <div className="min-h-6 flex-1" />
      <button
        disabled={busy}
        onClick={onAdvance}
        className={`rounded-full py-4 text-2xl font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
          preparing ? 'bg-ink text-zest' : 'bg-white text-ink'
        }`}
      >
        {preparing ? 'Ready ✓' : 'Start preparing'}
      </button>
    </article>
  );
}
