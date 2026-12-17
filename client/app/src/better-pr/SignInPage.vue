<script setup lang="ts">
import SignInButtons from './SignInButtons.vue'
</script>

<template>
  <main class="mx-auto max-w-88 flex flex-col gap-5 px-4 pt-[18vh]">
    <div>
      <h1 class="text-xl font-semibold">
        Sign in to better-pr
      </h1>
      <p class="mt-1 text-sm text-muted">
        Review merge requests one scope at a time, then ship them.
      </p>
    </div>
    <SignInButtons />
  </main>
</template>
