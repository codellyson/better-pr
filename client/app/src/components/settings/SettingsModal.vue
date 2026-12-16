<script setup lang="ts">
import DiffCredit from '../../better-pr/DiffCredit.vue'
import AppModal from '../AppModal.vue'
import AutoFetchFullFileSettingsSection from './AutoFetchFullFileSettingsSection.vue'
import AutoRefreshSettingsSection from './AutoRefreshSettingsSection.vue'
import LayoutSettingsSection from './LayoutSettingsSection.vue'
import NavigationSettingsSection from './NavigationSettingsSection.vue'
import SyntaxThemeSettingsSection from './SyntaxThemeSettingsSection.vue'

defineProps<{
  open: boolean
  document?: Document | ShadowRoot
}>()

defineEmits<{
  'update:open': [open: boolean]
}>()
</script>

<template>
  <AppModal
    :title="$t('common.settings')"
    :open="open"
    body-class="flex flex-col gap-4"
    @update:open="$emit('update:open', $event)"
  >
    <LayoutSettingsSection />
    <SyntaxThemeSettingsSection />
    <div class="border-t border-default" />
    <AutoRefreshSettingsSection />
    <NavigationSettingsSection />
    <AutoFetchFullFileSettingsSection />
    <DiffCredit />
  </AppModal>
</template>
