import { existsSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { moveTicketArtifacts } from './artifacts';
import { USER } from './context';
import { nowIso, referencesTo, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { insertEvent } from './events';
import { isListening } from './listeners';
import { APP_COLORS, leastUsedColor } from './palette';
import { movePins, removePins } from './pins';
import { parsePrUrl } from './pr-rules';
import { MERGE_BLOCKED_SQL } from './prs';
import { openRequestSql } from './requests';
import { isWaitingStatus } from './status-rules';
import { colorTags, inAppOrder, retagApp, tagChangeTitle, tagNames, type Retag } from './tag-rules';
import {
  type App,
  type AppPatch,
  type AppTag,
  type AppWithCounts,
  type NewApp,
  type TicketStatus,
  type WaitingStatus,
} from './types';
import { isRecord, parseStringList, requireText } from './validate';

export function listApps(store: Store): App[] {
  return store.db.query<AppRow, []>('SELECT * FROM apps ORDER BY key').all().map(toApp);
}

// `working` holds how many agents work in each app, by key (workingByApp).
export function listAppsWithCounts(store: Store, working: ReadonlyMap<string, number>): AppWithCounts[] {
  const rows = store.db
    .query<{ app: string; status: TicketStatus; n: number; waiting: number }, []>(
      'SELECT app, status, count(*) AS n, count(waiting) AS waiting FROM tickets GROUP BY app, status',
    )
    .all();
  const unmerged = new Map(
    store.db
      .query<{ app: string; n: number }, []>(
        `SELECT t.app, count(*) AS n FROM tickets t WHERE ${MERGE_BLOCKED_SQL} GROUP BY t.app`,
      )
      .all()
      .map((row) => [row.app, row.n]),
  );
  const requests = new Map(
    store.db
      .query<{ app: string; n: number }, []>(
        `SELECT t.app, count(*) AS n FROM events r JOIN tickets t ON t.id = r.ticket_id
         WHERE ${openRequestSql('r')} GROUP BY t.app`,
      )
      .all()
      .map((row) => [row.app, row.n]),
  );
  const tagged = store.db
    .query<{ app: string; tag: string; n: number }, []>(
      'SELECT t.app, j.value AS tag, count(*) AS n FROM tickets t, json_each(t.tags) j GROUP BY t.app, j.value',
    )
    .all();
  const former = store.db
    .query<{ app: string; prefix: string }, []>('SELECT app, prefix FROM former_prefixes ORDER BY prefix')
    .all();
  const pullsUrls = latestPullsUrls(store);
  return listApps(store).map((app) => {
    const counts = emptyCounts();
    const waiting: Record<WaitingStatus, number> = { review: 0, blocked: 0 };
    for (const row of rows.filter((row) => row.app === app.key)) {
      counts[row.status] = row.n;
      if (isWaitingStatus(row.status)) waiting[row.status] = row.waiting;
    }
    const formerPrefixes = former.filter((row) => row.app === app.key).map((row) => row.prefix);
    const tagCounts = Object.fromEntries(tagged.filter((row) => row.app === app.key).map((row) => [row.tag, row.n]));
    return {
      ...app,
      counts,
      waiting,
      unmerged: unmerged.get(app.key) ?? 0,
      requests: requests.get(app.key) ?? 0,
      working: working.get(app.key) ?? 0,
      formerPrefixes,
      pullsUrl: pullsUrls.get(app.key) ?? null,
      tagCounts,
    };
  });
}

// Finds an app by key or prefix, case-insensitive. A key match wins over a prefix match.
export function getApp(store: Store, ref: string): App {
  const row = store.db
    .query<AppRow, [string, string, string]>(
      `SELECT * FROM apps WHERE lower(key) = lower(?) OR upper(prefix) = upper(?)
       ORDER BY lower(key) = lower(?) DESC LIMIT 1`,
    )
    .get(ref, ref, ref);
  if (!row) throw new StripbayError('not_found', `Unknown app "${ref}"${knownApps(store)}`);
  return toApp(row);
}

// The app given explicitly, or else the one whose registered path is the longest prefix of cwd.
export function resolveApp(store: Store, ref: string | undefined, cwd: string): App {
  if (ref) return getApp(store, ref);
  const app = inferApp(store, cwd);
  if (!app) throw new StripbayError('invalid', `No app is registered for ${cwd}: pass the app key${knownApps(store)}`);
  return app;
}

// ", apps: luck, storm" for error messages, or how to register the first one.
function knownApps(store: Store): string {
  const keys = listApps(store).map((app) => app.key);
  if (!keys.length) return ', no app is registered yet (stripbay app add)';
  return `, apps: ${keys.join(', ')}`;
}

export function inferApp(store: Store, cwd: string): App | null {
  const dir = normalizePath(cwd);
  let best: { app: App; length: number } | null = null;
  for (const app of listApps(store)) {
    for (const path of app.paths) {
      const matches = dir === path || dir.startsWith(path.endsWith(sep) ? path : path + sep);
      if (matches && (!best || path.length > best.length)) best = { app, length: path.length };
    }
  }
  return best?.app ?? null;
}

// The folder the agents of the app work in: its first one still there. Null when none is.
export function appFolder(app: App): string | null {
  return app.paths.find((path) => existsSync(path)) ?? null;
}

export function createApp(store: Store, input: NewApp): App {
  const prefix = checkPrefix(input.prefix);
  const key = checkKey(input.key);
  checkFree(store, key, prefix, null);
  const usedColors = store.db
    .query<{ color: string }, []>('SELECT color FROM apps')
    .all()
    .map((row) => row.color);
  store.db
    .query(
      `INSERT INTO apps (key, name, prefix, color, paths, private, manual_merge, tags, agent_instructions, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      key,
      requireText(input.name, 'App name'),
      prefix,
      input.color === undefined ? leastUsedColor(APP_COLORS, usedColors) : checkColor(input.color),
      JSON.stringify(checkPaths(input.paths ?? [], [])),
      input.private ? 1 : 0,
      input.manualMerge ? 1 : 0,
      JSON.stringify(checkTags(colorTags(tagNames(input.tags ?? []), []), [])),
      (input.agentInstructions ?? '').trim(),
      nowIso(),
    );
  return getApp(store, key);
}

// A new key or prefix renames the app everywhere: its tickets take the new prefix, and answer to the former one
// too (getTicket). A tag renamed is renamed on its tickets, a tag gone from the list leaves them.
export function updateApp(store: Store, ref: string, patch: AppPatch): App {
  const { app, next, seqs } = writeTx(store, () => {
    const app = getApp(store, ref);
    const retag = patch.tags === undefined ? null : retagApp(app.tags, patch.tags);
    if (retag) checkTags(retag.tags, app.tags);
    const next: App = {
      ...app,
      prefix: patch.prefix === undefined ? app.prefix : checkPrefix(patch.prefix),
      key: patch.key === undefined ? app.key : checkKey(patch.key),
      name: patch.name === undefined ? app.name : requireText(patch.name, 'App name'),
      color: patch.color === undefined ? app.color : checkColor(patch.color),
      paths: patch.paths === undefined ? app.paths : checkPaths(patch.paths, app.paths),
      private: patch.private ?? app.private,
      manualMerge: patch.manualMerge ?? app.manualMerge,
      tags: retag?.tags ?? app.tags,
      agentInstructions: patch.agentInstructions?.trim() ?? app.agentInstructions,
    };
    const seqs = renameApp(store, app, next);
    store.db
      .query(
        `UPDATE apps SET key = ?, prefix = ?, name = ?, color = ?, paths = ?, private = ?,
           manual_merge = ?, tags = ?, agent_instructions = ? WHERE key = ?`,
      )
      .run(
        next.key,
        next.prefix,
        next.name,
        next.color,
        JSON.stringify(next.paths),
        next.private ? 1 : 0,
        next.manualMerge ? 1 : 0,
        JSON.stringify(next.tags),
        next.agentInstructions,
        app.key,
      );
    if (retag) retagTickets(store, next.key, retag);
    return { app, next, seqs };
  });
  for (const seq of seqs) moveTicketArtifacts(store.home, `${app.prefix}-${seq}`, `${next.prefix}-${seq}`);
  if (next.key !== app.key) movePins(store.home, app.key, next.key);
  return next;
}

// Only an app without tickets can go: ticket ids carry its prefix and must stay unique for good.
export function deleteApp(store: Store, ref: string): void {
  const app = getApp(store, ref);
  const { changes } = store.db
    .query('DELETE FROM apps WHERE key = ? AND NOT EXISTS (SELECT 1 FROM tickets WHERE app = ?)')
    .run(app.key, app.key);
  if (!changes)
    throw new StripbayError('conflict', `App "${app.key}" still has tickets: only an empty app can be deleted`);
  removePins(store.home, app.key); // their rows went with the app
}

// The tickets of the app follow its tags renamed and removed, and say so in their timeline. They follow its new
// order of tags too, which changes nothing else.
function retagTickets(store: Store, appKey: string, { tags, renamed, removed }: Retag): void {
  const at = nowIso();
  const tagged = store.db
    .query<{ id: string; tags: string }, [string]>(`SELECT id, tags FROM tickets WHERE app = ? AND tags != '[]'`)
    .all(appKey);
  for (const row of tagged) {
    const before = parseStringList(row.tags);
    const after = inAppOrder(
      before.filter((tag) => !removed.has(tag)).map((tag) => renamed.get(tag) ?? tag),
      tags,
    );
    if (after.join() === before.join()) continue;
    store.db.query('UPDATE tickets SET tags = ? WHERE id = ?').run(JSON.stringify(after), row.id);
    if (after.length === before.length && after.every((tag) => before.includes(tag))) continue;
    store.db.query('UPDATE tickets SET updated_at = ? WHERE id = ?').run(at, row.id);
    const body = before.some((tag) => removed.has(tag)) ? REMOVED_FROM_APP : RENAMED_IN_APP;
    insertEvent(store, row.id, { kind: 'system', title: tagChangeTitle(before, after), body }, USER, at);
  }
}

const REMOVED_FROM_APP = 'Removed from the tags of the app';
const RENAMED_IN_APP = 'Renamed in the tags of the app';

// Rewrites the rows that hold the key or the prefix, before the app row itself changes. Foreign keys are
// checked at commit, once every row agrees again. Returns the seqs of the tickets renamed.
function renameApp(store: Store, from: App, to: App): number[] {
  if (to.key === from.key && to.prefix === from.prefix) return [];
  checkFree(store, to.key, to.prefix, from.key);
  store.db.run('PRAGMA defer_foreign_keys = ON');
  const seqs = to.prefix === from.prefix ? [] : renameTickets(store, from, to.prefix);
  if (to.key !== from.key) {
    for (const ref of referencesTo(store, 'apps')) {
      store.db.query(`UPDATE ${ref.table} SET ${ref.column} = ? WHERE ${ref.column} = ?`).run(to.key, from.key);
    }
  }
  return seqs;
}

// STORM-12 becomes STC-12 in every row that holds it. The former prefix stays the app's while tickets carried it.
function renameTickets(store: Store, app: App, prefix: string): number[] {
  checkNoListener(store, app);
  const seqs = store.db
    .query<{ seq: number }, [string]>('SELECT seq FROM tickets WHERE app = ? ORDER BY seq')
    .all(app.key)
    .map((row) => row.seq);
  for (const ref of [{ table: 'tickets', column: 'id' }, ...referencesTo(store, 'tickets')]) {
    store.db
      .query(`UPDATE ${ref.table} SET ${ref.column} = ? || substr(${ref.column}, ?) WHERE ${ref.column} GLOB ?`)
      .run(prefix, app.prefix.length + 1, `${app.prefix}-[0-9]*`);
  }
  store.db.query('DELETE FROM former_prefixes WHERE prefix = ?').run(prefix);
  if (seqs.length) store.db.query('INSERT INTO former_prefixes (prefix, app) VALUES (?, ?)').run(app.prefix, app.key);
  return seqs;
}

// A `stripbay claim` knows its tickets by id: one listening on a ticket being renamed would lose it, and tell its
// agent to stop.
function checkNoListener(store: Store, app: App): void {
  const listened = store.db
    .query<{ ticket_id: string; listener_pid: number }, [string]>(
      `SELECT s.ticket_id, s.listener_pid FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE t.app = ? AND s.listener_pid IS NOT NULL ORDER BY t.seq`,
    )
    .all(app.key)
    .filter((row) => isListening(row.listener_pid))
    .map((row) => row.ticket_id);
  if (!listened.length) return;
  const ids = [...new Set(listened)].join(', ');
  throw new StripbayError('conflict', `An agent listens on ${ids}: change the prefix once it stops`);
}

// No other app has the key, or the prefix as its own or a former one.
function checkFree(store: Store, key: string, prefix: string, self: string | null): void {
  const taken = store.db
    .query<{ key: string }, [string, string, string, string | null]>(
      `SELECT key FROM apps
       WHERE (key = ? OR prefix = ? OR key IN (SELECT app FROM former_prefixes WHERE prefix = ?)) AND key IS NOT ?`,
    )
    .get(key, prefix, prefix, self);
  if (taken) throw new StripbayError('conflict', `An app already uses the key "${key}" or the prefix "${prefix}"`);
}

interface AppRow {
  key: string;
  name: string;
  prefix: string;
  color: string;
  paths: string;
  private: number;
  manual_merge: number;
  tags: string;
  agent_instructions: string;
  next_seq: number;
  created_at: string;
}

function toApp(row: AppRow): App {
  return {
    key: row.key,
    name: row.name,
    prefix: row.prefix,
    color: row.color,
    paths: parseStringList(row.paths),
    private: row.private === 1,
    manualMerge: row.manual_merge === 1,
    tags: parseAppTags(row.tags),
    agentInstructions: row.agent_instructions,
    createdAt: row.created_at,
  };
}

function parseAppTags(json: string): AppTag[] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    isRecord(item) && typeof item.name === 'string' && typeof item.color === 'string'
      ? [{ name: item.name, color: item.color }]
      : [],
  );
}

// The pull requests page of each app's repository, taken from the PR most recently linked to one of its tickets.
function latestPullsUrls(store: Store): Map<string, string> {
  const rows = store.db
    .query<{ app: string; url: string }, []>(
      `SELECT t.app, l.pr_url AS url FROM ticket_prs l JOIN tickets t ON t.id = l.ticket_id
       ORDER BY l.created_at DESC, l.rowid DESC`,
    )
    .all();
  const urls = new Map<string, string>();
  for (const row of rows) {
    const pr = parsePrUrl(row.url);
    if (pr && !urls.has(row.app)) urls.set(row.app, `https://${pr.host}/${pr.repo}/pull`);
  }
  return urls;
}

function emptyCounts(): Record<TicketStatus, number> {
  return { backlog: 0, todo: 0, doing: 0, blocked: 0, review: 0, done: 0, dropped: 0 };
}

function checkKey(value: string): string {
  const key = requireText(value, 'App key').toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(key)) {
    throw new StripbayError('invalid', `Invalid app key "${key}": use lowercase letters, digits, "-" or "_"`);
  }
  return key;
}

function checkPrefix(value: string): string {
  const prefix = value.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,11}$/.test(prefix)) {
    throw new StripbayError('invalid', `Invalid prefix "${value}": 1 to 12 letters or digits, starting with a letter`);
  }
  return prefix;
}

// A tag new to the app is a word or two joined by "-", "_" or "."; "none" stands for no tag in the timeline
// (tag-rules.ts). Returns the tags.
function checkTags(tags: AppTag[], current: AppTag[]): AppTag[] {
  const known = new Set(current.map((tag) => tag.name));
  const invalid = tags.find(({ name }) => !known.has(name) && (!TAG_NAME.test(name) || name === 'none'));
  if (invalid) {
    throw new StripbayError('invalid', `Invalid tag "${invalid.name}": up to 24 letters, digits, "-", "_" or "."`);
  }
  return tags;
}

const TAG_NAME = /^[\p{Ll}\p{N}][\p{Ll}\p{N}._-]{0,23}$/u;

function checkColor(value: string): string {
  const color = value.trim().toLowerCase();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(color)) {
    throw new StripbayError('invalid', `Invalid color "${value}", expected #rgb or #rrggbb`);
  }
  return color;
}

// The folders of the app, each one there on this machine: a path mistyped would leave its agents nowhere to work.
// One the app already has stays, gone or not.
function checkPaths(paths: string[], current: string[]): string[] {
  return paths.map((path) => {
    const folder = normalizePath(path);
    if (!current.includes(folder)) checkFolder(path, folder);
    return folder;
  });
}

function checkFolder(given: string, folder: string): void {
  const found = statSync(folder, { throwIfNoEntry: false });
  if (!found) throw new StripbayError('invalid', `No folder at ${given}: create it first, or correct the path`);
  if (!found.isDirectory()) throw new StripbayError('invalid', `${given} is a file: an app needs a folder`);
}

// Absolute, symlink-free form, so it compares with process.cwd() (which is always physical).
function normalizePath(path: string): string {
  const expanded = path === '~' ? homedir() : path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
  const absolute = resolve(expanded);
  return existsSync(absolute) ? realpathSync(absolute) : absolute;
}
