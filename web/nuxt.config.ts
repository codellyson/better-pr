export default defineNuxtConfig({
  compatibilityDate: '2026-10-26',
  modules: ['@nuxt/ui'],
  css: ['~/assets/main.css'],
  // Fonts ship from Fontsource; nothing is fetched from Google at build or run time.
  fonts: { providers: { google: false, googleicons: false, bunny: false, fontshare: false, fontsource: false } },
  ui: { fonts: false },
  colorMode: { preference: 'dark', fallback: 'dark' },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [{ rel: 'icon', type: 'image/png', href: '/weaver-mark.png' }],
      meta: [{ name: 'theme-color', content: '#171916' }],
    },
  },
  runtimeConfig: {
    // Set at runtime from NUXT_ANTHROPIC_API_KEY; never baked into the build.
    anthropicApiKey: '',
    public: { siteUrl: 'https://weaver.passalong.dev' },
  },
  nitro: {
    preset: 'cloudflare_module',
    cloudflare: { deployConfig: true, nodeCompat: true },
  },
})
