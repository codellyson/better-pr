<script setup lang="ts">
defineProps<{
  title: string
  description?: string
  bodyClass?: string
}>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <UModal v-model:open="open" :title="title" :description="description" :ui="{ content: 'max-w-3xl', body: bodyClass }">
    <template #body>
      <slot />
    </template>
    <template v-if="$slots.footer" #footer>
      <div class="flex w-full justify-end gap-2">
        <slot name="footer" />
      </div>
    </template>
  </UModal>
</template>
