import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, ApiError } from '../lib/api';
import { useAuth } from './auth';
import { HOME_BY_ROLE, type LoginOptions, type Me } from '../../../shared/auth';
import type { Role } from '../../../shared/enums';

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
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<LoginOptions>('/api/auth/options')
      .then(setOptions)
      .catch(() => setOptions(null));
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
    <main className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-sm space-y-6">
        <h1 className="text-center text-2xl font-semibold text-stone-800">
          {options?.restaurantName ?? 'Restaurant'} · Staff
        </h1>

        <form onSubmit={submit} className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
          <label className="block">
            <span className="text-sm text-stone-600">Username</span>
            <input
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              autoComplete="username"
              autoCapitalize="none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </label>
          <label className="block">
            <span className="text-sm text-stone-600">Password</span>
            <input
              type="password"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            className="w-full rounded-lg bg-amber-700 py-2 font-medium text-white disabled:opacity-60"
          >
            Log in
          </button>
        </form>

        {options?.demoMode && options.demoAccounts.length > 0 && (
          <section className="rounded-xl bg-white p-6 shadow-sm">
            <h2 className="mb-3 text-sm font-medium text-stone-600">Demo: log in with one click</h2>
            <div className="grid grid-cols-2 gap-2">
              {options.demoAccounts.map((a) => (
                <button
                  key={a.username}
                  disabled={busy}
                  onClick={() => void run('/api/auth/demo-login', { username: a.username })}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-left hover:bg-stone-50 disabled:opacity-60"
                >
                  <span className="block font-medium">{a.name}</span>
                  <span className="text-xs text-stone-500">{ROLE_LABEL[a.role]}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
