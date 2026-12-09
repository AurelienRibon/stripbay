import { embeddedFiles } from '../binary/embedded';
import { StripbayError } from '../core/errors';
import { version } from '../../package.json';
import { add } from './add';
import { app, apps } from './apps';
import { DashValue, HelpRequested, shellWord, type Command } from './args';
import { claim, next } from './claim';
import { journal } from './stripbay-journal';
import { edit, move, rm, status } from './edit';
import { helpText } from './help';
import { blocked, comment, done, log, request } from './journal';
import { list } from './list';
import { pin } from './pin';
import { pr } from './pr';
import { resolve } from './resolve';
import { shot } from './shot';
import { show } from './show';

// The server's modules load only for the commands that need them: every other command starts in half the time.
const COMMANDS = new Map<string, Command>([
  ['apps', apps],
  ['app', app],
  ['add', add],
  ['list', list],
  ['show', show],
  ['next', next],
  ['claim', claim],
  ['log', log],
  ['blocked', blocked],
  ['ask', blocked], // its former name: sessions that read the skill before the change still call it
  ['request', request],
  ['done', done],
  ['pr', pr],
  ['resolve', resolve],
  ['wait', waitIsClaim],
  ['status', status],
  ['edit', edit],
  ['comment', comment],
  ['pin', pin],
  ['move', move],
  ['rm', rm],
  ['journal', journal],
  ['serve', async (args) => (await import('./server')).serve(args)],
  ['open', async (args) => (await import('./server')).open(args)],
  ['shot', shot],
  ['clip', async (args) => (await import('./clip')).clip(args)],
  ['service', async (args) => (await import('./service')).service(args)],
  ['doctor', async (args) => (await import('./doctor')).doctor(args)],
  ['setup', async (args) => (await import('./setup')).setup(args)],
  ['help', (args) => helpText(args[0])],
]);

// The CLI: bin/stripbay runs this file from the sources, the entry of the binary calls it.
export function runCli(argv: string[]): void {
  main(argv).catch(fail);
}

if (import.meta.main) runCli(Bun.argv.slice(2));

async function main(argv: string[]): Promise<void> {
  const [name = 'help', ...args] = argv;
  if (name === '--help' || name === '-h') return print(helpText());
  if (name === '--version') return print(versionText());
  const command = COMMANDS.get(name);
  if (!command) throw new StripbayError('invalid', `Unknown command "${name}", run "stripbay help"`);
  try {
    const output = await command(args);
    if (output) print(output);
  } catch (error) {
    if (error instanceof HelpRequested) return print(helpText(name));
    if (!(error instanceof DashValue)) throw error;
    const fixed = ['stripbay', name, ...error.fixedArgs.map(shellWord)].join(' ');
    throw new StripbayError('invalid', `${error.message}. A value starting with "-" goes last, after --: ${fixed}`);
  }
}

// `wait` was the listening command: a session that still calls it is told what listens now, on stdout, where
// a monitor reads.
function waitIsClaim(): string {
  return 'stripbay wait is gone, stripbay claim listens now: run stripbay claim <id>... with the Monitor tool instead.';
}

// The version of package.json, and the commit of a binary: the one in service, run through the link to the app.
function versionText(): string {
  const embedded = embeddedFiles();
  const built = embedded ? `${embedded.commit.slice(0, 7)}${embedded.dirty ? '-dirty' : ''}` : 'from sources';
  return `stripbay ${version} (${built})`;
}

function print(text: string): void {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}

// Errors are one line on stderr and exit code 1.
function fail(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`stripbay: ${message.replace(/\s*\n\s*/g, ' ')}\n`);
  process.exit(1);
}
