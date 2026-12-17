// Writes dist/index.landing.html: the app shell with the landing page already in it, for signed-out visitors.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'

const { render } = await import(new URL('../dist-ssr/prerender.js', import.meta.url))
const shell = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
const empty = '<div id="app" class="isolate"></div>'
if (!shell.includes(empty))
  throw new Error('dist/index.html has no empty #app to fill')
writeFileSync(new URL('../dist/index.landing.html', import.meta.url), shell.replace(empty, `<div id="app" class="isolate" data-landing>${await render()}</div>`))
rmSync(new URL('../dist-ssr', import.meta.url), { recursive: true })
