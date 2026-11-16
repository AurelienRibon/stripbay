import { runsInTerminal } from '../../../src/core/resume-rules';
import type { TerminalApp, TerminalPatch, TicketSession } from '../../../src/core/types';
import { fetchTerminalSettings, updateTerminalSettings } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The terminal an agent's session opens in, shared by the Settings page and the button of each session.
export const terminal = useResource(fetchTerminalSettings);

// The terminal the button of a session opens it in: none for a session in a terminal already, nor where Docket
// opens no terminal.
export function terminalFor(session: Pick<TicketSession, 'live'>): TerminalApp | null {
  return runsInTerminal(session) ? null : (terminal.data.value?.chosen ?? null);
}

// Saves the choice, then shows it everywhere. False when it failed, a toast says why.
export async function saveTerminal(patch: TerminalPatch): Promise<boolean> {
  const saved = await attempt(() => updateTerminalSettings(patch));
  if (saved) await terminal.reload();
  return saved !== null;
}
