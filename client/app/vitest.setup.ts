import ui from '@nuxt/ui/vue-plugin'
import { config } from '@vue/test-utils'
import { defineComponent } from 'vue'

// The plugin registers the bundled icons, so tests never reach for an icon server.
config.global.plugins.push(ui)
// `<UApp>` provides the tooltip context in the app; components are mounted without it here.
config.global.stubs = { ...config.global.stubs, Tooltip: defineComponent({ setup: (_, { slots }) => () => slots.default?.() }) }
