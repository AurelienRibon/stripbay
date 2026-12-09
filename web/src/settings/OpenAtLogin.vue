<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { LoginState } from '../../../src/core/types';
import { attempt } from '../composables/toast';
import { fetchLoginSettings, updateLoginSettings } from '../lib/api';
import SettingsSection from './SettingsSection.vue';

// Whether Stripbay.app opens at login: it adds itself to Login Items, under its name. Asked each time the page shows,
// as the switch of macOS may have moved since; only the app can tell, so not at each change of the data. Nothing
// shows without a Stripbay.app that can tell, nor when asking it fails: the checks of the machine say why. A flip
// saves at once.
const state = ref<LoginState | null>(null);
const saving = ref(false);

onMounted(async () => {
  state.value = await fetchLoginSettings().then(
    (settings) => settings.state,
    () => null,
  );
});

// Waiting for approval counts as off, as in macOS: turning it on again shows the owner where to allow it.
async function flip(): Promise<void> {
  saving.value = true;
  const saved = await attempt(() => updateLoginSettings({ on: state.value !== 'on' }));
  if (saved) state.value = saved.state;
  saving.value = false;
}
</script>

<template>
  <SettingsSection v-if="state" title="Open at login">
    <template #description>
      <span v-if="state === 'approval'" class="waiting">Allow it in System Settings → General → Login Items.</span>
      <template v-else>In the menu bar, without its window.</template>
    </template>
    <template #control>
      <button
        type="button"
        role="switch"
        class="switch"
        aria-label="Open at login"
        :aria-checked="state === 'on'"
        :disabled="saving"
        @click="flip"
      />
    </template>
  </SettingsSection>
</template>

<style scoped>
.waiting {
  color: var(--amber);
  font-weight: 500;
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
</style>
