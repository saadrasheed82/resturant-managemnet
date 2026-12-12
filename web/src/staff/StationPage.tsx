// Station screen (FR-30..33, NFR-10): own items only, oldest first, big and readable from 2 m.
// Tap once to start preparing, again when ready. Late items turn red. A beep plays for new items
// once the "Start" button has been tapped (browsers block sound until the user taps).
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useLive, useLoad, useNow } from '../lib/live';
import { ErrorText, OfflineBanner, useAction } from '../ui';
import { useAuth } from './auth';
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
    <div className="min-h-screen bg-stone-900 text-white">
      <OfflineBanner connected={connected} />
      <header className="flex items-center justify-between gap-4 bg-black px-5 py-3">
        <div>
          <h1 className="text-3xl font-bold">{data?.station.name ?? me?.name}</h1>
          <p className="text-stone-400">
            {items.length} to make
            {lateCount > 0 && <span className="ml-2 font-semibold text-red-400">· {lateCount} late</span>} ·
            late after {data?.station.delayMinutes ?? '…'} min
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!audio ? (
            <button
              onClick={start}
              className="animate-pulse rounded-xl bg-amber-500 px-6 py-3 text-xl font-bold text-black"
            >
              ▶ Start (turn on sound)
            </button>
          ) : (
            <span className="rounded-lg bg-emerald-800 px-3 py-2 text-sm">🔔 Sound on</span>
          )}
          <button
            onClick={() => void logout()}
            className="rounded-lg bg-stone-700 px-3 py-2 text-sm hover:bg-stone-600"
          >
            Log out
          </button>
        </div>
      </header>

      <main className="p-4">
        <ErrorText error={error ?? act.error} />
        {items.length === 0 ? (
          <p className="mt-24 text-center text-3xl text-stone-500">All caught up ✓</p>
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
      className={`flex flex-col rounded-2xl p-5 ring-4 ${late ? 'bg-red-950 ring-red-500' : preparing ? 'bg-violet-950 ring-violet-500' : 'bg-stone-800 ring-stone-700'}`}
    >
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-bold">Table {item.tableLabel}</span>
        <span className={`text-xl font-semibold tabular-nums ${late ? 'text-red-300' : 'text-stone-300'}`}>
          {late && '⚠ '}
          {mins} min
        </span>
      </div>
      <p className="mt-3 text-4xl font-extrabold leading-tight">
        {item.qty} × {item.name}
      </p>
      {item.size !== 'Regular' && <p className="text-2xl text-amber-300">{item.size}</p>}
      {item.note && (
        <p className="mt-2 rounded-lg bg-amber-200 px-3 py-2 text-xl font-semibold text-black">
          “{item.note}”
        </p>
      )}
      <button
        disabled={busy}
        onClick={onAdvance}
        className={`mt-5 rounded-xl py-4 text-2xl font-bold disabled:opacity-60 ${preparing ? 'bg-emerald-500 text-black' : 'bg-sky-500 text-black'}`}
      >
        {preparing ? 'Ready ✓' : 'Start preparing'}
      </button>
    </article>
  );
}
