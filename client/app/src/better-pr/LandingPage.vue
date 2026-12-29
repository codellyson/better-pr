<script setup lang="ts">
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { MAC_APP_URL } from './desktop'
import DiffCredit from './DiffCredit.vue'
import groups from './landing/groups.webp'
import inbox from './landing/inbox.webp'
import merge from './landing/merge.webp'
import review from './landing/review.webp'
import SignInButtons from './SignInButtons.vue'

useDocumentTitle('Review and merge pull requests in two clicks')

// Not a `#sign-in` link: the hash holds the app's route.
function toSignIn() {
  const buttons = document.getElementById('sign-in')!
  buttons.scrollIntoView({ behavior: 'smooth', block: 'center' })
  buttons.querySelector('button')?.focus({ preventScroll: true })
}

const steps = [
  { title: 'Read only what changed', text: 'Requests open split into docs, code and tests, so you review the part that matters first. Tick each file as you go and the count shows what is left. New commits mid-review? better-pr tells you before you merge something you have not seen.', image: groups, alt: 'A merge request split into Docs, Code and Tests, with its docs file open' },
  { title: 'Two clicks to merged', text: 'Branches you pushed wait in your inbox. Click one, press Create and merge, done. Need it on the next branch too? Pick it once, and better-pr carries the change on after the first merge lands.', image: inbox, alt: 'The better-pr inbox with a ready request and a pushed branch' },
  { title: 'Stop refreshing the pipeline', text: 'The merge draws itself into its branch and names the check it is waiting on. When it lands, you see it. When something stops it, you see why.', image: merge, alt: 'A branch joining dev, with 1 of 4 checks passed and waiting for build' },
]
</script>

<template>
  <div class="min-h-dvh">
    <header class="mx-auto max-w-6xl flex items-center justify-between px-5 py-4">
      <span class="flex items-center gap-2 font-semibold">
        <img src="/favicon.svg" alt="" class="size-7">
        better-pr
      </span>
      <div class="flex items-center gap-2">
        <UButton :to="MAC_APP_URL" target="_blank" color="neutral" variant="outline" icon="i-ph-apple-logo-duotone" class="max-sm:hidden">
          Download for Mac
        </UButton>
        <UButton @click="toSignIn()">
          Sign in
        </UButton>
      </div>
    </header>

    <main>
      <section class="mx-auto max-w-6xl px-5 pb-16 pt-12 sm:pt-20">
        <div class="max-w-2xl">
          <h1 class="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
            From pushed branch to merged in two clicks
          </h1>
          <p class="mt-5 text-pretty text-lg text-muted">
            Every pull and merge request you are waiting on, in one inbox. Read each one by what it changes, tick files off, and merge without opening GitHub or GitLab.
          </p>
          <div id="sign-in" class="mt-8 max-w-80 scroll-mt-8">
            <SignInButtons />
          </div>
          <p class="mt-3 text-sm text-muted">
            Sign in with the account you already use. GitHub or GitLab still decides what you can see and merge.
          </p>
        </div>
        <img :src="review" alt="" width="2560" height="1600" class="mt-14 w-full rounded-xl border border-default shadow-2xl shadow-black/30">
      </section>

      <section aria-label="How it works" class="mx-auto max-w-6xl flex flex-col gap-20 px-5 py-16">
        <div v-for="(step, index) in steps" :key="step.title" class="grid items-center gap-8 lg:grid-cols-5">
          <div class="lg:col-span-2" :class="{ 'lg:order-2': index % 2 }">
            <p class="text-sm font-medium text-primary tabular-nums">
              0{{ index + 1 }}
            </p>
            <h2 class="mt-2 text-2xl font-semibold tracking-tight">
              {{ step.title }}
            </h2>
            <p class="mt-3 text-pretty text-muted">
              {{ step.text }}
            </p>
          </div>
          <img :src="step.image" :alt="step.alt" loading="lazy" class="w-full rounded-lg border border-default lg:col-span-3" :class="{ 'lg:order-1': index % 2 }">
        </div>
      </section>

      <section class="mx-auto max-w-6xl px-5 py-16">
        <div class="flex flex-col items-start gap-6 rounded-xl border border-default bg-elevated/40 p-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 class="text-2xl font-semibold tracking-tight">
              Your queue, cleared before lunch
            </h2>
            <p class="mt-2 text-muted">
              Add the repositories you review. Open requests show up straight away, ready ones first.
            </p>
          </div>
          <UButton size="lg" @click="toSignIn()">
            Sign in to start
          </UButton>
        </div>
      </section>
    </main>

    <div class="mx-auto max-w-6xl px-5 pb-10">
      <DiffCredit />
    </div>
    <a href="https://checkout.bachs.io/pay/pl_5e1fecc040c5" target="_blank" rel="noopener" class="fixed right-4 bottom-4 z-10 rounded-full bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white shadow-lg dark:bg-white dark:text-zinc-900">
      ☕ Buy me a coffee
    </a>
  </div>
</template>
