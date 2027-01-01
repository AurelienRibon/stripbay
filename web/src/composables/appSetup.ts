import { computed, reactive, ref, type ComputedRef, type Ref } from 'vue';
import { TERMINAL_APP_NAMES, type ListedApp } from '../../../src/core/types';
import { openToTrust } from '../lib/api';
import { requestRefresh } from './live';
import { useOverlay } from './overlay';
import { terminal } from './terminal';
import { attempt } from './toast';

// What the owner has left before an agent can start in an app: what is wrong, what to do about it, and the button that
// takes him there. The page of the app and the launcher of its tickets say the same.
export interface SetupHelp {
  why: ComputedRef<string>;
  action: ComputedRef<string | null>; // the label of the button, null when only words help
  waiting: ComputedRef<boolean>; // a terminal is open on the question, for the owner to answer
  busy: Ref<boolean>;
  act: () => Promise<void>;
}

const asked = reactive(new Set<string>()); // the apps a terminal was opened for

export function useSetupHelp(app: () => ListedApp | undefined): SetupHelp {
  const editApp = useOverlay('edit-app');
  const busy = ref(false);
  const step = computed(() => app()?.setup?.left ?? null);
  const folder = computed(() => app()?.setup?.folder ?? 'its folder');
  const terminalName = computed(() => {
    const chosen = terminal.data.value?.chosen;
    return chosen ? TERMINAL_APP_NAMES[chosen] : null;
  });
  const waiting = computed(() => step.value === 'trust' && asked.has(app()?.key ?? ''));

  const why = computed(() => {
    if (step.value === 'folder') return 'It has no folder yet. Give it the one its agents will work in.';
    if (step.value === 'project-folder')
      return 'It has your home folder, where Claude Code starts no agent. Give it the folder of the project.';
    if (!terminalName.value)
      return `Run claude in ${folder.value} and answer Yes when it asks if you trust the folder.`;
    if (waiting.value) return `Answer Yes in ${terminalName.value}, then close it. Stripbay sees it by itself.`;
    return 'Claude Code asks once, in a terminal, if you trust a new folder. Open it there and answer Yes.';
  });

  const action = computed(() => {
    if (step.value !== 'trust') return 'Choose a folder';
    if (!terminalName.value) return null;
    if (busy.value) return `Opening ${terminalName.value}…`;
    return waiting.value ? `Open ${terminalName.value} again` : `Open in ${terminalName.value}`;
  });

  async function act(): Promise<void> {
    const { key } = app() ?? {};
    if (!key) return;
    if (step.value !== 'trust') return editApp.open(key);
    busy.value = true;
    const opened = await attempt(() => openToTrust(key));
    busy.value = false;
    if (!opened) return;
    asked.add(key);
    requestRefresh();
  }

  return { why, action, waiting, busy, act };
}
