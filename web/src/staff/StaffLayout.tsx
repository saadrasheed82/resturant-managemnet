import type { ComponentType, ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useAuth } from './auth';
import { IconCloche, IconDashboard, IconLogout, IconSparkle, IconWallet } from '../icons';
import type { Role } from '../../../shared/enums';

type Screen = { to: string; label: string; Icon: ComponentType<{ size?: number }> };
const ADMIN: Screen = { to: '/admin', label: 'Admin', Icon: IconDashboard };
const CASHIER: Screen = { to: '/cashier', label: 'Cashier', Icon: IconWallet };
const WAITER: Screen = { to: '/waiter', label: 'Waiter', Icon: IconCloche };
const SCREENS: Partial<Record<Role, Screen[]>> = {
  ADMIN: [ADMIN, CASHIER, WAITER],
  CASHIER: [CASHIER, WAITER],
  WAITER: [WAITER],
};

/**
 * Staff screen frame (docs/DESIGN.md, "Staff screens: visual design"): a black rail with the
 * screens this role may open, then a big display headline and the screen itself on a light canvas.
 */
export function StaffLayout({
  title,
  icon,
  lead,
  aside,
  children,
}: {
  title: string;
  /** Icon shown in the white chip after the title. */
  icon?: ReactNode;
  /** Second headline line, e.g. "tables and bills"; the last word gets the lime chip before it. */
  lead?: [string, string];
  /** Right side of the headline row. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { me, logout } = useAuth();
  const links = (me && SCREENS[me.role]) ?? [];
  return (
    <div className="board min-h-screen md:flex md:gap-2 md:p-3 print:block print:bg-white print:p-0">
      <header className="board-rail sticky top-0 z-30 flex items-center gap-2 bg-rail px-3 py-2.5 text-white md:top-3 md:h-[calc(100vh-1.5rem)] md:w-[76px] md:shrink-0 md:flex-col md:rounded-[28px] md:px-0 md:py-4 print:hidden">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 ring-2 ring-white/70"
          aria-hidden
        >
          <IconSparkle size={18} />
        </span>
        <nav
          aria-label="Screens"
          className="flex flex-1 items-center gap-1.5 md:mt-8 md:flex-col md:justify-start"
        >
          {links.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={label}
              title={label}
              className={({ isActive }) =>
                `grid h-11 w-11 place-items-center rounded-2xl transition md:h-14 md:w-14 ${
                  isActive ? 'bg-rail-2 text-zest' : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <Icon size={21} />
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2 md:flex-col md:gap-3">
          <button
            onClick={() => void logout()}
            aria-label="Log out"
            title="Log out"
            className="grid h-11 w-11 place-items-center rounded-2xl text-white/75 hover:bg-white/10 hover:text-white"
          >
            <IconLogout size={20} />
          </button>
          <span
            title={me?.name}
            className="grid h-11 w-11 place-items-center rounded-full bg-zest text-base font-semibold text-ink md:h-12 md:w-12"
            aria-hidden
          >
            {me?.name.slice(0, 1).toUpperCase()}
          </span>
        </div>
      </header>

      <main className="min-w-0 flex-1 px-4 pb-10 pt-6 md:rounded-[32px] md:bg-[#f1f1ee] md:px-7 md:pt-8 print:bg-white print:p-0">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
          <h1 className="board-display text-[2.6rem] sm:text-[3.6rem] xl:text-[4.25rem]">
            <span className="flex flex-wrap items-center gap-x-3">
              {title}
              {icon && (
                <span className="inline-grid h-[0.78em] w-[1.25em] place-items-center rounded-full bg-white text-ink ring-1 ring-black/5">
                  {icon}
                </span>
              )}
            </span>
            {lead && (
              <span className="mt-1 flex flex-wrap items-center gap-x-3 text-[#8b8b84]">
                {lead[0]}
                <span className="inline-grid h-[0.78em] w-[1.25em] place-items-center rounded-full bg-zest text-ink">
                  <IconSparkle size={22} />
                </span>
                <span className="text-ink">{lead[1]}</span>
              </span>
            )}
          </h1>
          <div className="flex items-center gap-2">
            {aside}
            <span className="rounded-full bg-white px-4 py-2.5 text-sm ring-1 ring-black/5">
              <span className="text-muted">Signed in · </span>
              {me?.name}
            </span>
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}
