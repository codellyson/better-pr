<script setup lang="ts">
import { fileIcon, folderIcon } from './file-icon'

defineProps<{ path: string, directory?: boolean }>()
</script>

<template>
  <!-- These icons are drawn for dark surfaces; light mode flips them to stay legible. -->
  <UIcon
    :name="directory ? folderIcon(path) : fileIcon(path)" mode="svg"
    class="shrink-0 brightness-80 hue-rotate-180 invert dark:brightness-100 dark:hue-rotate-0 dark:invert-0"
  />
</template>
