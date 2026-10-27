import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  accountId: '00000000000000000000000000000000',
  worker: {
    name: 'weaver-web',
    entrypoint: './cloudflare/worker.js',
    compatibilityDate: '2026-10-26',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['weaver.passalong.dev'],
    workersDev: false,
    previewUrls: false,
    exports: {
      WeaverWorkspace: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      WEAVER_WORKSPACE: bindings.durableObject({ worker: 'weaver-web', exportName: 'WeaverWorkspace' }),
      BASE_URL: bindings.text('https://weaver.passalong.dev'),
      TOKEN_ENCRYPTION_KEY: bindings.secret(),
      FIRST_MEMBER_EMAIL: bindings.secret(),
      // ASSUMES passalong.dev is onboarded to Cloudflare Email Service for sending.
      EMAIL: bindings.sendEmail({ allowedSenderAddresses: ['weaver@passalong.dev'] }),
      EMAIL_FROM: bindings.text('weaver@passalong.dev'),
    },
  },
});
