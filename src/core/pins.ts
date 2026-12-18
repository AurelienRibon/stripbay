import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  artifactStorage,
  copyStored,
  entryFile,
  freeName,
  getArtifact,
  sanitize,
  storedEntry,
  storedLoop,
  storedUrl,
  thumbnailPath,
} from './artifacts';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { givenTitle } from './pin-rules';
import type { Artifact, ArtifactKind, Pin } from './types';

// Pins: the artifacts the owner keeps on the page of their app. Each one is a copy in <home>/pins/<app>/, under the
// name the artifact was given, so that it outlives its ticket. Unpinning deletes that copy, never the original.

// Pins the artifact to the app of its ticket. An artifact already pinned keeps its pin.
export function pinArtifact(store: Store, artifactId: number): Pin {
  const id = writeTx(store, () => {
    const artifact = getArtifact(store, artifactId);
    if (artifact.pinId !== null) return artifact.pinId;
    const app = ticketApp(store, artifact.ticketId);
    const copy = artifact.kind === 'link' ? null : copyArtifact(store.home, app, artifact);
    try {
      return insertPin(store, app, artifact, copy);
    } catch (error) {
      if (copy) rmSync(storedEntry(store.home, storedUrl(`/pins/${app}`, copy)), { recursive: true, force: true });
      throw error;
    }
  });
  return getPin(store, id);
}

// The pins of the app, the latest first.
export function appPins(store: Store, appKey: string): Pin[] {
  return store.db
    .query<PinRow, [string]>('SELECT * FROM pins WHERE app = ? ORDER BY id DESC')
    .all(appKey)
    .map((row) => toPin(store.home, row));
}

export function getPin(store: Store, id: number): Pin {
  const row = store.db.query<PinRow, [number]>('SELECT * FROM pins WHERE id = ?').get(id);
  if (!row) throw new StripbayError('not_found', `Pin ${id} not found`);
  return toPin(store.home, row);
}

// Gives the pin a name of its own on the page of its app, shadowing its caption or file name. An empty name, or its
// own name again, gives it back the one it came with.
export function renamePin(store: Store, id: number, title: string): Pin {
  const pin = getPin(store, id);
  store.db.query('UPDATE pins SET title = ? WHERE id = ?').run(givenTitle(pin, title), id);
  return getPin(store, id);
}

// Deletes the pin and its copy, with its thumbnail: the next copy may take its name. The artifact it was taken from
// stays in its ticket.
export function unpin(store: Store, id: number): void {
  const pin = getPin(store, id);
  store.db.query('DELETE FROM pins WHERE id = ?').run(id);
  if (pin.kind === 'link') return;
  const copy = storedEntry(store.home, pin.url);
  for (const path of [copy, thumbnailPath(copy)]) rmSync(path, { recursive: true, force: true });
}

// The file of a pin, null for a link.
export function pinPath(home: string, pin: Pin): string | null {
  return pin.kind === 'link' ? null : join(home, decodeURIComponent(pin.url));
}

export function pinsDir(home: string, appKey: string): string {
  return join(home, 'pins', appKey);
}

// Follows an app given a new key: the URLs of its pins are made of it.
export function movePins(home: string, fromKey: string, toKey: string): void {
  const from = pinsDir(home, fromKey);
  if (existsSync(from)) renameSync(from, pinsDir(home, toKey));
}

export function removePins(home: string, appKey: string): void {
  rmSync(pinsDir(home, appKey), { recursive: true, force: true });
}

interface PinRow {
  id: number;
  app: string;
  ticket_id: string | null;
  artifact_id: number | null;
  kind: ArtifactKind;
  name: string;
  caption: string;
  title: string | null;
  file: string | null;
  link: string | null;
  mime: string | null;
  size: number | null;
  created_at: string;
}

function toPin(home: string, row: PinRow): Pin {
  return {
    id: row.id,
    app: row.app,
    ticketId: row.ticket_id,
    artifactId: row.artifact_id,
    kind: row.kind,
    name: row.name,
    caption: row.caption,
    title: row.title,
    url: row.file === null ? (row.link ?? '') : storedUrl(`/pins/${row.app}`, row.file),
    mime: row.mime,
    size: row.size,
    pinnedAt: row.created_at,
    loop: storedLoop(row.kind, row.file && join(pinsDir(home, row.app), row.file)),
  };
}

function ticketApp(store: Store, ticketId: string): string {
  const row = store.db.query<{ app: string }, [string]>('SELECT app FROM tickets WHERE id = ?').get(ticketId);
  if (!row) throw new StripbayError('not_found', `Ticket ${ticketId} not found`);
  return row.app;
}

// Copies the file of the artifact, or its folder, among the pins of the app, and returns the file of the copy.
function copyArtifact(home: string, app: string, artifact: Artifact): string {
  const source = artifactStorage(home, artifact);
  if (!source || !existsSync(source)) {
    throw new StripbayError('not_found', `The file of ${artifact.name} is gone from ${artifact.ticketId}`);
  }
  const dir = pinsDir(home, app);
  mkdirSync(dir, { recursive: true });
  const copy = freeName(dir, sanitize(artifact.name));
  copyStored(source, join(dir, copy));
  return entryFile(dir, copy);
}

function insertPin(store: Store, app: string, artifact: Artifact, copy: string | null): number {
  const { lastInsertRowid } = store.db
    .query(
      `INSERT INTO pins (app, ticket_id, artifact_id, kind, name, caption, file, link, mime, size, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      app,
      artifact.ticketId,
      artifact.id,
      artifact.kind,
      artifact.name,
      artifact.caption,
      copy,
      artifact.kind === 'link' ? artifact.url : null,
      artifact.mime,
      artifact.size,
      nowIso(),
    );
  return Number(lastInsertRowid);
}
