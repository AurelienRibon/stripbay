import type { TerminalPatch } from '../../../src/core/types';
import { fetchTerminalSettings, updateTerminalSettings } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The terminal an agent's session opens in, shared by the Settings page and the button of each session.
export const terminal = useResource(fetchTerminalSettings);

// Saves the choice, then shows it everywhere. False when it failed, a toast says why.
export async function saveTerminal(patch: TerminalPatch): Promise<boolean> {
  const saved = await attempt(() => updateTerminalSettings(patch));
  if (saved) await terminal.reload();
  return saved !== null;
}
