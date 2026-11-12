import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { nowIso, type Store } from './db';
import { DocketError } from './errors';
import { MERGE_BLOCKED_SQL } from './prs';
import { APP_COLORS, type App, type AppPatch, type AppWithCounts, type NewApp, type TicketStatus } from './types';
import { parseStringList, requireText } from './validate';

export function listApps(store: Store): App[] {
  return store.db.query<AppRow, []>('SELECT * FROM apps ORDER BY key').all().map(toApp);
}

export function listAppsWithCounts(store: Store): AppWithCounts[] {
  const rows = store.db
    .query<{ app: string; status: TicketStatus; n: number }, []>(
      'SELECT app, status, count(*) AS n FROM tickets GROUP BY app, status',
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
  return listApps(store).map((app) => {
    const counts = emptyCounts();
    for (const row of rows) if (row.app === app.key) counts[row.status] = row.n;
    return { ...app, counts, unmerged: unmerged.get(app.key) ?? 0 };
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
  if (!row) throw new DocketError('not_found', `Unknown app "${ref}"${knownApps(store)}`);
  return toApp(row);
}

// The app given explicitly, or else the one whose registered path is the longest prefix of cwd.
export function resolveApp(store: Store, ref: string | undefined, cwd: string): App {
  if (ref) return getApp(store, ref);
  const app = inferApp(store, cwd);
  if (!app) throw new DocketError('invalid', `No app is registered for ${cwd}: pass the app key${knownApps(store)}`);
  return app;
}

// ", apps: loto, stoic" for error messages, or how to register the first one.
function knownApps(store: Store): string {
  const keys = listApps(store).map((app) => app.key);
  if (!keys.length) return ', no app is registered yet (docket app add)';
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

export function createApp(store: Store, input: NewApp): App {
  const key = requireText(input.key, 'App key').toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(key)) {
    throw new DocketError('invalid', `Invalid app key "${key}": use lowercase letters, digits, "-" or "_"`);
  }
  const prefix = checkPrefix(input.prefix);
  const exists = store.db
    .query<{ key: string }, [string, string]>('SELECT key FROM apps WHERE key = ? OR prefix = ?')
    .get(key, prefix);
  if (exists) throw new DocketError('conflict', `An app already uses the key "${key}" or the prefix "${prefix}"`);
  const appCount = store.db.query<{ n: number }, []>('SELECT count(*) AS n FROM apps').get()?.n ?? 0;
  store.db
    .query(
      `INSERT INTO apps (key, name, prefix, color, description, paths, private, manual_merge, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      key,
      requireText(input.name, 'App name'),
      prefix,
      input.color === undefined ? (APP_COLORS[appCount % APP_COLORS.length] ?? '#6366f1') : checkColor(input.color),
      input.description?.trim() ?? '',
      JSON.stringify((input.paths ?? []).map(normalizePath)),
      input.private ? 1 : 0,
      input.manualMerge ? 1 : 0,
      nowIso(),
    );
  return getApp(store, key);
}

export function updateApp(store: Store, ref: string, patch: AppPatch): App {
  const app = getApp(store, ref);
  const next: App = {
    ...app,
    name: patch.name === undefined ? app.name : requireText(patch.name, 'App name'),
    color: patch.color === undefined ? app.color : checkColor(patch.color),
    description: patch.description === undefined ? app.description : patch.description.trim(),
    paths: patch.paths === undefined ? app.paths : patch.paths.map(normalizePath),
    private: patch.private ?? app.private,
    manualMerge: patch.manualMerge ?? app.manualMerge,
  };
  store.db
    .query(
      `UPDATE apps SET name = ?, color = ?, description = ?, paths = ?, private = ?, manual_merge = ?
       WHERE key = ?`,
    )
    .run(
      next.name,
      next.color,
      next.description,
      JSON.stringify(next.paths),
      next.private ? 1 : 0,
      next.manualMerge ? 1 : 0,
      app.key,
    );
  return next;
}

// Only an app without tickets can go: ticket ids carry its prefix and must stay unique for good.
export function deleteApp(store: Store, ref: string): void {
  const app = getApp(store, ref);
  const { changes } = store.db
    .query('DELETE FROM apps WHERE key = ? AND NOT EXISTS (SELECT 1 FROM tickets WHERE app = ?)')
    .run(app.key, app.key);
  if (!changes)
    throw new DocketError('conflict', `App "${app.key}" still has tickets: only an empty app can be deleted`);
}

interface AppRow {
  key: string;
  name: string;
  prefix: string;
  color: string;
  description: string;
  paths: string;
  private: number;
  manual_merge: number;
  next_seq: number;
  created_at: string;
}

function toApp(row: AppRow): App {
  return {
    key: row.key,
    name: row.name,
    prefix: row.prefix,
    color: row.color,
    description: row.description,
    paths: parseStringList(row.paths),
    private: row.private === 1,
    manualMerge: row.manual_merge === 1,
    createdAt: row.created_at,
  };
}

function emptyCounts(): Record<TicketStatus, number> {
  return { backlog: 0, todo: 0, doing: 0, blocked: 0, review: 0, done: 0, dropped: 0 };
}

function checkPrefix(value: string): string {
  const prefix = value.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,11}$/.test(prefix)) {
    throw new DocketError('invalid', `Invalid prefix "${value}": 1 to 12 letters or digits, starting with a letter`);
  }
  return prefix;
}

function checkColor(value: string): string {
  const color = value.trim().toLowerCase();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(color)) {
    throw new DocketError('invalid', `Invalid color "${value}", expected #rgb or #rrggbb`);
  }
  return color;
}

// Absolute, symlink-free form, so it compares with process.cwd() (which is always physical).
function normalizePath(path: string): string {
  const expanded = path === '~' ? homedir() : path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
  const absolute = resolve(expanded);
  return existsSync(absolute) ? realpathSync(absolute) : absolute;
}
