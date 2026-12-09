<script setup lang="ts">
import { Power, TriangleAlert } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import type { LoginSettings } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { attempt } from '../composables/toast';
import { fetchLoginSettings, updateLoginSettings } from '../lib/api';
import SettingsCard from './SettingsCard.vue';

// Whether Stripbay.app opens at login: it adds itself to Login Items, under its name. Asked each time the page shows,
// as the switch of macOS may have moved since; only the app can tell, so not at each change of the data. A flip saves
// at once.
const settings = ref<LoginSettings>();
const error = ref<string | null>(null);
const saving = ref(false);

onMounted(async () => {
  try {
    settings.value = await fetchLoginSettings();
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  }
});

// Waiting for approval counts as off, as in macOS: turning it on again shows the owner where to allow it.
async function flip(): Promise<void> {
  saving.value = true;
  const saved = await attempt(() => updateLoginSettings({ on: settings.value?.state !== 'on' }));
  if (saved) settings.value = saved;
  saving.value = false;
}
</script>

<template>
  <SettingsCard title="Open at login">
    <template #icon><Power /></template>
    <template #intro>Stripbay waits in the menu bar from the moment you log in, its server running.</template>

    <StateMessage v-if="error" title="Could not load the settings" tone="error">{{ error }}</StateMessage>
    <div v-else-if="!settings" class="skeleton block" />
    <StateMessage v-else-if="settings.state === null" title="No Stripbay.app to open">
      Stripbay opens at login as its Mac app, and this server has none that can.
    </StateMessage>

    <template v-else>
      <label class="row">
        <span class="text">
          <span class="label">Open Stripbay at login</span>
          <span class="hint">Without its window. macOS lists it in Login Items, under its name.</span>
        </span>
        <button
          type="button"
          role="switch"
          class="switch"
          :aria-checked="settings.state === 'on'"
          :disabled="saving"
          @click="flip"
        />
      </label>
      <p v-if="settings.state === 'approval'" class="nudge">
        <TriangleAlert />macOS waits for you: allow Stripbay in System Settings → General → Login Items.
      </p>
    </template>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 44px;
  border-radius: var(--radius-sm);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  cursor: pointer;
}

.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.label {
  font-weight: 600;
}

.hint {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: var(--line-strong);
  cursor: pointer;
  transition: background-color 160ms var(--ease-out);
}

.switch::after {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: var(--shadow-sm);
  content: '';
  transition: transform 160ms var(--ease-out);
}

.switch[aria-checked='true'] {
  background: var(--accent);
}

.switch[aria-checked='true']::after {
  transform: translateX(16px);
}

.switch:disabled {
  cursor: progress;
}

.nudge {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--amber);
  font-size: var(--text-sm);
  font-weight: 600;
}

.nudge svg {
  flex: none;
  width: 14px;
  height: 14px;
}
</style>
