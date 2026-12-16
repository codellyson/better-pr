<script setup>
defineProps({ tales: { type: Array, required: true } });
const when = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
</script>

<template>
  <div class="library">
    <NuxtLink v-for="tale in tales" :key="tale.id" :to="`/tales/${tale.id}`" class="library-item">
      <span v-if="castOf(tale).length" class="plate"><img :src="PORTRAITS[castOf(tale)[0]].src" :alt="`Portrait of ${PORTRAITS[castOf(tale)[0]].name}`" width="58" height="58" loading="lazy"></span>
      <span v-else class="plate blank" aria-hidden="true">{{ tale.title[0] }}</span>
      <span class="entry">
        <span class="entry-line"><h2>{{ tale.title }}</h2><span class="leader" aria-hidden="true"></span><span v-if="peopleOf(tale)" class="people">{{ peopleOf(tale) }}</span></span>
        <span class="entry-meta">{{ tale.tradition }} · told {{ when(tale.created_at) }}</span>
      </span>
    </NuxtLink>
  </div>
</template>
