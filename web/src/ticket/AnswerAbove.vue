<script setup lang="ts">
import { ArrowUpToLine } from 'lucide-vue-next';
import { goToOwnerTurn, type OwnerTurn } from './ownerTurn';

// In the place of the comment box while the ticket waits for the owner in its banner: words go up there, where
// they answer, send back or approve. A quiet box, a click away from that one.
defineProps<{ turn: OwnerTurn }>();
</script>

<template>
  <button type="button" class="answer-above" @click="goToOwnerTurn">
    <ArrowUpToLine />
    {{ turn === 'answer' ? 'Answer the agent at the top' : 'Review the work at the top' }}
  </button>
</template>

<style scoped>
.answer-above {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 9px 12px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-md);
  background: none;
  color: var(--ink-3);
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    color 150ms var(--ease-out);
}

.answer-above:hover {
  border-color: var(--accent);
  color: var(--ink);
}

.answer-above svg {
  width: 15px;
  height: 15px;
}
</style>
