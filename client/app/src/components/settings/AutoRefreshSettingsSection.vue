<script setup lang="ts">
import { autoRefresh } from '../../state/auto-refresh'

// Same app-wide singleton the stale banner's "auto refresh next time" checkbox writes,
// read and written directly here like `LayoutSettingsSection` does for `layout`.
</script>

<template>
  <div>
    <h3 class="mb-2 text-sm text-default font-medium">
      {{ $t('settings.cached') }}
    </h3>
    <UCheckbox v-model="autoRefresh" :label="$t('settings.autoRefresh')" />
  </div>
</template>
