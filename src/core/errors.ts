export type ErrorKind = 'invalid' | 'not_found' | 'conflict';

// An expected failure whose message is meant for the caller: one line on the CLI, `{ error }` over HTTP.
export class DocketError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}
