<script setup>
useSeoMeta({
  title: 'Weaver',
  description: 'Original African folktales told in the way of the fireside storytellers: Ìjàpá, Kwaku Ananse, Mbe, Sungura and more.',
  ogImage: `${useRuntimeConfig().public.siteUrl}/cast/ijapa.jpg`,
});
const { me } = useMe();
const { data } = await useFetch('/api/tales');
const tales = computed(() => data.value?.tales || []);
const year = new Date().getFullYear();
</script>

<template>
  <main class="page">
    <section class="title-page" aria-labelledby="title">
      <Weave />
      <img class="title-mark" src="/weaver-mark.png" alt="" aria-hidden="true" width="131" height="256">
      <h1 id="title" class="title-name">Weaver</h1>
      <p class="title-sub">Folktales from the fireside</p>
      <p class="title-blurb">Being a gathering of tales in the manner of the Yoruba, Akan, Igbo, Swahili and other tellers, with the tortoise, the spider and the hare as ever up to their tricks.</p>
      <Weave />
      <p class="imprint">Newly told · {{ year }}</p>
    </section>

    <section class="contents" aria-labelledby="contents">
      <h2 id="contents" class="contents-head">Contents</h2>
      <p class="contents-note">{{ tales.length ? `${tales.length} ${tales.length === 1 ? 'tale' : 'tales'}, the newest first` : 'Awaiting the first tale' }}</p>
      <p v-if="!tales.length" class="empty">The fire is lit, but no tales have been told yet.</p>
      <TaleList v-else :tales="tales" />
    </section>

    <footer class="colophon">
      <Weave />
      <p v-if="me">Keep the tales you love with <NuxtLink to="/bookmarks" class="text-primary underline underline-offset-4">your bookmarks</NuxtLink>.</p>
      <p v-else><NuxtLink to="/signin" class="text-primary underline underline-offset-4">Sign in</NuxtLink> to bookmark the tales you love.</p>
    </footer>
  </main>
</template>
