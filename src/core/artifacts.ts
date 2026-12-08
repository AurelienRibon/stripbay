import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { opensInTab, PLAIN_TEXT } from './artifact-rules';
import type { Store } from './db';
import { StripbayError } from './errors';
import type { Artifact, ArtifactKind } from './types';
import { isHttpUrl } from './validate';

// Something to attach to an event: a file to copy (CLI), uploaded bytes (HTTP), or an external link.
export type Attachment = FileAttachment | BytesAttachment | LinkAttachment;
export type FileAttachment = { type: 'file'; path: string; caption: string };
export type BytesAttachment = { type: 'bytes'; name: string; data: Uint8Array; caption: string };
export type LinkAttachment = { type: 'link'; url: string; label: string };

const TEXT_SNIFF_BYTES = 8192;

const KIND_BY_EXTENSION: ReadonlyMap<string, ArtifactKind> = new Map([
  ...['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'].map((ext) => [ext, 'image'] as const),
  ...['mp4', 'webm', 'mov', 'm4v'].map((ext) => [ext, 'video'] as const),
  ...['html', 'htm'].map((ext) => [ext, 'html'] as const),
]);

// Fails before anything is written when an attachment cannot be stored.
export function checkAttachments(attachments: Attachment[]): void {
  for (const attachment of attachments) {
    if (attachment.type === 'file' && !isFile(attachment.path)) {
      throw new StripbayError('invalid', `Cannot attach ${attachment.path}: not a readable file`);
    }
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
    for (const path of written) rmSync(path, { force: true });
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
  for (const row of rows) byEvent.set(row.event_id, [...(byEvent.get(row.event_id) ?? []), toArtifact(row)]);
  return byEvent;
}

export function ticketArtifacts(store: Store, ticketId: string): Artifact[] {
  return store.db
    .query<ArtifactRow, [string]>(`${SELECT_ARTIFACTS} WHERE a.ticket_id = ? ORDER BY a.id`)
    .all(ticketId)
    .map(toArtifact);
}

export function getArtifact(store: Store, id: number): Artifact {
  const row = store.db.query<ArtifactRow, [number]>(`${SELECT_ARTIFACTS} WHERE a.id = ?`).get(id);
  if (!row) throw new StripbayError('not_found', `Artifact ${id} not found`);
  return toArtifact(row);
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

export function ticketArtifactsDir(home: string, ticketId: string): string {
  return join(home, 'artifacts', ticketId);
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

function toArtifact(row: ArtifactRow): Artifact {
  return {
    id: row.id,
    eventId: row.event_id,
    ticketId: row.ticket_id,
    kind: row.kind,
    name: row.name,
    caption: row.caption,
    url: row.file === null ? (row.link ?? '') : `/artifacts/${row.ticket_id}/${encodeURIComponent(row.file)}`,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at,
    pinId: row.pin_id,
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
  const file = freeName(dir, `${eventId}-${sanitize(name)}`);
  const path = join(dir, file);
  if (attachment.type === 'file') copyFileSync(attachment.path, path, constants.COPYFILE_FICLONE);
  else writeFileSync(path, attachment.data);
  const { size } = statSync(path);
  const kind = artifactKind(name);
  return { kind, name, caption: attachment.caption, file, link: null, mime: artifactMime(path), size, path };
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

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
