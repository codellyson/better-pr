import Vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { alias, features, nuxtUI } from './vite.config.shared'

export default defineConfig({
  plugins: [
    Vue(),
    nuxtUI(),
  ],
  resolve: {
    alias,
  },
  server: { proxy: { '/api': 'http://127.0.0.1:3334', '/auth': 'http://127.0.0.1:3334' } },
  define: features({ llm: false, embed: false }),
})
