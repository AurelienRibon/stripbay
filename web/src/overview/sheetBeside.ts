import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue';
import { slideFrom } from '../app/motion';
import { MOVING, OPENING } from './liquid';

// The sheet of the strip in hand stays beside it, for their join to meet its edge. It hangs from the top of the
// desk, as tall as what it says, and comes down along the rack when the strip is lower than its bottom: its bottom
// then stays a little under the strip. From one strip to the next, and as what it says grows or shrinks, it glides
// there. While the rack moves under the strip, it moves with it.
//
// From a component's setup, with the desk, the strip held and the shape of the rack of useStripJoin (liquid.ts).
// The desk holds the sheet (data-strip-sheet), and in it what the sheet says (data-strip-said).
export function useSheetBeside(
  desk: Ref<HTMLElement | undefined>,
  held: () => string | null,
  rack: () => string,
): void {
  let drop = 0; // how far under the top of the desk the sheet stands
  let tall = 0; // how tall the sheet is once glided to what it says, as last measured
  let frame = 0;
  const said = new ResizeObserver(() => settle(true)); // what the sheet says, which a narrow page also wraps again

  // What the sheet says changed, or the strip it says it for: it is measured again, and goes to its new place,
  // gliding from where it stands or at once.
  function settle(glide: boolean): void {
    const sheet = sheetIn(desk.value);
    if (!sheet) return;
    tall = restingHeight(sheet);
    place(sheet, glide);
  }

  // The rack moved: the sheet moves at once along with the strip, as tall as it was measured. What it says may
  // have changed already, its observer settles that after.
  function follow(): void {
    const sheet = sheetIn(desk.value);
    if (sheet) place(sheet, false);
  }

  function again(): void {
    frame = 0;
    follow();
  }

  function place(sheet: HTMLElement, glide: boolean): void {
    const to = dropBeside(sheet);
    if (to !== null && to !== drop) {
      const top = sheet.getBoundingClientRect().top;
      drop = to;
      sheet.style.marginTop = `${to}px`;
      if (glide) slideFrom(sheet, top);
    }
    if (!frame && desk.value?.querySelector(MOVING)) frame = requestAnimationFrame(again);
  }

  // Where the sheet reaches the strip held, from the top of the desk. Null while that strip has no place to
  // measure (it opens): the sheet stays where it is.
  function dropBeside(sheet: HTMLElement): number | null {
    const key = held();
    if (!key || !desk.value) return 0;
    const box = stripIn(desk.value, key)?.getBoundingClientRect();
    if (!box) return null;
    if (sheet.getBoundingClientRect().left < box.right) return 0; // a narrow page: the sheet is under the rack
    const below = box.bottom + REACH - desk.value.getBoundingClientRect().top;
    return Math.max(0, Math.round(below - tall));
  }

  // The desk comes and goes with the apps shown: what is watched goes with it, and the sheet is first placed at once.
  watch(
    desk,
    (el) => {
      said.disconnect();
      drop = 0;
      const content = sheetIn(el)?.querySelector('[data-strip-said]');
      if (!content) return;
      settle(false);
      said.observe(content);
    },
    { flush: 'post', immediate: true },
  );
  // A tick after the page drew them, as the join does: the strip held is in its place.
  watch(held, () => void nextTick(() => settle(true)), { flush: 'post' });
  watch(rack, () => void nextTick(follow), { flush: 'post' });
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    said.disconnect();
  });
}

// How far under the bottom of the strip held the sheet goes on: the join flares out where it meets the edge of the
// sheet, which must be straight there, above the round of its corner.
const REACH = 24;

function sheetIn(desk: HTMLElement | undefined): HTMLElement | null {
  return desk?.querySelector<HTMLElement>('[data-strip-sheet]') ?? null;
}

// The strip of that key, at rest in the rack or in flight: not its place while it opens.
function stripIn(desk: HTMLElement, key: string): HTMLElement | undefined {
  const strips = desk.querySelectorAll<HTMLElement>(`[data-strip="${CSS.escape(key)}"]`);
  return [...strips].find((strip) => !strip.closest(OPENING));
}

// How tall the sheet is once it has glided to what it says.
function restingHeight(sheet: HTMLElement): number {
  const content = sheet.querySelector<HTMLElement>('[data-strip-said]');
  return (content?.offsetHeight ?? 0) + sheet.offsetHeight - sheet.clientHeight;
}
