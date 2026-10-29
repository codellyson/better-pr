<script setup>
const route = useRoute();
const site = useRuntimeConfig().public.siteUrl;
const { data: tale, error } = await useFetch(`/api/tales/${encodeURIComponent(route.params.id)}`);
if (error.value) throw createError({ statusCode: error.value.statusCode || 404, statusMessage: 'That tale has wandered off.', fatal: true });

const cast = computed(() => castOf(tale.value));
const summary = computed(() => (tale.value.paragraphs[0] || '').slice(0, 155));
useSeoMeta({
  title: () => tale.value.title,
  description: () => summary.value,
  ogTitle: () => tale.value.title,
  ogDescription: () => summary.value,
  ogType: 'article',
  ogImage: () => `${site}${PORTRAITS[cast.value[0]]?.src || '/cast/ananse.jpg'}`,
});
useHead(() => ({ script: [{ type: 'application/ld+json', innerHTML: JSON.stringify({ '@context': 'https://schema.org', '@type': 'ShortStory', name: tale.value.title, genre: 'Folktale', inLanguage: 'en', datePublished: new Date(tale.value.created_at).toISOString(), description: summary.value, about: tale.value.tradition }) }] }));

// "Tell it again" reuses the seed the tale was conjured from, when this visitor still has it.
const again = computed(() => ({ path: '/', query: { spark: route.query.spark, tradition: route.query.tradition } }));
</script>

<template>
  <main class="page">
    <article class="tale">
      <div v-if="cast.length" class="tale-cast"><figure v-for="id in cast" :key="id" class="portrait"><img :src="PORTRAITS[id].src" :alt="`Portrait of ${PORTRAITS[id].name}`" width="512" height="512"><figcaption>{{ PORTRAITS[id].name }}</figcaption></figure></div>
      <p class="tale-tradition">{{ tale.tradition }}</p>
      <h1 class="display">{{ tale.title }}</h1>
      <p v-if="tale.opening" class="tale-opening">{{ tale.opening }}</p>
      <p v-for="(paragraph, index) in tale.paragraphs" :key="index" :class="{ 'tale-first': index === 0 }">{{ paragraph }}</p>
      <p class="tale-moral">{{ tale.moral }}</p>
      <div class="button-row"><UButton v-if="route.query.spark || route.query.tradition" color="primary" size="lg" :to="again">Tell it again, differently</UButton><UButton :variant="route.query.spark ? 'soft' : 'solid'" :color="route.query.spark ? 'neutral' : 'primary'" size="lg" to="/">Conjure a new tale</UButton><UButton variant="ghost" color="neutral" size="lg" to="/tales">More tales</UButton></div>
    </article>
  </main>
</template>
