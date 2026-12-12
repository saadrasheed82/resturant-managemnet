// Live updates (D-7, D-15): the server sends "changed" through Supabase Realtime; screens re-fetch.
// Re-fetching also happens on (re)subscribe, when the tab becomes visible, and on a timer as a
// safety net: every 30 s while live updates work, every 3 s while they are off or down.
import { useCallback, useEffect, useRef, useState } from 'react';
import { RealtimeClient } from '@supabase/realtime-js';
import { api, ApiError } from './api';

interface LiveConfig {
  realtime: { url: string; key: string; channels: string[] } | null;
}

const SAFETY_MS = 30_000;
const POLL_MS = 3_000;
/** Bursts of signals (one tap can notify several channels) cause one re-fetch, not many. */
const THROTTLE_MS = 400;

/** Calls `onChange` whenever the server reports a change (and on reconnect). */
export function useLive(
  onChange: () => void,
  opts: { deviceKey?: string | null; enabled?: boolean; initial?: boolean } = {},
) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  });
  const [connected, setConnected] = useState(true);
  const enabled = opts.enabled ?? true;
  const deviceKey = opts.deviceKey;
  const initial = opts.initial ?? false;

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let client: RealtimeClient | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let pending: ReturnType<typeof setTimeout> | undefined;
    let last = 0;

    const fire = () => {
      if (stopped) return;
      const wait = last + THROTTLE_MS - Date.now();
      if (wait <= 0) {
        last = Date.now();
        cb.current();
      } else if (!pending) {
        pending = setTimeout(() => {
          pending = undefined;
          last = Date.now();
          if (!stopped) cb.current();
        }, wait);
      }
    };
    const every = (ms: number) => {
      clearInterval(timer);
      timer = setInterval(fire, ms);
    };

    if (initial) cb.current();
    every(POLL_MS);

    void api<LiveConfig>('/api/live', { deviceKey })
      .then((cfg) => {
        if (stopped || !cfg.realtime) return; // live updates off: keep polling
        client = new RealtimeClient(`${cfg.realtime.url}/realtime/v1`, {
          params: { apikey: cfg.realtime.key },
        });
        const up = new Set<string>();
        for (const name of cfg.realtime.channels) {
          let wasUp = false;
          client
            .channel(name)
            .on('broadcast', { event: 'changed' }, fire)
            .subscribe((status) => {
              if (stopped) return;
              if (status === 'SUBSCRIBED') {
                up.add(name);
                if (wasUp) fire(); // reconnected: catch up on anything missed
                wasUp = true;
              } else {
                up.delete(name);
              }
              const allUp = up.size === cfg.realtime!.channels.length;
              setConnected(allUp);
              every(allUp ? SAFETY_MS : POLL_MS);
            });
        }
      })
      .catch(() => {
        // Unknown device or logged out: the screen's own requests will show that. Keep polling.
      });

    const onVisible = () => {
      if (document.visibilityState === 'visible') fire();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(pending);
      document.removeEventListener('visibilitychange', onVisible);
      void client?.removeAllChannels();
      client?.disconnect();
    };
  }, [enabled, deviceKey, initial]);

  return connected;
}

/** Loads data with `fetcher`; `reload` re-runs it without blanking what is already shown. */
export function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const fetchRef = useRef(fetcher);
  useEffect(() => {
    fetchRef.current = fetcher;
  });
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const d = await fetchRef.current();
      if (mine === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(e as Error);
    }
  }, []);

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, reload, setData };
}

/** Re-renders every `ms` so timers ("5 min ago") stay current. */
export function useNow(ms = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
