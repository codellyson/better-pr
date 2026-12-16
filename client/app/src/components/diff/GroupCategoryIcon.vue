<script setup lang="ts">
import type { DiffCategory } from '@pulls.review/core/types'
import { CATEGORY_COLOR_CLASS, CATEGORY_ICON } from './category-icons'

defineProps<{
  category: DiffCategory
}>()
</script>

<template>
  <UIcon :name="CATEGORY_ICON[category]" :class="CATEGORY_COLOR_CLASS[category]" class="shrink-0" :title="$t(`category.${category}`)" />
</template>
