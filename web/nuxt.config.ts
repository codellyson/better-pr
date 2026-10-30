export default defineNuxtConfig({
  compatibilityDate: '2026-10-26',
  modules: ['@nuxt/ui'],
  css: ['~/assets/main.css'],
  // Fonts ship from Fontsource; nothing is fetched from Google at build or run time.
  fonts: { providers: { google: false, googleicons: false, bunny: false, fontshare: false, fontsource: false } },
  // One paper theme; no light/dark switching.
  ui: { fonts: false, colorMode: false },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [{ rel: 'icon', type: 'image/png', href: '/weaver-mark.png' }],
      meta: [{ name: 'theme-color', content: '#f2e7cf' }],
    },
  },
  runtimeConfig: {
    // Set at runtime from NUXT_ANTHROPIC_API_KEY; never baked into the build.
    anthropicApiKey: '',
    // Only this address may conjure; from NUXT_OWNER_EMAIL.
    ownerEmail: '',
    public: { siteUrl: 'https://weaver.kreativekorna.com' },
  },
  // The library moved to the home page.
  routeRules: { '/tales': { redirect: { to: '/', statusCode: 301 } } },
  nitro: {
    preset: 'cloudflare_module',
    cloudflare: { deployConfig: true, nodeCompat: true },
  },
})
