<script setup lang="ts">
import { autoFetchFullFile } from '../../state/auto-fetch-full-file'
</script>

<template>
  <div>
    <UCheckbox v-model="autoFetchFullFile" :label="$t('settings.autoFetchFullFile')" />
    <p class="mt-2 text-sm text-muted">
      {{ $t('settings.autoFetchFullFileHint') }}
    </p>
  </div>
</template>
