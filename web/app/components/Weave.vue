<script setup>
// Two strands crossing over and under: the woven rule used as Weaver's ornament.
const id = useId();
</script>

<template>
  <svg class="weave" aria-hidden="true" focusable="false">
    <defs>
      <pattern :id="id" width="28" height="14" patternUnits="userSpaceOnUse">
        <path d="M0 1.5C3.9 1.5 4.4 7 7 7s3.1 5.5 7 5.5S18.4 7 21 7s3.1-5.5 7-5.5" fill="none" stroke="var(--indigo)" stroke-width="1.6" />
        <path d="M0 12.5C3.9 12.5 4.4 7 7 7s3.1-5.5 7-5.5S18.4 7 21 7s3.1 5.5 7 5.5" fill="none" stroke="var(--red)" stroke-width="1.6" />
        <!-- Red passes over at the first crossing; indigo passes over at the second. -->
        <circle cx="21" cy="7" r="2.3" fill="var(--paper)" />
        <path d="M19.1 9.2 21 7l1.9-2.2" fill="none" stroke="var(--indigo)" stroke-width="1.6" />
      </pattern>
    </defs>
    <rect width="100%" height="14" :fill="`url(#${id})`" />
  </svg>
</template>
