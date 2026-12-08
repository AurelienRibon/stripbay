import { workingByApp } from '../core/agents';
import { createApp, getApp, listAppsWithCounts, updateApp } from '../core/apps';
import { openStore } from '../core/db';
import { StripbayError } from '../core/errors';
import { readLiveSessions } from '../core/live';
import type { App, TagEdit } from '../core/types';
import { arg, expectPositionals, JSON_OPTION, parseCommand } from './args';
import { formatApps, toJson } from './format';
import { usageOf } from './help';

interface AppFlags {
  key?: string;
  name?: string;
  prefix?: string;
  color?: string;
  path?: string[];
  private?: boolean;
  public?: boolean;
  'manual-merge'?: boolean;
  'auto-merge'?: boolean;
  tag?: string[];
  'rename-tag'?: string[];
}

export function apps(args: string[]): string {
  const { values, positionals } = parseCommand(args, JSON_OPTION);
  expectPositionals('apps', positionals, 0, 0);
  const store = openStore();
  const list = listAppsWithCounts(store, workingByApp(store, readLiveSessions()));
  return values.json ? toJson(list) : formatApps(list);
}

// stripbay app add|edit <key> ...
export function app(args: string[]): string {
  const { values, positionals } = parseCommand(args, {
    key: { type: 'string' },
    name: { type: 'string' },
    prefix: { type: 'string' },
    color: { type: 'string' },
    path: { type: 'string', multiple: true },
    private: { type: 'boolean' },
    public: { type: 'boolean' },
    'manual-merge': { type: 'boolean' },
    'auto-merge': { type: 'boolean' },
    tag: { type: 'string', multiple: true },
    'rename-tag': { type: 'string', multiple: true },
  });
  expectPositionals('app', positionals, 2, 2);
  const action = arg(positionals, 0);
  const key = arg(positionals, 1);
  if (action === 'add') return addApp(key, values);
  if (action === 'edit') return editApp(key, values);
  throw new StripbayError('invalid', usageOf('app'));
}

function addApp(key: string, flags: AppFlags): string {
  if (flags.key !== undefined) throw new StripbayError('invalid', 'The key of a new app is its first argument');
  const created = createApp(openStore(), {
    key,
    name: flags.name ?? '',
    prefix: flags.prefix ?? '',
    color: flags.color,
    paths: flags.path,
    private: privacyOf(flags),
    manualMerge: manualMergeOf(flags),
    tags: flags.tag,
  });
  return `Created app ${created.key}, tickets will be ${created.prefix}-1, ${created.prefix}-2...`;
}

function editApp(key: string, flags: AppFlags): string {
  const store = openStore();
  const before = getApp(store, key);
  const updated = updateApp(store, key, {
    key: flags.key,
    prefix: flags.prefix,
    name: flags.name,
    color: flags.color,
    paths: flags.path,
    private: privacyOf(flags),
    manualMerge: manualMergeOf(flags),
    tags: tagEditsOf(flags, before),
  });
  if (updated.prefix === before.prefix) return `Updated app ${updated.key}`;
  return `Updated app ${updated.key}, tickets are now ${updated.prefix}-1, ${updated.prefix}-2...`;
}

// --tag gives the whole list, --rename-tag <old>:<new> renames tags in the current one. Undefined when neither
// is given.
function tagEditsOf(flags: AppFlags, app: App): TagEdit[] | undefined {
  const renames = flags['rename-tag'];
  if (flags.tag && renames) throw new StripbayError('invalid', 'Use either --tag or --rename-tag, not both');
  if (flags.tag) return flags.tag.map((name) => ({ name }));
  if (!renames) return undefined;
  const edits = app.tags.map((tag): TagEdit => ({ name: tag.name, from: tag.name }));
  for (const rename of renames) {
    const [from = '', name = '', ...rest] = rename.split(':').map((part) => part.trim().toLowerCase());
    const edit = edits.find((candidate) => candidate.from === from);
    if (!edit || !name || rest.length) {
      throw new StripbayError(
        'invalid',
        `Invalid --rename-tag "${rename}": expected <tag>:<new name>, tags: ${tagList(app)}`,
      );
    }
    edit.name = name;
  }
  return edits;
}

function tagList(app: App): string {
  return app.tags.map((tag) => tag.name).join(', ') || 'none';
}

// --manual-merge or --auto-merge, undefined when neither is given.
function manualMergeOf(flags: AppFlags): boolean | undefined {
  if (flags['manual-merge'] && flags['auto-merge']) {
    throw new StripbayError('invalid', 'Use either --manual-merge or --auto-merge, not both');
  }
  if (flags['manual-merge']) return true;
  return flags['auto-merge'] ? false : undefined;
}

// --private or --public, undefined when neither is given.
function privacyOf(flags: AppFlags): boolean | undefined {
  if (flags.private && flags.public) throw new StripbayError('invalid', 'Use either --private or --public, not both');
  if (flags.private) return true;
  return flags.public ? false : undefined;
}
