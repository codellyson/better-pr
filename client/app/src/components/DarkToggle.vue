<script setup lang="ts">
import { watchEffect } from 'vue'
import { isDark } from '../state/dark'
import IconButton from './IconButton.vue'

// The title bar follows the app's own setting, which can differ from the system's.
watchEffect(() => {
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
    meta.content = isDark.value ? '#111111' : '#ffffff'
})
</script>

<template>
  <IconButton
    :icon="isDark ? 'i-ph-moon-duotone' : 'i-ph-sun-duotone'"
    :label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
    @click="isDark = !isDark"
  />
</template>
