<script setup lang="ts">
// One measurement in Body stats' history: tap to edit, × to delete.
defineProps<{ value: string; day: string }>();
const emit = defineEmits<{ edit: []; delete: [] }>();
</script>

<template>
  <li class="list-row">
    <button type="button" class="grow edit" :aria-label="`Edit ${value} from ${day}`" @click="emit('edit')">
      <span>{{ value }}</span>
      <small>{{ day }} · tap to edit</small>
    </button>
    <button
      type="button"
      class="btn btn-ghost icon-btn"
      :aria-label="`Delete ${value} from ${day}`"
      @click="emit('delete')"
    >
      ×
    </button>
  </li>
</template>

<style scoped>
.edit {
  all: unset;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.edit:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
  border-radius: 6px;
}
</style>
