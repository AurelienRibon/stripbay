import { resolve } from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import type { Attachment } from '../core/artifacts';
import { StripbayError } from '../core/errors';
import { isHttpUrl } from '../core/validate';
import { usageOf } from './help';

// A CLI command: receives the arguments after its name, returns the text to print.
export type Command = (args: string[]) => string | void | Promise<string | void>;

export const JSON_OPTION = { json: { type: 'boolean' } } as const;

export const BODY_OPTIONS = { body: { type: 'string' }, 'body-file': { type: 'string' } } as const;

export const ATTACH_OPTIONS = {
  attach: { type: 'string', multiple: true },
  link: { type: 'string', multiple: true },
} as const;

const HELP_OPTION = { help: { type: 'boolean', short: 'h' } } as const;

// Thrown when a command gets --help or -h as an option: main prints the command's help instead.
export class HelpRequested extends Error {}

// Thrown for a value starting with "-" read as an option ("-50% load time"). Main names the command
// in the working form it suggests: `fixedArgs` puts the options first and the value after --.
export class DashValue extends Error {
  readonly token: string;
  readonly fixedArgs: string[];

  constructor(token: string, fixedArgs: string[]) {
    super(`Unknown option "${token}"`);
    this.token = token;
    this.fixedArgs = fixedArgs;
  }
}

// util.parseArgs with positionals allowed and --help. It refuses option values starting with "-" (a
// markdown list in --body), so each value of a long string option is glued to it with "=" first.
export function parseCommand<T extends ParseArgsOptionsConfig>(args: string[], options: T) {
  const all = { ...options, ...HELP_OPTION };
  try {
    const parsed = parseArgs({ args: glueValues(args, all), options: all, allowPositionals: true, strict: true });
    if ('help' in parsed.values && parsed.values.help === true) throw new HelpRequested();
    return parsed;
  } catch (error) {
    throw unknownOption(error, args, all) ?? error;
  }
}

export function expectPositionals(command: string, positionals: string[], min: number, max: number): void {
  if (positionals.length < min) throw new StripbayError('invalid', usageOf(command));
  if (positionals.length <= max) return;
  // Options written after -- end up here, read as plain values.
  const why = positionals.some((value) => /^--?[a-z][\w-]*$/i.test(value))
    ? ' (options after -- are read as plain values: put them before --)'
    : '';
  const extra = positionals.slice(max).map(shellWord).join(' ');
  throw new StripbayError('invalid', `Too many arguments: ${extra}${why}. ${usageOf(command)}`);
}

// A value as it would be typed in a shell, quoted when needed.
export function shellWord(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, '\\$1')}"`;
}

// The positional at index, which expectPositionals guaranteed to exist.
export function arg(positionals: string[], index: number): string {
  const value = positionals[index];
  if (value === undefined) throw new Error(`Missing positional argument ${index}`);
  return value;
}

export async function readBody(values: { body?: string; 'body-file'?: string }): Promise<string | undefined> {
  if (values.body !== undefined && values['body-file'] !== undefined) {
    throw new StripbayError('invalid', 'Use either --body or --body-file, not both');
  }
  const file = values['body-file'] ?? (values.body === '-' ? '-' : undefined);
  if (file === undefined) return values.body;
  if (file === '-') return Bun.stdin.text();
  const source = Bun.file(resolve(file));
  if (!(await source.exists())) throw new StripbayError('invalid', `Cannot read --body-file ${file}`);
  return source.text();
}

// --attach <path>[::<caption>] and --link <url>[::<label>], paths relative to the cwd.
export function readAttachments(values: { attach?: string[]; link?: string[] }): Attachment[] {
  const files = (values.attach ?? []).map((value): Attachment => {
    const [path, caption] = splitPair(value);
    return { type: 'file', path: resolve(path), caption };
  });
  const links = (values.link ?? []).map((value): Attachment => {
    const [url, label] = splitLink(value);
    return { type: 'link', url, label };
  });
  return [...files, ...links];
}

function glueValues(args: string[], options: ParseArgsOptionsConfig): string[] {
  const glued: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const current = args[i] ?? '';
    const value = args[i + 1];
    if (current === '--') return [...glued, ...args.slice(i)];
    const takesValue = current.startsWith('--') && options[current.slice(2)]?.type === 'string';
    if (takesValue && value !== undefined) {
      glued.push(`${current}=${value}`);
      i++;
    } else {
      glued.push(current);
    }
  }
  return glued;
}

// util.parseArgs only names the first letter of an unknown short option ("-5% faster" gives "5").
function unknownOption(error: unknown, args: string[], options: ParseArgsOptionsConfig): Error | null {
  if (!(error instanceof Error && 'code' in error && error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION')) return null;
  const end = args.indexOf('--');
  const token = (end < 0 ? args : args.slice(0, end)).find(
    (value) => value.startsWith('-') && value !== '-' && !optionOf(value, options),
  );
  if (token === undefined) return null;
  if (/^--?[a-z][\w-]*(=|$)/i.test(token)) return new StripbayError('invalid', `Unknown option "${token}"`);
  return new DashValue(token, valuesLast(args, options));
}

// The arguments with the options first, then --, then the values from the first one starting with "-".
function valuesLast(args: string[], options: ParseArgsOptionsConfig): string[] {
  const flags: string[] = [];
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const current = args[i] ?? '';
    if (current === '--') {
      values.push(...args.slice(i + 1));
      break;
    }
    const option = optionOf(current, options);
    if (!option) values.push(current);
    else if (option.type === 'string' && !current.includes('=') && i + 1 < args.length)
      flags.push(current, args[++i] ?? '');
    else flags.push(current);
  }
  const dash = values.findIndex((value) => value.startsWith('-'));
  return dash < 0 ? [...values, ...flags] : [...values.slice(0, dash), ...flags, '--', ...values.slice(dash)];
}

// The config of a known option written as --name, --name=value or -x.
function optionOf(value: string, options: ParseArgsOptionsConfig): ParseArgsOptionsConfig[string] | undefined {
  if (value.startsWith('--')) return options[value.slice(2).split('=')[0] ?? ''];
  if (value.length !== 2 || !value.startsWith('-')) return undefined;
  return Object.values(options).find((option) => option.short === value.slice(1));
}

// URLs may contain "::" (IPv6 hosts), labels rarely do: split on the last one, when it ends a URL.
function splitLink(value: string): [string, string] {
  const at = value.lastIndexOf('::');
  return at >= 0 && isHttpUrl(value.slice(0, at)) ? [value.slice(0, at), value.slice(at + 2).trim()] : [value, ''];
}

function splitPair(value: string): [string, string] {
  const at = value.indexOf('::');
  return at < 0 ? [value, ''] : [value.slice(0, at), value.slice(at + 2).trim()];
}
