<script setup lang="ts">
import { ExternalLink, FileCode2, X } from 'lucide-vue-next';
import { computed } from 'vue';
import type { Artifact } from '../../../src/core/types';
import ModalDialog from '../components/ModalDialog.vue';

// An HTML report in a large overlay, an artifact of a ticket or a pin. The server already sandboxes them; the iframe
// does too. The actions slot holds what the page does with it, in its bar. Its title is its caption, or the name the
// owner gave its pin, with its file name under it.
const props = defineProps<{ report: Pick<Artifact, 'name' | 'caption' | 'url'> | null; title?: string }>();
const emit = defineEmits<{ close: [] }>();

const heading = computed(() => props.title ?? (props.report?.caption || props.report?.name));
</script>

<template>
  <ModalDialog :open="report !== null" label="HTML report" size="full" @close="emit('close')">
    <div v-if="report" class="sheet">
      <header class="bar">
        <FileCode2 class="icon" />
        <span class="label">
          <span class="title truncate">{{ heading }}</span>
          <span v-if="heading !== report.name" class="name truncate">{{ report.name }}</span>
        </span>
        <slot name="actions" />
        <a :href="report.url" target="_blank" rel="noopener" class="btn btn-sm">
          <ExternalLink />
          Open in new tab
        </a>
        <button type="button" class="btn btn-sm btn-ghost btn-icon" aria-label="Close" @click="emit('close')">
          <X />
        </button>
      </header>
      <iframe :src="report.url" :title="heading" sandbox="allow-scripts allow-popups" />
    </div>
  </ModalDialog>
</template>

<style scoped>
.sheet {
  display: flex;
  flex-direction: column;
  height: 100%;
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}

.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 8px 0 16px;
  border-bottom: 1px solid var(--line);
}

.icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--violet);
}

.label {
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.title {
  font-weight: 600;
}

.name {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

iframe {
  flex: 1;
  width: 100%;
  border: 0;
  background: #fff;
}
</style>
