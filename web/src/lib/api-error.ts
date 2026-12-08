// A failed call to the stripbay HTTP API, with the server's message.
export class ApiError extends Error {
  readonly status: number | null; // null when the server could not be reached
  readonly journal: number | null | undefined; // the entry of Stripbay's journal that tells the rest, null when unknown

  constructor(message: string, status: number | null, journal?: number | null) {
    super(message);
    this.status = status;
    this.journal = journal;
  }
}
