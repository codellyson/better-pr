import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { bindings, defineConfig, exports } from 'cf/config';

// Without it the CLI could pick another account to deploy to.
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || (existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')).CLOUDFLARE_ACCOUNT_ID : undefined);
if (!accountId) throw new Error('Set CLOUDFLARE_ACCOUNT_ID in web/.env first.');

export default defineConfig({
  accountId,
  worker: {
    name: 'better-pr',
    entrypoint: './cloudflare/worker.js',
    compatibilityDate: '2026-10-26',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['better-pr.kreativekorna.com'],
    workersDev: false,
    previewUrls: false,
    exports: {
      BetterPrWorkspace: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      BETTER_PR_WORKSPACE: bindings.durableObject({ worker: 'better-pr', exportName: 'BetterPrWorkspace' }),
      BASE_URL: bindings.text('https://better-pr.kreativekorna.com'),
      TOKEN_ENCRYPTION_KEY: bindings.secret(),
    },
  },
});
