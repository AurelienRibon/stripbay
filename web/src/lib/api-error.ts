// A failed call to the docket HTTP API, with the server's message.
export class ApiError extends Error {
  readonly status: number | null; // null when the server could not be reached
  readonly journaled: boolean; // Docket's journal tells the rest of the failure

  constructor(message: string, status: number | null, journaled = false) {
    super(message);
    this.status = status;
    this.journaled = journaled;
  }
}
