import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, ApiError } from '../lib/api';
import { useAuth } from './auth';
import { HOME_BY_ROLE, type LoginOptions, type Me } from '../../../shared/auth';
import type { Role } from '../../../shared/enums';
import { IconArrow, IconChit, IconCloche, IconDashboard, IconSparkle, IconWallet } from '../icons';

const ROLE_ICON: Record<Role, typeof IconChit> = {
  ADMIN: IconDashboard,
  CASHIER: IconWallet,
  WAITER: IconCloche,
  STATION: IconChit,
};

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Admin',
  CASHIER: 'Cashier',
  WAITER: 'Waiter',
  STATION: 'Station',
};

export function LoginPage() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [options, setOptions] = useState<LoginOptions | null>(null);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<LoginOptions>('/api/auth/options')
      .then(setOptions)
      .catch(() => {
        setOptions(null);
        setOptionsFailed(true);
      });
  }, []);

  if (me) return <Navigate to={HOME_BY_ROLE[me.role]} replace />;

  async function run(path: string, body: unknown) {
    setBusy(true);
    setError('');
    try {
      const user = await api<Me>(path, { body });
      setMe(user);
      navigate(HOME_BY_ROLE[user.role], { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run('/api/auth/login', { username, password });
  }

  return (
    <main className="board grid min-h-screen place-items-center p-3 sm:p-6">
      <div className="grid w-full max-w-5xl items-center gap-8 rounded-[36px] bg-[#f1f1ee] p-6 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div>
          <span className="mb-8 grid h-14 w-14 place-items-center rounded-full bg-ink text-white ring-4 ring-ink/10">
            <IconSparkle size={22} />
          </span>
          <h1 className="board-display text-[2.75rem] sm:text-6xl">
            <span className="flex flex-wrap items-center gap-x-3">
              Run
              <span className="inline-grid h-[0.78em] w-[1.25em] place-items-center rounded-full bg-white ring-1 ring-black/5">
                <IconCloche size={24} />
              </span>
              your floor
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-x-3">
              and
              <span className="inline-grid h-[0.78em] w-[1.25em] place-items-center rounded-full bg-zest">
                <IconSparkle size={22} />
              </span>
              kitchen
            </span>
          </h1>
          <p className="mt-6 max-w-sm text-muted">
            <span className="font-medium text-ink">{options?.restaurantName ?? 'Restaurant'}</span> · staff
            sign-in for waiters, stations, cashier and admin.
          </p>
        </div>

        <div className="space-y-4">
          <form onSubmit={submit} className="space-y-4 rounded-[28px] bg-card p-6 ring-1 ring-black/[0.04]">
            <label className="block">
              <span className="text-sm font-medium">Username</span>
              <input
                className="mt-1.5 w-full"
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Password</span>
              <input
                type="password"
                className="mt-1.5 w-full"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && (
              <p role="alert" className="rounded-2xl bg-[#fde8e6] px-4 py-2.5 text-sm text-[#8a1c12]">
                {error}
              </p>
            )}
            <button
              disabled={busy}
              className="w-full rounded-full bg-ink py-3.5 font-medium text-white transition hover:bg-[#2e2e2c] disabled:opacity-60"
            >
              Log in
            </button>
          </form>

          {optionsFailed && (
            <p role="status" className="rounded-2xl bg-[#fde8e6] px-4 py-2.5 text-sm text-[#8a1c12]">
              Cannot reach the server, so the one-click demo logins are hidden. Try again in a moment.
            </p>
          )}

          {options?.demoMode && options.demoAccounts.length > 0 && (
            <section>
              <h2 className="mb-3 px-1 text-sm text-muted">Demo: log in with one click</h2>
              <div className="grid grid-cols-2 gap-3">
                {options.demoAccounts.map((a) => {
                  const Icon = ROLE_ICON[a.role];
                  return (
                    <button
                      key={a.username}
                      disabled={busy}
                      onClick={() => void run('/api/auth/demo-login', { username: a.username })}
                      className="group flex flex-col items-start gap-3 rounded-[24px] bg-card p-4 text-left ring-1 ring-black/[0.04] transition hover:bg-white disabled:opacity-60"
                    >
                      <span className="flex w-full items-start justify-between">
                        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-white ring-1 ring-black/5 group-hover:bg-zest">
                          <Icon size={19} />
                        </span>
                        <IconArrow size={18} className="text-muted group-hover:text-ink" />
                      </span>
                      <span>
                        <span className="block font-medium">{a.name}</span>
                        <span className="text-sm text-muted">{ROLE_LABEL[a.role]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
