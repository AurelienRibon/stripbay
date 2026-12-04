import { reactive, ref } from 'vue';

// How the owner left the Overview, for as long as the app is open: back from a ticket, the page is as it was.

// The app the page is narrowed to, by its key: null shows them all.
export const appFilter = ref<string | null>(null);

// Whether the calls that fold behind the fresh ones are shown.
export const olderShown = ref(false);

const opened = reactive(new Set<string>()); // those the owner unfolded, or works in
const folded = reactive(new Set<string>()); // those he folded himself

// The call at the top of the list (`first`) is open by itself: answered, the next one opens in its place. So a
// call that arrives does not leave a pile of open ones behind it.
export function isOpen(key: string, first: boolean): boolean {
  return opened.has(key) || (first && !folded.has(key));
}

export function toggleCall(key: string, first: boolean): void {
  const open = isOpen(key, first);
  (open ? opened : folded).delete(key);
  (open ? folded : opened).add(key);
}

// The owner works in an open call: it stays open when another takes the top of the list, nothing folds under
// his hands.
export function keepOpen(key: string): void {
  opened.add(key);
}
