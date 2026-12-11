import { computed, type ComputedRef } from 'vue';
import { useMediaQuery } from './mediaQuery';

// A window wider than the widest page beside the sidebar (the list of an app with its column): from there the
// pages no longer fill it.
const WIDE_QUERY = '(min-width: 1892px)';

// What a wide window does with the room: each page in the middle of it, or the same with the tickets of the app
// beside an open ticket.
export type WideLayout = 'centered' | 'beside';

// The layout under trial, named on the root element by the page that serves the UI. Without it, pages stay on the
// left.
const trial = document.documentElement.dataset.wideLayout;
const layout: WideLayout | null = trial === 'centered' || trial === 'beside' ? trial : null;

// The layout of the window as it is now, null while the pages fill it.
export function wideLayout(): WideLayout | null {
  return matchMedia(WIDE_QUERY).matches ? layout : null;
}

// The same, kept up to date as the window is resized.
export function useWideLayout(): ComputedRef<WideLayout | null> {
  const wide = useMediaQuery(WIDE_QUERY);
  return computed(() => (wide.value ? layout : null));
}
