import { ref } from 'vue';
import { isWaitingStatus } from '../../../src/core/status-rules';
import type { Ticket } from '../../../src/core/types';
import { setWaiting, stopWaiting } from '../lib/api';
import { requestRefresh } from './live';
import { attempt } from './toast';

// Setting a ticket in review or blocked aside as waiting on someone else, wherever it shows: `ask` opens the field
// saying what it waits for, `wait` saves it (or a new reason), `takeBack` has it call for the owner again.
export function useWaiting(ticket: () => Ticket) {
  const asking = ref(false);
  const saving = ref(false);

  function ask(): void {
    if (isWaitingStatus(ticket().status)) asking.value = true;
  }

  async function wait(reason: string): Promise<void> {
    saving.value = true;
    const saved = await attempt(() => setWaiting(ticket().id, reason));
    saving.value = false;
    if (!saved) return;
    asking.value = false;
    requestRefresh();
  }

  async function takeBack(): Promise<void> {
    if (await attempt(() => stopWaiting(ticket().id))) requestRefresh();
  }

  return { asking, saving, ask, wait, takeBack, cancel: () => (asking.value = false) };
}
