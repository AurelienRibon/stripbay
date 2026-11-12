import { createApp, listAppsWithCounts, updateApp } from '../core/apps';
import { openStore } from '../core/db';
import { DocketError } from '../core/errors';
import { arg, expectPositionals, JSON_OPTION, parseCommand } from './args';
import { formatApps, toJson } from './format';
import { usageOf } from './help';

interface AppFlags {
  name?: string;
  prefix?: string;
  color?: string;
  path?: string[];
  desc?: string;
  private?: boolean;
  public?: boolean;
  'manual-merge'?: boolean;
  'auto-merge'?: boolean;
}

export function apps(args: string[]): string {
  const { values, positionals } = parseCommand(args, JSON_OPTION);
  expectPositionals('apps', positionals, 0, 0);
  const list = listAppsWithCounts(openStore());
  return values.json ? toJson(list) : formatApps(list);
}

// docket app add|edit <key> ...
export function app(args: string[]): string {
  const { values, positionals } = parseCommand(args, {
    name: { type: 'string' },
    prefix: { type: 'string' },
    color: { type: 'string' },
    path: { type: 'string', multiple: true },
    desc: { type: 'string' },
    private: { type: 'boolean' },
    public: { type: 'boolean' },
    'manual-merge': { type: 'boolean' },
    'auto-merge': { type: 'boolean' },
  });
  expectPositionals('app', positionals, 2, 2);
  const action = arg(positionals, 0);
  const key = arg(positionals, 1);
  if (action === 'add') return addApp(key, values);
  if (action === 'edit') return editApp(key, values);
  throw new DocketError('invalid', usageOf('app'));
}

function addApp(key: string, flags: AppFlags): string {
  const created = createApp(openStore(), {
    key,
    name: flags.name ?? '',
    prefix: flags.prefix ?? '',
    color: flags.color,
    description: flags.desc,
    paths: flags.path,
    private: privacyOf(flags),
    manualMerge: manualMergeOf(flags),
  });
  return `Created app ${created.key}, tickets will be ${created.prefix}-1, ${created.prefix}-2...`;
}

function editApp(key: string, flags: AppFlags): string {
  if (flags.prefix !== undefined) throw new DocketError('invalid', 'The prefix cannot change: ticket ids use it');
  const updated = updateApp(openStore(), key, {
    name: flags.name,
    color: flags.color,
    description: flags.desc,
    paths: flags.path,
    private: privacyOf(flags),
    manualMerge: manualMergeOf(flags),
  });
  return `Updated app ${updated.key}`;
}

// --manual-merge or --auto-merge, undefined when neither is given.
function manualMergeOf(flags: AppFlags): boolean | undefined {
  if (flags['manual-merge'] && flags['auto-merge']) {
    throw new DocketError('invalid', 'Use either --manual-merge or --auto-merge, not both');
  }
  if (flags['manual-merge']) return true;
  return flags['auto-merge'] ? false : undefined;
}

// --private or --public, undefined when neither is given.
function privacyOf(flags: AppFlags): boolean | undefined {
  if (flags.private && flags.public) throw new DocketError('invalid', 'Use either --private or --public, not both');
  if (flags.private) return true;
  return flags.public ? false : undefined;
}
