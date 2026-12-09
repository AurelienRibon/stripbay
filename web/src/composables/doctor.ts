import { computed, ref } from 'vue';
import { problemsLine, problemsOf } from '../../../src/core/doctor';
import { checkMachineAgain, fetchDoctor } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// What the server found of the machine, shared by the Settings page and the sidebar.
export const doctor = useResource(fetchDoctor);

// What the owner has to fix, the blocking problems first.
export const machineProblems = computed(() => problemsOf(doctor.data.value ?? null));

// The link to Settings calls while a problem is left: red when one blocks Stripbay, amber otherwise.
export interface SettingsCall {
  tone: 'red' | 'amber';
  line: string;
}

export const machineCall = computed((): SettingsCall | null => {
  const [first] = machineProblems.value;
  if (!first) return null;
  return { tone: first.state === 'blocking' ? 'red' : 'amber', line: problemsLine(machineProblems.value) };
});

// While the owner's check runs: the Settings page and the welcome page both turn their button.
export const checking = ref(false);

// Checks again now, then shows the new report, its time included. A toast says why when it failed.
export async function checkAgain(): Promise<void> {
  checking.value = true;
  try {
    await attempt(checkMachineAgain);
    await doctor.reload();
  } finally {
    checking.value = false;
  }
}
