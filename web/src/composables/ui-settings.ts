import { readonly, ref, watch } from 'vue';
import type { AgentLaunch } from '../../../src/core/types';
import type { UiSettings } from '../../../src/core/ui-settings-rules';
import { fetchUiSettings, updateUiSettings } from '../lib/api';
import { boot } from '../lib/boot';
import { revision } from './live';
import { attempt } from './toast';

// What the pages remember of the owner (theme, private apps hidden, agent launched last): settings of the server
// every page shares, there when the page opens. Nothing is kept in the browser, which would keep it per port.
const settings = ref<UiSettings>(boot.ui);
let saving = 0; // changes the server does not have yet
let edits = 0;

export const uiSettings = readonly(settings);

// Shown at once, then saved.
export function saveUiSettings(patch: Partial<UiSettings>): void {
  settings.value = { ...settings.value, ...patch };
  edits++;
  saving++;
  void attempt(() => updateUiSettings(patch)).finally(() => saving--);
}

// The agent the launchers start from, and the one to start from next time.
export function lastAgent(): AgentLaunch {
  return { ...settings.value.agent };
}

export function rememberAgent(agent: AgentLaunch): void {
  const { model, effort } = settings.value.agent;
  if (agent.model !== model || agent.effort !== effort) saveUiSettings({ agent: { ...agent } });
}

// A change made on another page shows here too.
export function followUiSettings(): void {
  watch(revision, () => void refresh(), { immediate: true });
}

// Never over a choice made meanwhile.
async function refresh(): Promise<void> {
  const asked = edits;
  const fetched = await fetchUiSettings().catch(() => null);
  if (fetched && !saving && asked === edits) settings.value = fetched;
}
