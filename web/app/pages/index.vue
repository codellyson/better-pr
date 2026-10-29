<script setup>
const SPARKS = [
  { label: 'Ìjàpá the tortoise', spark: 'Ìjàpá the tortoise and his endless tricks', tradition: 'Yoruba' },
  { label: 'Kwaku Ananse', spark: 'Kwaku Ananse the spider outwitting someone bigger', tradition: 'Akan' },
  { label: 'Mbe the tortoise', spark: 'Mbe the tortoise at a feast in the sky', tradition: 'Igbo' },
  { label: 'Sungura the hare', spark: 'Sungura the clever hare', tradition: 'Swahili' },
];

useSeoMeta({
  title: 'Weaver',
  description: "Give Weaver a seed — a creature, a lesson, a place — and it spins an original folktale in the way of Africa's fireside storytellers.",
  ogImage: `${useRuntimeConfig().public.siteUrl}/cast/ananse.jpg`,
});

const { data: info } = await useFetch('/api/traditions');
const { me } = useMe();
const spark = ref(''), tradition = ref('any'), conjuring = ref(false), notice = ref('');
const route = useRoute();
// "Tell it again" on a tale page sends its seed back here.
if (typeof route.query.spark === 'string') spark.value = route.query.spark.slice(0, 200);
if (typeof route.query.tradition === 'string') tradition.value = route.query.tradition;

async function conjure() {
  if (conjuring.value) return;
  conjuring.value = true; notice.value = '';
  try {
    const { id } = await $fetch('/api/conjure', { method: 'POST', body: { spark: spark.value, tradition: tradition.value === 'any' ? null : tradition.value } });
    await navigateTo({ path: `/tales/${id}`, query: { spark: spark.value || undefined, tradition: tradition.value === 'any' ? undefined : tradition.value } });
  } catch (e) { notice.value = e.data?.statusMessage || e.statusMessage || 'The tale slipped away. Try again.'; conjuring.value = false; }
}
function useSpark(item) {
  spark.value = item.spark; tradition.value = item.tradition;
  if (me.value) conjure(); else navigateTo({ path: '/signin', query: { next: `/?spark=${encodeURIComponent(item.spark)}&tradition=${item.tradition}` } });
}
</script>

<template>
  <main class="page">
    <UAlert v-if="info && !info.ready" color="warning" title="The conjurer is resting" description="Tales can't be told until an Anthropic API key is set." class="top-gap" />
    <UAlert v-if="notice" color="error" title="The tale slipped away" :description="notice" class="top-gap" />
    <section class="conjure">
      <img class="conjure-mark" src="/weaver-mark.png" alt="" aria-hidden="true" width="131" height="256">
      <h1 class="display">What tale shall we conjure tonight?</h1>
      <p class="lede">Give Weaver a seed — a creature, a lesson, a place — and it spins a folktale in the way of Africa's fireside storytellers.</p>
      <form class="conjure-form" @submit.prevent="conjure"><label for="spark">The seed of the tale</label><UTextarea id="spark" v-model="spark" :rows="2" :maxlength="200" placeholder="Why the hare has long ears… a boy who would not share… or leave it blank to be surprised" class="w-full" autoresize /><div class="conjure-row"><USelect v-model="tradition" :items="[{ label: 'Any tradition', value: 'any' }, ...(info?.traditions || []).map(t => ({ label: t, value: t }))]" aria-label="Storytelling tradition" class="tradition-select" /><UButton v-if="me" type="submit" color="primary" size="lg" :loading="conjuring" :disabled="info && !info.ready">{{ conjuring ? 'Conjuring…' : 'Conjure a tale' }}</UButton><UButton v-else color="primary" size="lg" :to="{ path: '/signin', query: { next: '/' } }">Sign in to conjure</UButton></div></form>
      <div class="sparks"><span class="muted">Or call on a trickster</span><div class="spark-list"><UButton v-for="item in SPARKS" :key="item.label" variant="soft" color="neutral" :disabled="conjuring || (info && !info.ready)" @click="useSpark(item)">{{ item.label }} <span class="muted">· {{ item.tradition }}</span></UButton></div></div>
      <p v-if="conjuring" class="helper top-gap" role="status">Weaver is gathering the threads of your tale. This can take half a minute.</p>
    </section>
  </main>
</template>
