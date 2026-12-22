// When things happen in the opening, in seconds.
export const BURST = 3.2; // the windows break into their sessions
export const STORM = 4.2; // which all turn around the laptop
export const FREEZE = 7.0; // time almost stops
export const WAVE = 7.7; // the light leaves the laptop: what it touches becomes a ticket
export const WALL = 9.1; // the tickets take their place
export const POUR = 11.0; // and go into the screen, one after the other
export const DIVE = 11.9; // the camera follows them
export const LANDED = 14.2; // the picture is the one of the app

export interface Caption {
  at: number;
  html: string | null;
}

export const CAPTIONS: Caption[] = [
  { at: 0, html: 'I had over <b>10 terminal tabs</b> open' },
  { at: 2.1, html: '3 or 4 <b>Claude Code</b> sessions in each' },
  { at: 4.7, html: '<b>Too much</b> for my brain' },
  { at: 7.0, html: null },
  { at: 7.8, html: 'So I built <b>Stripbay</b>' },
  { at: 9.6, html: 'Each task is a <b>ticket</b>' },
  { at: 11.9, html: 'About <b>50 tasks</b>, in one window' },
];
