import type { DiffCategory } from '@pulls.review/core/types'

export const CATEGORY_ICON: Record<DiffCategory, string> = {
  ui: 'i-ph-compass-tool-duotone',
  api: 'i-ph-plugs-connected-duotone',
  core: 'i-ph-code-duotone',
  data: 'i-ph-database-duotone',
  cli: 'i-ph-terminal-duotone',
  security: 'i-ph-shield-check-duotone',
  tests: 'i-ph-flask-duotone',
  docs: 'i-ph-book-open-duotone',
  examples: 'i-ph-play-circle-duotone',
  deps: 'i-ph-package-duotone',
  build: 'i-ph-hammer-duotone',
  scripts: 'i-ph-wrench-duotone',
  config: 'i-ph-sliders-horizontal-duotone',
  i18n: 'i-ph-translate-duotone',
  assets: 'i-ph-image-duotone',
  other: 'i-ph-dots-three-circle-duotone',
}

/** One distinct hue per category so groups can be told apart at a glance. */
export const CATEGORY_COLOR_CLASS: Record<DiffCategory, string> = {
  ui: 'text-pink-800 dark:text-pink-300',
  api: 'text-blue-800 dark:text-blue-300',
  core: 'text-violet-800 dark:text-violet-300',
  data: 'text-amber-800 dark:text-amber-300',
  cli: 'text-lime-800 dark:text-lime-300',
  security: 'text-red-800 dark:text-red-300',
  tests: 'text-green-800 dark:text-green-300',
  docs: 'text-sky-800 dark:text-sky-300',
  examples: 'text-cyan-800 dark:text-cyan-300',
  deps: 'text-orange-800 dark:text-orange-300',
  build: 'text-yellow-800 dark:text-yellow-300',
  scripts: 'text-emerald-800 dark:text-emerald-300',
  config: 'text-teal-800 dark:text-teal-300',
  i18n: 'text-indigo-800 dark:text-indigo-300',
  assets: 'text-fuchsia-800 dark:text-fuchsia-300',
  other: 'text-neutral-800 dark:text-neutral-300',
}
