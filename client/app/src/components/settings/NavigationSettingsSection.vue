<script setup lang="ts">
import { smoothScroll } from '../../state/smooth-scroll'

// An app-wide singleton, read and written directly here like `LayoutSettingsSection` does for `layout`.
</script>

<template>
  <div>
    <h3 class="mb-2 text-sm text-default font-medium">
      {{ $t('settings.navigation') }}
    </h3>
    <UCheckbox v-model="smoothScroll" :label="$t('settings.smoothScroll')" />
  </div>
</template>
