<script setup lang="ts">
import type { DiffsStore } from '../../stores/types'
import { computed, ref } from 'vue'
import ShareResultModal from './ShareResultModal.vue'

const props = defineProps<{
  store: DiffsStore
  document?: Document | ShadowRoot
}>()

// Only rendered when `store.shared` is set - `DiffsHeader` gates on it.
const shared = computed(() => props.store.shared!)
const confirmOpen = ref(false)
</script>

<template>
  <UButton
    class="shrink-0 text-xs"
    color="neutral" variant="ghost"
    :disabled="shared.isSharing || !shared.canShare"
    :title="$t(shared.canShare ? 'share.tooltip' : 'share.needsToken')"
    :loading="shared.isSharing"
    icon="i-ph-share-network-duotone"
    @click="confirmOpen = true"
  >
    {{ $t(shared.isSharing ? 'share.sharing' : shared.ownComment ? 'share.updateButton' : 'share.button') }}
  </UButton>
  <span v-if="shared.error && !confirmOpen" class="max-w-80 self-center truncate text-xs text-red-500" :title="$t('share.failed', { message: shared.error.message })">{{ $t('share.failed', { message: shared.error.message }) }}</span>

  <ShareResultModal v-model:open="confirmOpen" :store="store" :document="document" />
</template>
