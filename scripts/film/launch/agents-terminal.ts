import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate } from '../../../src/shot/page';
import { pass } from '../../readme/studio';
import type { Desk } from '../desk';

// A terminal on the desk, over the window of the app, with a session of Claude Code in it: what the owner asks, then
// the commands the agent runs and what each one printed, as Claude Code shows them (agents-terminal.js draws it).

export const TERMINAL = '#terminal';

export interface Terminal {
  enter(): Promise<void>;
  leave(): Promise<void>;
  ask(text: string): Promise<void>; // the owner types it, and sends it
  call(command: string): Promise<void>; // the agent runs it
  answer(text: string): Promise<void>; // what it printed
}

const TITLE = 'claude in ~/deckbook';
const ENTER_MS = 600;
const LEAVE_MS = 400;
const KEY_MS = 34;
const SEND_MS = 250; // between the last key and Enter
const CALL_MS_PER_LETTER = 9;
const ANSWER_MS = 220;

export async function openTerminal({ studio }: Desk): Promise<Terminal> {
  const { page } = studio;
  await evaluate(
    page,
    `document.head.append(Object.assign(document.createElement('style'), { textContent: ${css()} }))`,
  );
  await evaluate(page, fileBeside('agents-terminal.js'));
  const play = async (action: string, ms: number) => {
    await evaluate(page, `window.__terminal.${action}`);
    await pass(studio, ms);
  };
  return {
    async enter() {
      await evaluate(page, 'window.__terminal.prompt()');
      await play(`enter(${JSON.stringify(TITLE)}, ${ENTER_MS})`, ENTER_MS);
    },
    leave: () => play(`leave(${LEAVE_MS})`, LEAVE_MS),
    async ask(text) {
      const ms = text.length * KEY_MS;
      await play(`type(${JSON.stringify(text)}, ${ms})`, ms + SEND_MS);
      await play('send()', 0);
    },
    call(command) {
      const ms = command.length * CALL_MS_PER_LETTER;
      return play(`call("Bash", ${JSON.stringify(command)}, ${ms})`, ms);
    },
    answer: (text) => play(`answer(${JSON.stringify(text)}, ${ANSWER_MS})`, ANSWER_MS),
  };
}

function css(): string {
  return JSON.stringify(fileBeside('agents-terminal.css'));
}

function fileBeside(name: string): string {
  return readFileSync(join(import.meta.dir, name), 'utf8');
}
