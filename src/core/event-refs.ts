// How text refers to an event of a timeline, for the core, the CLI and the UI alike: `e2651`. Never `#2651`,
// which GitHub and the UI read as a pull request number.

// The pattern of a reference in a text, for a RegExp. Glued to a word, it is something else (1e10, e2e).
export const EVENT_REF_SOURCE = 'e\\d+';

export function eventRef(id: number): string {
  return `e${id}`;
}

// An event id typed on the command line: "e2651", "2651" or "#2651". Null when it is none of them.
export function parseEventRef(text: string): number | null {
  const match = /^[e#]?(\d+)$/i.exec(text.trim());
  return match ? Number(match[1]) : null;
}
