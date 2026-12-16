<script setup lang="ts">
import { watchEffect } from 'vue'
import { isDark } from '../state/dark'
import IconButton from './IconButton.vue'

// A dedicated meta tag (unconditional, unlike index.html's static prefers-color-scheme
// pair) that mirrors the app's actual dark-mode state.
const themeColorMeta = document.head.appendChild(document.createElement('meta'))
themeColorMeta.name = 'theme-color'
watchEffect(() => {
  themeColorMeta.content = isDark.value ? '#222222' : '#ffffff'
})
</script>

<template>
  <IconButton
    :icon="isDark ? 'i-ph-moon-duotone' : 'i-ph-sun-duotone'"
    :label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
    @click="isDark = !isDark"
  />
</template>
