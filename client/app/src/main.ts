import ui from '@nuxt/ui/vue-plugin'
import { createApp } from 'vue'
import { installAppContext } from './app-context'
import App from './App.vue'
import { i18n } from './i18n'
import { router } from './router'
import { openLinksOutside } from './weaver/desktop'
import './styles'

const app = createApp(App).use(i18n)
installAppContext(app)
app.use(router).use(ui).mount('#app')
openLinksOutside()
