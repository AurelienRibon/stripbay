<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next';
import { computed } from 'vue';
import { checkAgain, checking, doctor, machineProblems } from '../composables/doctor';
import CommandLine from './CommandLine.vue';

// What the checks of Settings leave to set up on this Mac, each with the command that does it: run in a terminal,
// then checked again, it leaves the list. Once all is set, one line says so, and what gh would add when it is not.
const withoutGh = computed(() => doctor.data.value?.checks.some((check) => check.id === 'gh' && check.state !== 'ok'));
</script>

<template>
  <p v-if="doctor.error.value && !doctor.data.value">
    Stripbay could not check this Mac: {{ doctor.error.value }}. <RouterLink to="/settings">Open Settings</RouterLink>
  </p>
  <div v-else-if="doctor.loading.value" class="skeleton block" />
  <p v-else-if="!doctor.data.value">Stripbay is checking this Mac, it takes a few seconds.</p>
  <p v-else-if="!machineProblems.length">
    Everything Stripbay needs is in place, git and Claude Code included.
    <template v-if="withoutGh">For a project on GitHub, add the GitHub CLI: it opens the pull requests.</template>
    <RouterLink to="/settings">See the checks in Settings</RouterLink>
  </p>

  <template v-else>
    <p>
      Stripbay launches Claude Code agents and keeps their work in git. Run each command in a terminal, then check
      again.
    </p>
    <ul class="problems">
      <li v-for="problem in machineProblems" :key="problem.id" class="problem">
        <p class="what">
          <strong>{{ problem.name }}</strong>
          <span>{{ problem.message }}</span>
        </p>
        <CommandLine v-if="problem.fix" :text="problem.fix" hint="Copy the command" />
      </li>
    </ul>
    <div class="actions">
      <button type="button" class="btn btn-sm" :disabled="checking" @click="checkAgain">
        <RefreshCw :class="{ turning: checking }" />
        Check again
      </button>
      <RouterLink to="/settings" class="btn btn-sm btn-ghost">All checks in Settings</RouterLink>
    </div>
  </template>
</template>

<style scoped>
.block {
  width: min(100%, 64ch);
  height: 64px;
  border-radius: var(--radius-sm);
}

.problems {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}

.problem {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.what {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--s2);
}

.what strong {
  color: var(--ink);
  font-weight: 600;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.turning {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}
</style>
