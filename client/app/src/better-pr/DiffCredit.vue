<script setup lang="ts">
import license from '../../../LICENSE.pulls-review?raw'
import { version } from '../../../src-tauri/tauri.conf.json'
</script>

<template>
  <footer class="border-t border-default pt-4 text-sm text-muted">
    <p class="mb-1">
      better-pr {{ version }}
    </p>
    <p>
      The diff review is built on
      <a href="https://github.com/antfu/pulls.review" target="_blank" rel="noopener" class="text-default underline underline-offset-2">pulls.review</a>
      by
      <a href="https://github.com/antfu" target="_blank" rel="noopener" class="text-default underline underline-offset-2">Anthony Fu</a>.
    </p>
    <details class="mt-1">
      <summary class="w-fit cursor-pointer">
        License
      </summary>
      <pre class="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs" tabindex="0">{{ license }}</pre>
    </details>
  </footer>
</template>
