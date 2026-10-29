<script setup>
useSeoMeta({ title: 'Bookmarks', robots: 'noindex' });
const { me } = useMe();
if (!me.value) await navigateTo('/signin?next=/bookmarks');
const { data } = await useFetch('/api/bookmarks');
const tales = computed(() => data.value?.tales || []);
</script>

<template>
  <main class="page">
    <h1 class="display">Bookmarks</h1>
    <p class="library-intro">Tales you have kept to read again, most recent first.</p>
    <p v-if="!tales.length" class="empty">No bookmarks yet. Open a tale and choose Bookmark. <NuxtLink to="/" class="text-primary">Browse the tales.</NuxtLink></p>
    <TaleList v-else :tales="tales" />
  </main>
</template>
