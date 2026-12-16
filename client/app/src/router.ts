import { createRouter, createWebHashHistory } from 'vue-router'
import { refFromRoute, REQUEST_PATH } from './source-routes'

// Hash routes: the web server, the Worker and the Tauri bundle all serve one index.html without rewrites.
export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/', component: () => import('./weaver/InboxPage.vue') },
    { path: REQUEST_PATH, component: () => import('./weaver/ReviewPage.vue'), props: route => ({ sourceRef: refFromRoute(route) }) },
    { path: '/activity', component: () => import('./weaver/ActivityPage.vue') },
    { path: '/workspace', component: () => import('./weaver/WorkspacePage.vue') },
    { path: '/:rest(.*)', redirect: '/' },
  ],
})
