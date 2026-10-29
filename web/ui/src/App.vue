<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import weaverMark from './assets/weaver-mark.png';

const boot = ref(null), notice = ref('');
const currentRoute = () => { try { return decodeURIComponent(location.hash.slice(1)) || 'workspace'; } catch { return 'workspace'; } };
const busy = ref(false), refreshing = ref(false), route = ref(currentRoute());
const inviteEmail = ref(''), invitedEmail = ref('');
const signInEmail = ref(''), signInCode = ref(''), codeSent = ref(false);

async function call(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.method && options.method !== 'GET' ? { 'X-CSRF-Token': boot.value?.csrf || '' } : {}), ...options.headers };
  const res = await fetch(path, { credentials: 'same-origin', ...options, headers }), data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
async function act(work) { if (busy.value) return; busy.value = true; notice.value = ''; try { await work(); } catch (e) { notice.value = e.message; } finally { busy.value = false; } }
async function refresh() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    if (route.value.startsWith('verify/')) {
      // The emailed link carries its token in the hash, so mail scanners that prefetch links can't use it up.
      const token = route.value.slice(7);
      history.replaceState(null, '', '#workspace'); route.value = 'workspace';
      await call('/auth/verify', { method: 'POST', body: JSON.stringify({ token }) });
    }
    boot.value = await call('/api/bootstrap');
  } catch (e) { notice.value = e.message; } finally { refreshing.value = false; }
}
function navigate(next) { if (route.value === next) refresh(); else location.hash = next; }
function onHashChange() { route.value = currentRoute(); refresh(); }
async function requestCode() { await act(async () => { await call('/auth/email', { method: 'POST', body: JSON.stringify({ email: signInEmail.value }) }); codeSent.value = true; signInCode.value = ''; }); }
async function verifyCode() { await act(async () => { await call('/auth/verify', { method: 'POST', body: JSON.stringify({ email: signInEmail.value, code: signInCode.value }) }); codeSent.value = false; await refresh(); }); }
async function signOut() { await act(async () => { await call('/api/signout', { method: 'POST' }); location.hash = ''; boot.value = null; await refresh(); }); }
async function createInvite() { await act(async () => { invitedEmail.value = (await call('/api/invites', { method: 'POST', body: JSON.stringify({ email: inviteEmail.value }) })).email; inviteEmail.value = ''; }); }
onMounted(() => { window.addEventListener('hashchange', onHashChange); refresh(); });
onUnmounted(() => { window.removeEventListener('hashchange', onHashChange); });
</script>

<template>
  <UApp>
    <div v-if="!boot" class="loading-screen"><img class="brand-mark" :src="weaverMark" alt="" aria-hidden="true"> Loading Weaver…</div>
    <div v-else-if="!boot.signedIn" class="auth-page">
      <header class="auth-header"><div class="brand"><img class="brand-mark" :src="weaverMark" alt="" aria-hidden="true"><strong>Weaver</strong></div><span>Shared workspace</span></header>
      <main class="auth-content"><img class="auth-mark" :src="weaverMark" alt="" aria-hidden="true"><h1>{{ boot.firstMember ? 'Create your workspace' : 'Sign in to Weaver' }}</h1><p>{{ codeSent ? `If ${signInEmail} can sign in, a link and a six-digit code are on their way. They expire in 15 minutes.` : boot.firstMember ? 'Enter the email set up to open this workspace. We’ll email you a sign-in link and code.' : 'Enter your work email. We’ll email you a sign-in link and code.' }}</p>
        <form v-if="!codeSent" class="auth-panel" aria-label="Sign in" @submit.prevent="requestCode"><label for="signin-email">Email</label><UInput id="signin-email" v-model="signInEmail" type="email" autocomplete="email" placeholder="you@company.com" size="lg" class="wide" required /><div class="auth-actions"><UButton type="submit" color="primary" size="lg" :loading="busy">Email me a sign-in link</UButton></div><p class="muted">New here? Ask someone in the workspace to invite your email.</p></form>
        <form v-else class="auth-panel" aria-label="Enter code" @submit.prevent="verifyCode"><label for="signin-code">Six-digit code</label><UInput id="signin-code" v-model="signInCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" size="lg" class="wide" required /><div class="auth-actions"><UButton type="submit" color="primary" size="lg" :loading="busy">Sign in</UButton><UButton variant="ghost" color="neutral" size="lg" :disabled="busy" @click="codeSent = false">Use a different email</UButton></div><p class="muted">Opened the email on this device? The link signs you in directly.</p></form><UAlert v-if="notice" color="error" title="Sign-in needs attention" :description="notice" class="top-gap" />
      </main>
    </div>
    <div v-else class="app-shell">
      <aside class="sidebar"><div class="brand"><img class="brand-mark" :src="weaverMark" alt="" aria-hidden="true"><strong>Weaver</strong></div><nav aria-label="Main navigation"><UButton :variant="route !== 'team' ? 'soft' : 'ghost'" color="neutral" block class="nav-button" :aria-current="route !== 'team' ? 'page' : undefined" @click="navigate('workspace')">Workspace</UButton><UButton :variant="route === 'team' ? 'soft' : 'ghost'" color="neutral" block class="nav-button" :aria-current="route === 'team' ? 'page' : undefined" @click="navigate('team')">Team</UButton></nav><div class="sidebar-member"><strong>{{ boot.member.name }}</strong><span>{{ boot.member.email }}</span></div></aside>
      <main class="main-content"><div v-if="notice" class="notice-wrap"><UAlert color="error" title="Something needs attention" :description="notice" /><UButton variant="ghost" color="neutral" size="sm" @click="notice = ''">Dismiss</UButton></div>
        <template v-if="route === 'team'"><header class="page-header"><div><h1>Team</h1><p>Invite people to this workspace by email.</p></div><UButton variant="ghost" color="neutral" :loading="busy" @click="signOut">Sign out</UButton></header>
          <div class="settings-grid"><section class="settings-section"><h2>Team access</h2><p>Invited people sign in with their email. Anyone in the workspace can invite.</p><form class="invite-form" @submit.prevent="createInvite"><UInput v-model="inviteEmail" type="email" placeholder="teammate@company.com" aria-label="Teammate email" required /><UButton type="submit" variant="soft" color="neutral" :loading="busy">Send invitation</UButton></form><div v-if="invitedEmail" class="invite-result" role="status"><span>Invitation sent to {{ invitedEmail }}. It expires in seven days.</span></div></section></div>
        </template>
        <template v-else><header class="page-header"><div><h1>Workspace</h1><p>Nothing here yet.</p></div></header></template>
      </main>
    </div>
  </UApp>
</template>
