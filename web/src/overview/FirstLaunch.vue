<script setup lang="ts">
import CopyButton from '../components/CopyButton.vue';

// Shown while no app is registered: how to get from an empty Docket to tickets on this page.
const STEPS = [
  {
    title: 'Register an app, from a terminal',
    command: 'docket app add stoic --name STOIC --prefix STOIC --path ~/Dev/stoic',
  },
  {
    title: 'Ask a Claude Code session to work through Docket',
    command: 'Use the docket skill: take the next ticket for stoic.',
  },
];
</script>

<template>
  <section class="first-launch">
    <h2>Set up Docket</h2>
    <p class="lead">Docket follows what your Claude Code sessions do, app by app.</p>
    <ol class="steps">
      <li v-for="step in STEPS" :key="step.title" class="step">
        <p class="step-title">{{ step.title }}</p>
        <div class="command">
          <code>{{ step.command }}</code>
          <CopyButton :text="step.command" title="Copy" />
        </div>
      </li>
      <li class="step">
        <p class="step-title">Follow along here</p>
        <p class="hint">
          Agent questions and finished work land under Needs you, running work under In progress. You can also add
          tickets yourself with New ticket.
        </p>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.first-launch {
  max-width: 640px;
  padding-top: var(--s6);
}

h2 {
  font-size: var(--text-2xl);
  letter-spacing: -0.01em;
}

.lead {
  margin-top: 6px;
  color: var(--ink-2);
  font-size: var(--text-lg);
}

.steps {
  margin: var(--s8) 0 0;
  padding: 0;
  list-style: none;
  counter-reset: step;
}

.step {
  position: relative;
  padding: 0 0 var(--s6) 40px;
  counter-increment: step;
}

.step::before {
  content: counter(step);
  position: absolute;
  left: 0;
  top: -2px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--ink);
  color: var(--on-ink);
  font-size: var(--text-xs);
  font-weight: 600;
}

.step-title {
  font-weight: 600;
}

.command {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 6px 6px 6px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.command code {
  flex: 1;
  overflow-x: auto;
  font-size: var(--text-sm);
  white-space: nowrap;
}

.hint {
  margin-top: 4px;
  color: var(--ink-3);
}
</style>
