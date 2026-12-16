import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  accountId: '00000000000000000000000000000000',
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
