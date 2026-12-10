// Request/response shapes for staff login, shared by server and web app.
import { z } from 'zod';
import type { Role } from './enums.js';

export const LoginBody = z.object({
  username: z.string().trim().toLowerCase().min(1).max(50),
  password: z.string().min(1).max(200),
});

export const DemoLoginBody = z.object({ username: z.string().trim().toLowerCase().min(1).max(50) });

export type Me = { id: number; name: string; username: string; role: Role; stationId: number | null };

export type LoginOptions = {
  restaurantName: string;
  demoMode: boolean;
  /** Only filled in demo mode: one button per account. */
  demoAccounts: { username: string; name: string; role: Role }[];
};

/** Where each role lands after logging in. */
export const HOME_BY_ROLE: Record<Role, string> = {
  WAITER: '/waiter',
  STATION: '/station',
  CASHIER: '/cashier',
  ADMIN: '/admin',
};
