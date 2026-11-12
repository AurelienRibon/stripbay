// failed: a tool Docket relies on (Claude Code) refused or broke, its message says why.
export type ErrorKind = 'invalid' | 'not_found' | 'conflict' | 'failed';

// An expected failure whose message is meant for the caller: one line on the CLI, `{ error }` over HTTP.
export class DocketError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}
