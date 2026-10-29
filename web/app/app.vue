<script setup>
const site = useRuntimeConfig().public.siteUrl;
useSeoMeta({ ogSiteName: 'Weaver', twitterCard: 'summary_large_image' });
useHead({ titleTemplate: title => (title && title !== 'Weaver' ? `${title} · Weaver` : 'Weaver — folktales from the fireside') });
const route = useRoute();
const { me } = useMe();
async function signOut() { await $fetch('/api/auth/signout', { method: 'POST' }); me.value = null; await navigateTo('/'); }
useHead(() => ({ link: [{ rel: 'canonical', href: `${site}${route.path}` }] }));
</script>

<template>
  <UApp>
    <header class="top-bar">
      <NuxtLink to="/" class="brand"><img src="/weaver-mark.png" alt="" aria-hidden="true" width="131" height="256"><span class="brand-name"><strong>Weaver</strong><span class="tagline">Folktales from the fireside</span></span></NuxtLink>
      <nav class="top-nav" aria-label="Main navigation"><NuxtLink to="/" :class="{ active: route.path.startsWith('/tales') }">Tales</NuxtLink><NuxtLink v-if="me?.owner" to="/conjure">Conjure</NuxtLink><template v-if="me"><NuxtLink to="/bookmarks">Bookmarks</NuxtLink><button type="button" class="nav-action" :title="me.email" @click="signOut">Sign out</button></template><NuxtLink v-else :to="{ path: '/signin', query: { next: route.path === '/signin' ? undefined : route.path } }">Sign in</NuxtLink></nav>
    </header>
    <NuxtPage />
  </UApp>
</template>
