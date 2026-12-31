import { STRIPBAY } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent, type EventInput } from './events';
import { homePath, recordJournal } from './stripbay-journal';

// What Stripbay did with git in the folder of an app before an agent works in it, for owners who never used git:
// made it a repository, with the folder as it was in a first commit, or why it made none.
export type NewRepository = MadeRepository | NoRepository;

export interface MadeRepository {
  made: true;
  folder: string;
  commit: string; // the first one
  largeFiles: LargeFile[]; // kept out of it, named in its .gitignore
  identity: boolean; // git had no name on this machine: the repository goes by Stripbay's
}

export interface NoRepository {
  made: false;
  folder: string;
  why: string; // "34,512 files, more than 20,000 for a first commit"
}

export interface LargeFile {
  path: string; // in the folder
  bytes: number;
}

// Said in Stripbay's journal, and on the ticket when an agent launched on one made it.
export function journalRepository(store: Store, ticketId: string | null, repository: NewRepository): void {
  const event = repositoryEvent(repository);
  const at = nowIso();
  if (ticketId) writeTx(store, () => insertEvent(store, ticketId, event, STRIPBAY, at));
  const kind = repository.made ? 'action' : 'problem';
  recordJournal(store, { source: 'checkouts', kind, title: event.title, detail: event.body, ticketId }, at);
}

function repositoryEvent(repository: NewRepository): EventInput & { body: string } {
  const where = homePath(repository.folder);
  if (!repository.made) {
    const title = `No git repository created in ${where}: ${repository.why}`;
    return { kind: 'system', title, body: NOT_MADE };
  }
  const title = `Git repository created in ${where}, first commit ${repository.commit.slice(0, 7)}`;
  const lines = [MADE, keptOut(repository.largeFiles)];
  if (repository.identity) lines.push(STRIPBAY_IDENTITY);
  return { kind: 'system', title, body: lines.join('\n\n') };
}

const MADE =
  'The folder as it was is saved in this first commit. Agents work on copies of it, and their work comes into it ' +
  'once you approve it.';
const NOT_MADE =
  'The agent works in the folder itself, without history: give the app the folder of the project to get one.';
const STRIPBAY_IDENTITY = 'Git had no name on this Mac: commits in this repository are signed Stripbay.';
const LISTED_FILES = 5;

// ".gitignore keeps dependencies, ... out of git, and 2 large files: a.mp4 (120 MB), b.csv (12.5 MB)."
function keptOut(largeFiles: LargeFile[]): string {
  const usual = '.gitignore keeps dependencies, builds, caches and secrets (.env files) out of git';
  if (!largeFiles.length) return `${usual}.`;
  const listed = largeFiles.slice(0, LISTED_FILES).map((file) => `${file.path} (${formatBytes(file.bytes)})`);
  const more = largeFiles.length - listed.length;
  const files = more ? `${listed.join(', ')} and ${more} more` : listed.join(', ');
  const count = largeFiles.length === 1 ? 'a large file' : `${largeFiles.length} large files`;
  return `${usual}, and ${count}: ${files}.`;
}

// 12.5 MB, 120 MB, 1.4 GB.
export function formatBytes(bytes: number): string {
  const [value, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB'];
  return `${value < 100 ? Number(value.toFixed(1)) : Math.round(value)} ${unit}`;
}
