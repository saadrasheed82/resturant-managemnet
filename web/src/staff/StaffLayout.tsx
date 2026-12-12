import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useAuth } from './auth';

/** Top bar for staff screens: who is logged in, links to the other screens this role may use, Log out. */
export function StaffLayout({ title, children }: { title: string; children: ReactNode }) {
  const { me, logout } = useAuth();
  const links: [string, string][] =
    me?.role === 'ADMIN'
      ? [
          ['/admin', 'Admin'],
          ['/cashier', 'Cashier'],
          ['/waiter', 'Waiter'],
        ]
      : me?.role === 'CASHIER'
        ? [
            ['/cashier', 'Cashier'],
            ['/waiter', 'Waiter'],
          ]
        : [];
  return (
    <div className="min-h-screen bg-stone-100">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-stone-800 px-4 py-3 text-white print:hidden">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold">{title}</h1>
          {links.length > 0 && (
            <nav className="flex gap-1 text-sm">
              {links.map(([to, label]) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    `rounded px-2 py-1 ${isActive ? 'bg-stone-600' : 'text-stone-300 hover:bg-stone-700'}`
                  }
                >
                  {label}
                </NavLink>
              ))}
            </nav>
          )}
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span>{me?.name}</span>
          <button onClick={() => void logout()} className="rounded bg-stone-600 px-3 py-1 hover:bg-stone-500">
            Log out
          </button>
        </div>
      </header>
      <main className="p-4 print:p-0">{children}</main>
    </div>
  );
}
