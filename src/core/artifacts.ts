import {
  closeSync,
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { opensInTab, PLAIN_TEXT } from './artifact-rules';
import type { Store } from './db';
import { StripbayError } from './errors';
import { loopOf } from './loop';
import type { Artifact, ArtifactKind, Loop } from './types';
import { isHttpUrl } from './validate';

// Something to attach to an event: a file or a folder to copy (CLI), uploaded bytes (HTTP), or an external link.
export type Attachment = FileAttachment | BytesAttachment | LinkAttachment;
export type FileAttachment = { type: 'file'; path: string; caption: string };
export type BytesAttachment = { type: 'bytes'; name: string; data: Uint8Array; caption: string };
export type LinkAttachment = { type: 'link'; url: string; label: string };

const TEXT_SNIFF_BYTES = 8192;

// A folder is attached whole and opens at its index.html: a page with the scripts, data and other pages it loads.
const FOLDER_INDEX = 'index.html';
// Keeps a folder that holds a whole project (node_modules, builds) out of the data dir.
const MAX_FOLDER_MB = 50;

const KIND_BY_EXTENSION: ReadonlyMap<string, ArtifactKind> = new Map([
  ...['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'].map((ext) => [ext, 'image'] as const),
  ...['mp4', 'webm', 'mov', 'm4v'].map((ext) => [ext, 'video'] as const),
  ...['html', 'htm'].map((ext) => [ext, 'html'] as const),
]);

// Fails before anything is written when an attachment cannot be stored.
export function checkAttachments(attachments: Attachment[]): void {
  for (const attachment of attachments) {
    if (attachment.type === 'file') checkCopyable(attachment.path);
    if (attachment.type === 'link' && !isHttpUrl(attachment.url)) {
      throw new StripbayError('invalid', `Invalid link "${attachment.url}": expected an http(s) URL`);
    }
  }
}

// The name the artifact of an attachment takes.
export function attachmentName(attachment: Attachment): string {
  if (attachment.type === 'link') return attachment.label || attachment.url;
  return attachment.type === 'file' ? basename(attachment.path) : attachment.name;
}

// Copies the files into <home>/artifacts/<ticketId>/ and records them. Must run inside the event's
// transaction; written files are removed again if recording fails.
export function storeAttachments(
  store: Store,
  ticketId: string,
  eventId: number,
  attachments: Attachment[],
  at: string,
): void {
  const written: string[] = [];
  try {
    for (const attachment of attachments) {
      if (attachment.type === 'link') {
        insertArtifact(store, ticketId, eventId, linkValues(attachment), at);
        continue;
      }
      const file = writeFile(store.home, ticketId, eventId, attachment);
      written.push(file.path);
      insertArtifact(store, ticketId, eventId, file, at);
    }
  } catch (error) {
    for (const path of written) rmSync(path, { recursive: true, force: true });
    throw error;
  }
}

export function artifactsByEvent(store: Store, eventIds: number[]): Map<number, Artifact[]> {
  const rows = store.db
    .query<ArtifactRow, [string]>(
      `${SELECT_ARTIFACTS} WHERE a.event_id IN (SELECT value FROM json_each(?)) ORDER BY a.id`,
    )
    .all(JSON.stringify(eventIds));
  const byEvent = new Map<number, Artifact[]>();
  for (const row of rows)
    byEvent.set(row.event_id, [...(byEvent.get(row.event_id) ?? []), toArtifact(store.home, row)]);
  return byEvent;
}

export function ticketArtifacts(store: Store, ticketId: string): Artifact[] {
  return store.db
    .query<ArtifactRow, [string]>(`${SELECT_ARTIFACTS} WHERE a.ticket_id = ? ORDER BY a.id`)
    .all(ticketId)
    .map((row) => toArtifact(store.home, row));
}

export function getArtifact(store: Store, id: number): Artifact {
  const row = store.db.query<ArtifactRow, [number]>(`${SELECT_ARTIFACTS} WHERE a.id = ?`).get(id);
  if (!row) throw new StripbayError('not_found', `Artifact ${id} not found`);
  return toArtifact(store.home, row);
}

export function removeTicketArtifacts(store: Store, ticketId: string): void {
  rmSync(ticketArtifactsDir(store.home, ticketId), { recursive: true, force: true });
}

// Follows a ticket renamed with its app's prefix.
export function moveTicketArtifacts(home: string, fromId: string, toId: string): void {
  const from = ticketArtifactsDir(home, fromId);
  if (existsSync(from)) renameSync(from, ticketArtifactsDir(home, toId));
}

// Stored files live at <home><url>: the URL path mirrors the layout of the data dir.
export function artifactPath(home: string, artifact: Artifact): string | null {
  return artifact.kind === 'link' ? null : join(home, decodeURIComponent(artifact.url));
}

// What Stripbay keeps for the artifact, to copy or delete it whole: its file, or the folder it was attached as.
export function artifactStorage(home: string, artifact: Artifact): string | null {
  return artifact.kind === 'link' ? null : storedEntry(home, artifact.url);
}

// The copy of a stored file its thumbnails show (server/thumbnails.ts), in a hidden folder beside it: it goes with
// the folder of its ticket or app, and with the file when that one is deleted alone.
export function thumbnailPath(path: string): string {
  return join(dirname(path), '.thumbnails', basename(path));
}

// The file or folder a stored URL points into: /artifacts/<ticket>/<entry>/... or /pins/<app>/<entry>/...
export function storedEntry(home: string, url: string): string {
  return join(home, ...decodeURIComponent(url).split('/').slice(1, 4));
}

// The URL path of a file stored under `root`, its folder kept as it is.
export function storedUrl(root: string, file: string): string {
  return `${root}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

// The file an entry of `dir` opens at: itself, or the index.html of a folder.
export function entryFile(dir: string, entry: string): string {
  return isFolder(join(dir, entry)) ? `${entry}/${FOLDER_INDEX}` : entry;
}

// Copies a file, or a folder and all it holds. Links are copied as what they point to: nothing stored points out.
export function copyStored(source: string, target: string): void {
  cpSync(source, target, { recursive: true, dereference: true, mode: constants.COPYFILE_FICLONE });
}

export function ticketArtifactsDir(home: string, ticketId: string): string {
  return join(home, 'artifacts', ticketId);
}

// How a stored video loops, null for one to play as a video and for anything else.
export function storedLoop(kind: ArtifactKind, path: string | null): Loop | null {
  return kind === 'video' && path ? loopOf(path) : null;
}

export function artifactKind(fileName: string): ArtifactKind {
  return KIND_BY_EXTENSION.get(extname(fileName).slice(1).toLowerCase()) ?? 'file';
}

// The type a stored file is served with: the one of its extension when a browser tab shows it, plain text
// for any other text (code, Markdown, CSV, JSONL...) so that it shows too, whatever its extension.
export function artifactMime(path: string): string {
  const type = Bun.file(path).type;
  return opensInTab(type) || !isUtf8Text(path) ? type : PLAIN_TEXT;
}

// Each artifact with its pin, when it has one.
const SELECT_ARTIFACTS = 'SELECT a.*, p.id AS pin_id FROM artifacts a LEFT JOIN pins p ON p.artifact_id = a.id';

interface ArtifactRow {
  id: number;
  event_id: number;
  ticket_id: string;
  kind: ArtifactKind;
  name: string;
  caption: string;
  file: string | null;
  link: string | null;
  mime: string | null;
  size: number | null;
  created_at: string;
  pin_id: number | null;
}

// The columns of a new artifact row that depend on what is attached.
type ArtifactValues = Pick<ArtifactRow, 'kind' | 'name' | 'caption' | 'file' | 'link' | 'mime' | 'size'>;
type StoredFile = ArtifactValues & { path: string };

function toArtifact(home: string, row: ArtifactRow): Artifact {
  return {
    id: row.id,
    eventId: row.event_id,
    ticketId: row.ticket_id,
    kind: row.kind,
    name: row.name,
    caption: row.caption,
    url: row.file === null ? (row.link ?? '') : storedUrl(`/artifacts/${row.ticket_id}`, row.file),
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at,
    pinId: row.pin_id,
    loop: storedLoop(row.kind, row.file && join(ticketArtifactsDir(home, row.ticket_id), row.file)),
  };
}

function linkValues(link: LinkAttachment): ArtifactValues {
  return {
    kind: 'link',
    name: attachmentName(link),
    caption: '',
    file: null,
    link: link.url,
    mime: null,
    size: null,
  };
}

function writeFile(
  home: string,
  ticketId: string,
  eventId: number,
  attachment: FileAttachment | BytesAttachment,
): StoredFile {
  const name = attachmentName(attachment);
  const dir = ticketArtifactsDir(home, ticketId);
  mkdirSync(dir, { recursive: true });
  const entry = freeName(dir, `${eventId}-${sanitize(name)}`);
  const path = join(dir, entry);
  if (attachment.type === 'file') copyStored(attachment.path, path);
  else writeFileSync(path, attachment.data);
  const file = entryFile(dir, entry);
  const kind = file === entry ? artifactKind(name) : 'html';
  const mime = artifactMime(join(dir, file));
  return { kind, name, caption: attachment.caption, file, link: null, mime, size: storedSize(path), path };
}

function insertArtifact(store: Store, ticketId: string, eventId: number, values: ArtifactValues, at: string): void {
  store.db
    .query(
      `INSERT INTO artifacts (event_id, ticket_id, kind, name, caption, file, link, mime, size, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      eventId,
      ticketId,
      values.kind,
      values.name,
      values.caption,
      values.file,
      values.link,
      values.mime,
      values.size,
      at,
    );
}

// Keeps stored names to a safe charset so they can be used verbatim on disk and in URLs. The extension
// is cleaned on its own and always kept: it decides the type the file is served with.
export function sanitize(name: string): string {
  const ext = extname(name);
  const clean = (part: string) => part.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '');
  const stem = clean(name.slice(0, name.length - ext.length)).slice(0, 80) || 'file';
  const suffix = clean(ext.slice(1)).slice(0, 16);
  return suffix ? `${stem}.${suffix}` : stem;
}

export function freeName(dir: string, wanted: string): string {
  const ext = extname(wanted);
  const stem = wanted.slice(0, wanted.length - ext.length);
  let candidate = wanted;
  for (let n = 2; existsSync(join(dir, candidate)); n++) candidate = `${stem}-${n}${ext}`;
  return candidate;
}

// Text when its first bytes are valid UTF-8 without NUL, the way git tells text from binary.
function isUtf8Text(path: string): boolean {
  const head = new Uint8Array(TEXT_SNIFF_BYTES);
  const fd = openSync(path, 'r');
  try {
    const bytes = head.subarray(0, readSync(fd, head));
    if (bytes.includes(0)) return false;
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }); // a character cut at the end is fine
    return true;
  } catch {
    return false;
  } finally {
    closeSync(fd);
  }
}

// A readable file, or a folder that opens at its index.html and holds no more than a page needs.
function checkCopyable(path: string): void {
  if (isFile(path)) return;
  if (!isFolder(path)) throw new StripbayError('invalid', `Cannot attach ${path}: not a readable file or folder`);
  if (!isFile(join(path, FOLDER_INDEX))) {
    throw new StripbayError('invalid', `Cannot attach the folder ${path}: it has no ${FOLDER_INDEX} to open at`);
  }
  if (storedSize(path) > MAX_FOLDER_MB * 1024 * 1024) {
    throw new StripbayError('invalid', `Cannot attach the folder ${path}: over ${MAX_FOLDER_MB} MB`);
  }
}

// The bytes of a file, or of all the files of a folder.
function storedSize(path: string): number {
  if (!isFolder(path)) return statSync(path).size;
  return readdirSync(path, { recursive: true, encoding: 'utf8' })
    .map((relative) => statSync(join(path, relative)))
    .reduce((total, stat) => total + (stat.isFile() ? stat.size : 0), 0);
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
