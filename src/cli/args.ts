import { resolve } from 'node:path';
import type { Attachment } from '../core/artifacts';
import { DocketError } from '../core/errors';
import { usageOf } from './help';

// A CLI command: receives the arguments after its name, returns the text to print.
export type Command = (args: string[]) => string | void | Promise<string | void>;

export const JSON_OPTION = { json: { type: 'boolean' } } as const;

export const BODY_OPTIONS = { body: { type: 'string' }, 'body-file': { type: 'string' } } as const;

export const ATTACH_OPTIONS = {
  attach: { type: 'string', multiple: true },
  link: { type: 'string', multiple: true },
} as const;

export function expectPositionals(command: string, positionals: string[], min: number, max: number): void {
  if (positionals.length < min || positionals.length > max) throw new DocketError('invalid', usageOf(command));
}

// The positional at index, which expectPositionals guaranteed to exist.
export function arg(positionals: string[], index: number): string {
  const value = positionals[index];
  if (value === undefined) throw new Error(`Missing positional argument ${index}`);
  return value;
}

export async function readBody(values: { body?: string; 'body-file'?: string }): Promise<string | undefined> {
  if (values.body !== undefined && values['body-file'] !== undefined) {
    throw new DocketError('invalid', 'Use either --body or --body-file, not both');
  }
  const file = values['body-file'];
  if (file === undefined) return values.body;
  if (file === '-') return Bun.stdin.text();
  const source = Bun.file(resolve(file));
  if (!(await source.exists())) throw new DocketError('invalid', `Cannot read --body-file ${file}`);
  return source.text();
}

// --attach <path>[::<caption>] and --link <url>[::<label>], paths relative to the cwd.
export function readAttachments(values: { attach?: string[]; link?: string[] }): Attachment[] {
  const files = (values.attach ?? []).map((value): Attachment => {
    const [path, caption] = splitPair(value);
    return { type: 'file', path: resolve(path), caption };
  });
  const links = (values.link ?? []).map((value): Attachment => {
    const [url, label] = splitPair(value);
    return { type: 'link', url, label };
  });
  return [...files, ...links];
}

function splitPair(value: string): [string, string] {
  const at = value.indexOf('::');
  return at < 0 ? [value, ''] : [value.slice(0, at), value.slice(at + 2).trim()];
}
