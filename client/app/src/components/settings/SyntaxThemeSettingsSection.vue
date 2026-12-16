<script setup lang="ts">
import type { ColorScheme, SyntaxThemeOption } from '../../state/syntax-theme'
import { setSyntaxTheme, syntaxTheme, syntaxThemeOptions } from '../../state/syntax-theme'

// Collection names are proper names, so they stay untranslated.
const COLLECTION_LABELS: Record<string, string> = { pierre: 'Pierre', shiki: 'Shiki' }

interface ThemeItem { type?: 'label', label: string, value?: string }

function groupByCollection(options: SyntaxThemeOption[]): ThemeItem[][] {
  const groups = new Map<string, SyntaxThemeOption[]>()
  for (const option of options)
    groups.set(option.collection, [...groups.get(option.collection) ?? [], option])
  return [...groups].map(([collection, options]) => [
    { type: 'label', label: COLLECTION_LABELS[collection] ?? collection },
    ...options.map(({ value, label }) => ({ value, label })),
  ])
}

const schemes = (['light', 'dark'] as const satisfies ColorScheme[]).map(scheme => ({
  scheme,
  icon: scheme === 'light' ? 'i-ph-sun-duotone' : 'i-ph-moon-duotone',
  groups: groupByCollection(syntaxThemeOptions(scheme)),
}))
</script>

<template>
  <div>
    <h3 class="mb-2 text-sm text-default font-medium">
      {{ $t('settings.syntaxTheme.label') }}
    </h3>
    <div class="grid gap-2 sm:grid-cols-2">
      <label v-for="{ scheme, icon, groups } in schemes" :key="scheme" class="flex flex-col gap-1">
        <span class="flex items-center gap-1.5 text-xs opacity-65">
          <UIcon :name="icon" />
          {{ $t(`settings.syntaxTheme.${scheme}`) }}
        </span>
        <USelectMenu
          :model-value="syntaxTheme[scheme]"
          :items="groups"
          value-key="value"
          :search-input="{ placeholder: 'Search themes' }"
          class="w-full"
          @update:model-value="setSyntaxTheme(scheme, $event as string)"
        />
      </label>
    </div>
  </div>
</template>
