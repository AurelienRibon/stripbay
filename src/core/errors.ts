// failed: a tool Docket relies on (Claude Code) refused or broke, its message says why.
export type ErrorKind = 'invalid' | 'not_found' | 'conflict' | 'failed';

// An expected failure whose message is meant for the caller: one line on the CLI, `{ error }` over HTTP. The
// detail, all the tool behind it said, goes to Docket's journal instead.
export class DocketError extends Error {
  readonly kind: ErrorKind;
  readonly detail: string;

  constructor(kind: ErrorKind, message: string, detail = '') {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}

// A failure told in full in Docket's journal: the caller gets one line, and the entry to read the rest in (null when
// the journal could not be written).
export class JournaledError extends DocketError {
  readonly entryId: number | null;

  constructor(message: string, entryId: number | null) {
    super('failed', message);
    this.entryId = entryId;
  }
}
