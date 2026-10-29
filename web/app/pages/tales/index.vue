<script setup>
useSeoMeta({
  title: 'Tales',
  description: 'Every folktale Weaver has conjured: Ìjàpá, Ananse, Mbe, Sungura and more, told in the way of Africa’s fireside storytellers.',
  ogImage: `${useRuntimeConfig().public.siteUrl}/cast/ijapa.jpg`,
});
const { data } = await useFetch('/api/tales');
const tales = computed(() => data.value?.tales || []);
const when = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<template>
  <main class="page">
    <h1 class="display">Tales by the fire</h1>
    <p class="library-intro">Every tale Weaver has conjured, newest first.</p>
    <p v-if="!tales.length" class="empty">No tales yet. <NuxtLink to="/" class="text-primary">Conjure the first one.</NuxtLink></p>
    <div v-else class="library">
      <NuxtLink v-for="tale in tales" :key="tale.id" :to="`/tales/${tale.id}`" class="library-item">
        <img v-if="castOf(tale).length" :src="PORTRAITS[castOf(tale)[0]].src" :alt="`Portrait of ${PORTRAITS[castOf(tale)[0]].name}`" width="64" height="64" loading="lazy">
        <span v-else class="no-portrait" aria-hidden="true">{{ tale.title[0] }}</span>
        <div><h2>{{ tale.title }}</h2><p>{{ tale.tradition }} · {{ when(tale.created_at) }}</p></div>
      </NuxtLink>
    </div>
  </main>
</template>
