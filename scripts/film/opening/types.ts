// What the opening is given to draw, by scripts/film/launch/main-opening.ts.

export type TicketStatus = 'review' | 'blocked' | 'doing' | 'todo';

export interface OpeningTicket {
  id: string;
  title: string;
  status: TicketStatus;
  color: string; // of its app
}

// A place on the picture of the app, from 0 to 1 across it.
export interface Slot {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OpeningScene {
  tickets: OpeningTicket[];
  slots: Slot[]; // where each ticket goes in the app
  rows: Slot[]; // of its list, which fill as the tickets come
  app: string; // the URL of the picture of the app
}
