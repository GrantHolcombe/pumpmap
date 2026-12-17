<script setup lang="ts">
// How to do an exercise (catalog/steps.json via GET /api/exercises/{id}). Collapsed, so the
// log form stays the first thing on the screen; the demo figure will sit inside it later.
defineProps<{ steps: string[] }>();
</script>

<template>
  <details v-if="steps.length" class="card steps">
    <summary>
      <span class="grow">How to do it</span>
      <span aria-hidden="true" class="muted caret">›</span>
    </summary>
    <ol>
      <li v-for="(step, i) in steps" :key="i">{{ step }}</li>
    </ol>
  </details>
</template>

<style scoped>
.steps {
  margin: 0 0 16px;
  padding: 0;
}
summary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  min-height: 44px;
  box-sizing: border-box;
  cursor: pointer;
  list-style: none;
  font-weight: 600;
}
summary::-webkit-details-marker {
  display: none;
}
summary:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
  border-radius: inherit;
}
.grow {
  flex: 1;
}
.caret {
  transition: transform 0.15s;
}
details[open] > summary .caret {
  transform: rotate(90deg);
}
ol {
  margin: 0;
  padding: 0 16px 14px 36px;
  line-height: 1.45;
}
li + li {
  margin-top: 8px;
}
@media (prefers-reduced-motion: reduce) {
  .caret {
    transition: none;
  }
}
</style>
