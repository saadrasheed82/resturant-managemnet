// Live updates (D-7): the server sends "changed"; screens re-fetch. Re-fetching also happens on
// (re)connect and every 30 s as a safety net, so a dropped connection never leaves a screen stale.
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { ApiError } from './api';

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
    const socket = io({
      auth: deviceKey ? { deviceKey } : {},
      transports: ['websocket', 'polling'],
      reconnectionDelayMax: 5000,
    });
    if (initial) cb.current();
    let first = true;
    socket.on('connect', () => {
      setConnected(true);
      if (!first) cb.current();
      first = false;
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    socket.on('changed', () => cb.current());
    const timer = setInterval(() => cb.current(), 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') cb.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      socket.close();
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
