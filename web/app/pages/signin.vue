<script setup>
useSeoMeta({ title: 'Sign in', robots: 'noindex' });
const route = useRoute();
const { refresh } = useMe();
const email = ref(''), code = ref(''), sent = ref(false), busy = ref(false), notice = ref('');
const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/';

async function call(path, body) {
  busy.value = true; notice.value = '';
  try { return await $fetch(path, { method: 'POST', body }); }
  catch (e) { notice.value = e.data?.statusMessage || e.statusMessage || 'Something went wrong. Try again.'; return null; }
  finally { busy.value = false; }
}
async function requestCode() { if (await call('/api/auth/email', { email: email.value })) { sent.value = true; code.value = ''; } }
async function finish(body) { if (await call('/api/auth/verify', body)) { await refresh(); await navigateTo(next); } }

// The emailed link carries its token in the hash, so mail scanners that prefetch links can't use it up.
onMounted(() => {
  const token = new URLSearchParams(location.hash.slice(1)).get('t');
  if (token) { history.replaceState(null, '', location.pathname + location.search); finish({ token }); }
});
</script>

<template>
  <main class="page signin">
    <h1 class="display">Sit by the fire</h1>
    <p class="lede">{{ sent ? `If ${email} is right, a sign-in link and a six-digit code are on their way. They expire in 15 minutes.` : 'Sign in with your email to conjure tales and keep the ones you make. Reading is open to everyone.' }}</p>
    <form v-if="!sent" class="conjure-form" @submit.prevent="requestCode"><label for="email">Email</label><UInput id="email" v-model="email" type="email" autocomplete="email" placeholder="you@example.com" size="lg" class="w-full" required /><div class="button-row"><UButton type="submit" color="primary" size="lg" :loading="busy">Email me a sign-in link</UButton></div></form>
    <form v-else class="conjure-form" @submit.prevent="finish({ email, code })"><label for="code">Six-digit code</label><UInput id="code" v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" size="lg" class="w-full" required /><div class="button-row"><UButton type="submit" color="primary" size="lg" :loading="busy">Sign in</UButton><UButton variant="ghost" color="neutral" size="lg" :disabled="busy" @click="sent = false">Use a different email</UButton></div><p class="helper">Opened the email on this device? The link signs you in directly.</p></form>
    <UAlert v-if="notice" color="error" title="Sign-in needs attention" :description="notice" class="top-gap" />
  </main>
</template>
