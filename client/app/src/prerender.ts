import ui from '@nuxt/ui/vue-plugin'
import { createSSRApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { renderToString } from 'vue/server-renderer'
import LandingPage from './better-pr/LandingPage.vue'
import { session } from './better-pr/session'

/** The landing page as HTML, so crawlers and link previews read it without running the app. */
export async function render() {
  // The live server offers both; a server with one gets its real buttons once the app loads.
  session.value = { signedIn: false, providers: ['github', 'gitlab'] }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: LandingPage }] })
  const app = createSSRApp(LandingPage).use(router).use(ui)
  await router.push('/')
  return renderToString(app)
}
