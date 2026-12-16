<script setup lang="ts">
import type { Provider } from './api'
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import FormTextInput from '@antfu/design/components/Form/FormTextInput.vue'
import { onScopeDispose, ref } from 'vue'
import { api, messageOf, PROVIDER_NAME } from './api'
import { desktopSignIn, isDesktop, onDesktopSignIn } from './desktop'
import { loadSession, session } from './session'

const invite = ref('')
const busy = ref<Provider>()
const error = ref('')

async function signIn(provider: Provider) {
  if (session.value?.firstMember && !isDesktop && !invite.value.trim()) {
    error.value = 'Enter your bootstrap code to create the workspace.'
    return
  }
  busy.value = provider
  error.value = ''
  try {
    if (isDesktop)
      await desktopSignIn(provider)
    else
      location.assign((await api<{ url: string }>('/auth/start', 'POST', { provider, invite: invite.value.trim() })).url)
  }
  catch (reason) {
    error.value = messageOf(reason)
    busy.value = undefined
  }
}

if (isDesktop) {
  const unlisten = onDesktopSignIn((reason) => {
    busy.value = undefined
    if (reason)
      error.value = reason
    else
      void loadSession()
  })
  onScopeDispose(() => void unlisten.then(stop => stop()))
}
</script>

<template>
  <main class="mxa max-w-88 flex flex-col gap-5 px-4 pt-[18vh]">
    <div>
      <h1 class="text-xl font-semibold">
        {{ session?.firstMember && !isDesktop ? 'Create your workspace' : 'Sign in to Weaver' }}
      </h1>
      <p class="mt-1 text-sm color-muted">
        Review merge requests one scope at a time, then ship them.
      </p>
    </div>

    <label v-if="!isDesktop && session?.providers.length" class="flex flex-col gap-1.5 text-sm">
      <span>{{ session.firstMember ? 'Bootstrap code' : 'Invitation code' }} <span v-if="!session.firstMember" class="color-muted">(only if you're new)</span></span>
      <FormTextInput v-model="invite" autocomplete="off" />
    </label>

    <div class="flex flex-col gap-2">
      <ActionButton
        v-for="provider in session?.providers" :key="provider"
        class="justify-center"
        :icon="provider === 'gitlab' ? 'i-ph:gitlab-logo-duotone' : 'i-ph:github-logo-duotone'"
        :disabled="!!busy && !isDesktop" :loading="busy === provider && !isDesktop"
        @click="signIn(provider)"
      >
        Continue with {{ PROVIDER_NAME[provider] }}
      </ActionButton>
      <p v-if="!session?.providers.length" class="text-sm color-muted">
        This server has no GitHub or GitLab sign-in set up yet.
      </p>
    </div>

    <p v-if="isDesktop && busy" class="text-sm color-muted" role="status">
      Finish signing in to {{ PROVIDER_NAME[busy] }} in your browser. This window updates by itself.
    </p>
    <p v-if="error" class="text-sm color-error-500" role="alert">
      {{ error }}
    </p>
  </main>
</template>
