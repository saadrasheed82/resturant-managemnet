import type { ReactNode } from 'react';
import { useAuth } from './auth';

/** Top bar for staff screens: who is logged in, and Log out. */
export function StaffLayout({ title, children }: { title: string; children: ReactNode }) {
  const { me, logout } = useAuth();
  return (
    <div className="min-h-screen bg-stone-100">
      <header className="flex items-center justify-between bg-stone-800 px-4 py-3 text-white">
        <h1 className="text-lg font-semibold">{title}</h1>
        <div className="flex items-center gap-3 text-sm">
          <span>{me?.name}</span>
          <button onClick={() => void logout()} className="rounded bg-stone-600 px-3 py-1 hover:bg-stone-500">
            Log out
          </button>
        </div>
      </header>
      <main className="p-4">{children}</main>
    </div>
  );
}
