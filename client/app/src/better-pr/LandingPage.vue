<script setup lang="ts">
import { useDocumentTitle } from '../composables/useDocumentTitle'
import DiffCredit from './DiffCredit.vue'
import groups from './landing/groups.webp'
import inbox from './landing/inbox.webp'
import merge from './landing/merge.webp'
import review from './landing/review.webp'
import SignInButtons from './SignInButtons.vue'

useDocumentTitle('Review and merge pull requests faster')

const steps = [
  { title: 'Read it by what it changes', text: 'Each pull or merge request opens grouped into docs, code and tests. Tick files off as you go, and see what is left.', image: groups, alt: 'A merge request split into Docs, Code and Tests, with its docs file open' },
  { title: 'Open and merge in two clicks', text: 'Branches you pushed show up in your inbox. Create the request and merge it from there, into its branch or on to the next one.', image: inbox, alt: 'The better-pr inbox with a ready request and a pushed branch' },
  { title: 'Watch it land', text: 'The merge draws itself into the target branch and names the check it is waiting on, so you can stop refreshing the pipeline page.', image: merge, alt: 'A branch joining dev, with 1 of 4 checks passed and waiting for build' },
]
</script>

<template>
  <div class="min-h-dvh">
    <header class="mx-auto max-w-6xl flex items-center justify-between px-5 py-4">
      <span class="flex items-center gap-2 font-semibold">
        <img src="/favicon.svg" alt="" class="size-7">
        better-pr
      </span>
      <UButton to="#sign-in" color="neutral" variant="ghost">
        Sign in
      </UButton>
    </header>

    <main>
      <section class="mx-auto max-w-6xl px-5 pb-16 pt-12 sm:pt-20">
        <div class="max-w-2xl">
          <h1 class="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
            Review and merge without living in GitHub or GitLab
          </h1>
          <p class="mt-5 text-pretty text-lg text-muted">
            better-pr puts your open pull and merge requests in one inbox, lays each one out by what it changes, and merges it in two clicks.
          </p>
          <div id="sign-in" class="mt-8 max-w-80 scroll-mt-8">
            <SignInButtons />
          </div>
          <p class="mt-3 text-sm text-muted">
            Sign in with the account you already use. GitHub or GitLab decides what you can see and merge.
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
              Your next review is waiting
            </h2>
            <p class="mt-2 text-muted">
              Add the repositories you review. Their open requests appear straight away.
            </p>
          </div>
          <UButton to="#sign-in" size="lg">
            Sign in to start
          </UButton>
        </div>
      </section>
    </main>

    <div class="mx-auto max-w-6xl px-5 pb-10">
      <DiffCredit />
    </div>
  </div>
</template>
