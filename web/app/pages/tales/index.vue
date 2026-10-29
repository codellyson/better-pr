<script setup>
useSeoMeta({
  title: 'Tales',
  description: 'Every folktale Weaver has conjured: Ìjàpá, Ananse, Mbe, Sungura and more, told in the way of Africa’s fireside storytellers.',
  ogImage: `${useRuntimeConfig().public.siteUrl}/cast/ijapa.jpg`,
});
const { data } = await useFetch('/api/tales');
const tales = computed(() => data.value?.tales || []);
</script>

<template>
  <main class="page">
    <h1 class="display">Tales by the fire</h1>
    <p class="library-intro">Every tale Weaver has conjured, newest first.</p>
    <p v-if="!tales.length" class="empty">No tales yet. <NuxtLink to="/" class="text-primary">Conjure the first one.</NuxtLink></p>
    <TaleList v-else :tales="tales" />
  </main>
</template>
