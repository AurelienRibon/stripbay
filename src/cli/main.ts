import { DocketError } from '../core/errors';
import { add } from './add';
import { app, apps } from './apps';
import { DashValue, HelpRequested, shellWord, type Command } from './args';
import { claim, next } from './claim';
import { edit, rm, status } from './edit';
import { helpText } from './help';
import { ask, comment, done, log } from './journal';
import { list } from './list';
import { pr } from './pr';
import { open, serve } from './server';
import { service } from './service';
import { shot } from './shot';
import { show } from './show';
import { wait } from './wait';

const COMMANDS = new Map<string, Command>([
  ['apps', apps],
  ['app', app],
  ['add', add],
  ['list', list],
  ['show', show],
  ['next', next],
  ['claim', claim],
  ['log', log],
  ['ask', ask],
  ['done', done],
  ['pr', pr],
  ['wait', wait],
  ['status', status],
  ['edit', edit],
  ['comment', comment],
  ['rm', rm],
  ['serve', serve],
  ['open', open],
  ['shot', shot],
  ['service', service],
  ['help', (args) => helpText(args[0])],
]);

async function main(argv: string[]): Promise<void> {
  const [name = 'help', ...args] = argv;
  if (name === '--help' || name === '-h') return print(helpText());
  const command = COMMANDS.get(name);
  if (!command) throw new DocketError('invalid', `Unknown command "${name}", run "docket help"`);
  try {
    const output = await command(args);
    if (output) print(output);
  } catch (error) {
    if (error instanceof HelpRequested) return print(helpText(name));
    if (!(error instanceof DashValue)) throw error;
    const fixed = ['docket', name, ...error.fixedArgs.map(shellWord)].join(' ');
    throw new DocketError('invalid', `${error.message}. A value starting with "-" goes last, after --: ${fixed}`);
  }
}

function print(text: string): void {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}

// Errors are one line on stderr and exit code 1.
function fail(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`docket: ${message.replace(/\s*\n\s*/g, ' ')}\n`);
  process.exit(1);
}

main(Bun.argv.slice(2)).catch(fail);
