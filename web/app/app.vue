<script setup>
const site = useRuntimeConfig().public.siteUrl;
useSeoMeta({ ogSiteName: 'Weaver', twitterCard: 'summary_large_image' });
useHead({ titleTemplate: title => (title && title !== 'Weaver' ? `${title} · Weaver` : 'Weaver — a conjurer of African folktales') });
const route = useRoute();
useHead(() => ({ link: [{ rel: 'canonical', href: `${site}${route.path}` }] }));
</script>

<template>
  <UApp>
    <header class="top-bar">
      <NuxtLink to="/" class="brand"><img src="/weaver-mark.png" alt="" aria-hidden="true" width="131" height="256"><strong>Weaver</strong></NuxtLink>
      <nav class="top-nav" aria-label="Main navigation"><span class="tagline">A conjurer of African folktales</span><NuxtLink to="/">Conjure</NuxtLink><NuxtLink to="/tales" :class="{ active: route.path.startsWith('/tales') }">Tales</NuxtLink></nav>
    </header>
    <NuxtPage />
  </UApp>
</template>
