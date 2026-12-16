import ui from '@nuxt/ui/vue-plugin'
import { createApp } from 'vue'
import { installAppContext } from './app-context'
import App from './App.vue'
import { i18n } from './i18n'
import { router } from './router'
import { listenForSignIn } from './better-pr/connect'
import { openLinksOutside } from './better-pr/desktop'
import './styles'

const app = createApp(App).use(i18n)
installAppContext(app)
listenForSignIn()
app.use(router).use(ui).mount('#app')
openLinksOutside()
