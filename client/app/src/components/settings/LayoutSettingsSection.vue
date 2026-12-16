<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { layout } from '../../state/layout'
import { wrapLines } from '../../state/wrap-lines'

// Same singleton `DiffsHeader.vue`'s layout toggle used to write through
// `store.ui.setLayout` - a shared app-wide preference, so this section reads
// and writes it directly, like `DarkToggle.vue` does for `isDark`.
const { t } = useI18n()
const layoutOptions = computed(() => [
  { value: 'unified', label: t('settings.unified'), icon: 'i-ph-rows-duotone' },
  { value: 'split', label: t('settings.split'), icon: 'i-ph-columns-duotone' },
])
</script>

<template>
  <div>
    <h3 class="mb-2 text-sm text-default font-medium">
      {{ $t('settings.layout') }}
    </h3>
    <UTabs
      :model-value="layout"
      :items="layoutOptions"
      :content="false"
      size="sm"
      class="w-max"
      @update:model-value="layout = ($event as 'split' | 'unified')"
    />
    <div class="mt-3">
      <UCheckbox v-model="wrapLines" :label="$t('settings.wrapLines')" />
    </div>
  </div>
</template>
