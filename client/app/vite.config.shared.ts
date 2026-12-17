import { fileURLToPath } from 'node:url'
import ui from '@nuxt/ui/vite'

/** `@pulls.review/core/*` resolves to its source entries so the app needs no core build step. */
export const coreAlias = [
  {
    find: /^@pulls\.review\/core\/(.+)$/,
    replacement: `${fileURLToPath(new URL('../core/src/', import.meta.url))}$1.ts`,
  },
]

export const alias = [
  ...coreAlias,
  {
    find: /^(?:shiki|@shikijs\/themes|@pierre\/theme)(?:\/.*)?$/,
    replacement: fileURLToPath(new URL('./src/shiki-noop.ts', import.meta.url)),
  },
]

/**
 * Compile-time feature flags, read as `import.meta.env.PR_*` (typed in `src/types/env.d.ts`).
 * Each is replaced with a literal at build time, so a branch on it is dead-code-eliminated
 * before module discovery - a dynamic `import()` inside a disabled branch is never bundled.
 */
export function features(flags: { llm: boolean, embed: boolean, local?: boolean }) {
  return {
    'import.meta.env.PR_LLM': JSON.stringify(flags.llm),
    'import.meta.env.PR_EMBED': JSON.stringify(flags.embed),
    'import.meta.env.PR_LOCAL': JSON.stringify(flags.local ?? false),
  }
}

/** Nuxt UI with better-pr's yellow and Phosphor icons. Icons are bundled: the CSP blocks icon servers. */
export function nuxtUI() {
  return ui({
    // `state/dark.ts` already owns the `dark` class.
    colorMode: false,
    ui: {
      colors: { primary: 'bolt', neutral: 'neutral' },
      // Filled buttons carry the logo yellow in both modes.
      button: {
        compoundVariants: [
          { color: 'primary', variant: 'solid', class: 'bg-primary-400 text-neutral-900 hover:bg-primary-300 active:bg-primary-300 disabled:bg-primary-400 aria-disabled:bg-primary-400' },
        ],
      },
      tabs: {
        compoundVariants: [
          { color: 'primary', variant: 'pill', class: { indicator: 'bg-primary-400', trigger: 'data-[state=active]:text-neutral-900' } },
        ],
      },
      icons: {
        check: 'i-ph-check-bold',
        chevronDown: 'i-ph-caret-down',
        chevronUp: 'i-ph-caret-up',
        chevronLeft: 'i-ph-caret-left',
        chevronRight: 'i-ph-caret-right',
        close: 'i-ph-x',
        external: 'i-ph-arrow-up-right',
        loading: 'i-ph-spinner-duotone',
        minus: 'i-ph-minus-bold',
        search: 'i-ph-magnifying-glass',
      },
    },
    icon: { clientBundle: { scan: { globInclude: ['src/**/*.{vue,ts}'], globExclude: ['**/*.test.ts'] } } },
    theme: { colors: ['primary', 'neutral', 'success', 'info', 'warning', 'error'] },
  })
}
