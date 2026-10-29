<script setup>
useSeoMeta({ title: 'My tales', robots: 'noindex' });
const { me } = useMe();
if (!me.value) await navigateTo('/signin?next=/my-tales');
const { data } = await useFetch('/api/tales', { query: { mine: 1 } });
const tales = computed(() => data.value?.tales || []);
</script>

<template>
  <main class="page">
    <h1 class="display">My tales</h1>
    <p class="library-intro">The tales you have conjured, newest first.</p>
    <p v-if="!tales.length" class="empty">You haven't conjured a tale yet. <NuxtLink to="/" class="text-primary">Conjure your first.</NuxtLink></p>
    <TaleList v-else :tales="tales" />
  </main>
</template>
