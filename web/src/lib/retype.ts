// A rename played like someone retyping the title: the old one is erased from its end, the line stays empty a
// beat, then the new one types in from the left. A long title goes faster, so a rename lasts about a second.

const ERASE = { msPerLetter: 10, maxMs: 300 };
const PAUSE_MS = 120;
const TYPE = { msPerLetter: 24, maxMs: 700 };
// A row shows about this many letters (TicketRow.vue): what it cuts off is neither erased nor typed.
const SHOWN = 90;

// The letters on screen `elapsed` ms into the rename, null once it is over and the new title shows whole.
export function retyping(from: string, to: string): (elapsed: number) => string | null {
  const erased = shownLetters(from);
  const typed = shownLetters(to);
  const eraseMs = phaseMs(erased.length, ERASE);
  const typeStart = eraseMs + PAUSE_MS;
  const typeMs = phaseMs(typed.length, TYPE);
  return (elapsed) => {
    if (elapsed < eraseMs) return firstLetters(erased, 1 - elapsed / eraseMs);
    if (elapsed < typeStart) return '';
    if (elapsed < typeStart + typeMs) return firstLetters(typed, (elapsed - typeStart) / typeMs);
    return null;
  };
}

// Letters, not UTF-16 units: an emoji never shows half drawn.
function shownLetters(title: string): string[] {
  return Array.from(title).slice(0, SHOWN);
}

function phaseMs(letters: number, pace: { msPerLetter: number; maxMs: number }): number {
  return Math.min(letters * pace.msPerLetter, pace.maxMs);
}

function firstLetters(letters: string[], share: number): string {
  return letters.slice(0, Math.ceil(letters.length * share)).join('');
}
