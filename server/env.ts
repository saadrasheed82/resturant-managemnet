import 'dotenv/config';
import { z } from 'zod';

/** Without DATABASE_URL the app runs on a local PGlite database in this folder (offline dev). */
export const DEFAULT_DATABASE_URL = './data/pglite';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  // postgres://... (Supabase), or a folder path / memory:// for local PGlite (D-14).
  DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),
  BACKUP_DIR: z.string().min(1).default('./data/backups'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  DEMO_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // Login attempts allowed per minute from one IP address. Keep the default in real use.
  LOGIN_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(10),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(overrides: Record<string, string> = {}): Env {
  const parsed = EnvSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    // Fail fast at startup: a half-configured server is worse than one that refuses to start.
    throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.SESSION_SECRET === 'change-me') {
    throw new Error('Set a real SESSION_SECRET in production');
  }
  return parsed.data;
}
