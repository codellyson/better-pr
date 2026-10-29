<script setup>
const site = useRuntimeConfig().public.siteUrl;
useSeoMeta({ ogSiteName: 'Weaver', twitterCard: 'summary_large_image' });
useHead({ titleTemplate: title => (title && title !== 'Weaver' ? `${title} · Weaver` : 'Weaver — a conjurer of African folktales') });
const route = useRoute();
const { me } = useMe();
async function signOut() { await $fetch('/api/auth/signout', { method: 'POST' }); me.value = null; await navigateTo('/'); }
useHead(() => ({ link: [{ rel: 'canonical', href: `${site}${route.path}` }] }));
</script>

<template>
  <UApp>
    <header class="top-bar">
      <NuxtLink to="/" class="brand"><img src="/weaver-mark.png" alt="" aria-hidden="true" width="131" height="256"><strong>Weaver</strong></NuxtLink>
      <nav class="top-nav" aria-label="Main navigation"><span class="tagline">A conjurer of African folktales</span><NuxtLink to="/">Conjure</NuxtLink><NuxtLink to="/tales" :class="{ active: route.path.startsWith('/tales') }">Tales</NuxtLink><template v-if="me"><NuxtLink to="/my-tales">My tales</NuxtLink><button type="button" class="nav-action" :title="me.email" @click="signOut">Sign out</button></template><NuxtLink v-else :to="{ path: '/signin', query: { next: route.path === '/signin' ? undefined : route.path } }">Sign in</NuxtLink></nav>
    </header>
    <NuxtPage />
  </UApp>
</template>
