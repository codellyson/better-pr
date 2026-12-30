import { createRouter, createWebHashHistory } from 'vue-router'
import { refFromRoute, REQUEST_PATH } from './source-routes'

// Hash routes: the web server, the Worker and the Tauri bundle all serve one index.html without rewrites.
export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/', component: () => import('./better-pr/InboxPage.vue') },
    { path: REQUEST_PATH, component: () => import('./better-pr/ReviewPage.vue'), props: route => ({ sourceRef: refFromRoute(route) }) },
    { path: '/new', component: () => import('./better-pr/NewRequestPage.vue') },
    { path: '/pipelines', component: () => import('./better-pr/PipelinesPage.vue') },
    { path: '/activity', component: () => import('./better-pr/ActivityPage.vue') },
    { path: '/workspace', component: () => import('./better-pr/WorkspacePage.vue') },
    { path: '/:rest(.*)', redirect: '/' },
  ],
})
