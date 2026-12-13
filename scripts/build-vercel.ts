// Packages the app for Vercel (D-15) in its Build Output API format, .vercel/output/:
//   static/                      the built web app (dist/web), served from Vercel's CDN
//   functions/api/index.func/    the Fastify server bundled into one Node.js function
//   config.json                  routing, security headers, daily backup cron
// Run after `vite build` (see the vercel-build script in package.json).
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { loadEnv } from '../server/env.js';
import { openDb } from '../server/db/client.js';
import { buildApp } from '../server/app.js';
import { silentNotifier } from '../server/realtime.js';

const OUT = '.vercel/output';
const FUNC = `${OUT}/functions/api/index.func`;
/** Mumbai: next to the Supabase database (ap-south-1), so each query is a short trip. */
const REGION = process.env.VERCEL_FUNCTION_REGION ?? 'bom1';

if (!existsSync('dist/web/index.html')) throw new Error('Run `vite build` first.');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(FUNC, { recursive: true });

// 1. Static files.
cpSync('dist/web', `${OUT}/static`, { recursive: true });

// 2. The function. ESM bundle; `require` is provided for the CommonJS packages inside it.
await build({
  entryPoints: ['server/vercel.ts'],
  outfile: `${FUNC}/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: 'linked',
  // PGlite is only for tests and offline dev; the function always uses the Supabase URL. The
  // function folder has no node_modules, so PGlite must not be imported at all: esbuild inlines
  // client.ts's dynamic import('./pglite.js') and would hoist PGlite's imports to the top of the
  // bundle, crashing the function at load. Swap that module for a stub that throws if ever used.
  plugins: [
    {
      name: 'no-pglite',
      setup(b) {
        b.onResolve({ filter: /^\.\/pglite\.js$/ }, () => ({ path: 'pglite-stub', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents:
            "export async function openPglite() { throw new Error('DATABASE_URL must be a postgres:// URL on Vercel'); }",
          loader: 'js',
        }));
      },
    },
  ],
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'warning',
});
writeFileSync(
  `${FUNC}/.vc-config.json`,
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      maxDuration: 30,
      regions: [REGION],
    },
    null,
    2,
  ),
);

// 3. The pages get the same security headers as the API (helmet), read from a throwaway app so the
// two never drift apart. The CSP includes the Supabase Realtime host when SUPABASE_URL is set.
const env = loadEnv({
  NODE_ENV: 'production',
  SESSION_SECRET: 'build-only-not-a-real-secret',
  DATABASE_URL: 'memory://',
});
const db = await openDb('memory://', { migrate: false });
const app = await buildApp(env, db, { notifier: silentNotifier });
const res = await app.inject({ method: 'GET', url: '/api/health' });
await app.close();
const SECURITY = [
  'content-security-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'origin-agent-cluster',
  'referrer-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-dns-prefetch-control',
  'x-download-options',
  'x-frame-options',
  'x-permitted-cross-domain-policies',
  'x-xss-protection',
];
const headers = Object.fromEntries(
  SECURITY.filter((h) => res.headers[h] !== undefined).map((h) => [h, String(res.headers[h])]),
);

writeFileSync(
  `${OUT}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: '^/assets/(.*)$',
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
          continue: true,
        },
        { src: '^/api(?:/.*)?$', dest: '/api/index' },
        { src: '^/(.*)$', headers, continue: true },
        { handle: 'filesystem' },
        // Client-side routes (/t/<token>, /cashier, ...) load the single-page app.
        { src: '^/(.*)$', dest: '/index.html' },
      ],
      // Daily backup at 04:30 Karachi time (23:30 UTC); Vercel sends CRON_SECRET as a Bearer token.
      crons: [{ path: '/api/cron/backup', schedule: '30 23 * * *' }],
    },
    null,
    2,
  ),
);
console.log(`Vercel output ready in ${OUT} (function region ${REGION}).`);
