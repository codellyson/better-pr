<script setup>
defineProps({ tales: { type: Array, required: true } });
const when = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<template>
  <div class="library">
    <NuxtLink v-for="tale in tales" :key="tale.id" :to="`/tales/${tale.id}`" class="library-item">
      <img v-if="castOf(tale).length" :src="PORTRAITS[castOf(tale)[0]].src" :alt="`Portrait of ${PORTRAITS[castOf(tale)[0]].name}`" width="64" height="64" loading="lazy">
      <span v-else class="no-portrait" aria-hidden="true">{{ tale.title[0] }}</span>
      <div><h2>{{ tale.title }}</h2><p>{{ tale.tradition }} · {{ when(tale.created_at) }}</p></div>
    </NuxtLink>
  </div>
</template>
