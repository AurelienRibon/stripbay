<script setup lang="ts">
import { Plus, X } from 'lucide-vue-next';
import { ref } from 'vue';
import { saveVoice } from '../composables/voice';

// The owner's keywords, as chips: the cross removes one, the field adds some (a pasted list, split by the server on
// commas, semicolons and line breaks, becomes a chip each). Each change saves at once.
const props = defineProps<{ keywords: string[] }>();

const draft = ref('');
const saving = ref(false);

async function add(): Promise<void> {
  if (!draft.value.trim()) return;
  if (await save([...props.keywords, draft.value])) draft.value = '';
}

function remove(keyword: string): void {
  void save(props.keywords.filter((kept) => kept !== keyword));
}

async function save(keywords: string[]): Promise<boolean> {
  saving.value = true;
  const saved = await saveVoice({ keywords });
  saving.value = false;
  return saved;
}
</script>

<template>
  <div class="keywords">
    <ul v-if="keywords.length" class="chips" aria-label="Keywords">
      <li v-for="keyword in keywords" :key="keyword" class="keyword">
        {{ keyword }}
        <button type="button" :aria-label="`Remove ${keyword}`" :disabled="saving" @click="remove(keyword)">
          <X />
        </button>
      </li>
    </ul>
    <form class="add" @submit.prevent="add">
      <input
        v-model="draft"
        class="field"
        placeholder="A name, a product, some jargon"
        aria-label="New keywords"
        data-no-ticket-ids
        spellcheck="false"
      />
      <button type="submit" class="btn" :disabled="!draft.trim() || saving"><Plus />Add</button>
    </form>
  </div>
</template>

<style scoped>
.keywords {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.keyword {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 26px;
  padding: 0 4px 0 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
}

.keyword button {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--ink-3);
  cursor: pointer;
}

.keyword button:hover {
  background: color-mix(in srgb, var(--ink) 10%, transparent);
  color: var(--ink);
}

.keyword button:disabled {
  cursor: progress;
}

.keyword svg {
  width: 12px;
  height: 12px;
}

.add {
  display: flex;
  align-items: center;
  gap: var(--s2);
}

.add .field {
  max-width: 360px;
  font-size: var(--text-sm);
}
</style>
