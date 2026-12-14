import { nextTick, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { Tone } from '../lib/meta';
import { sleep } from '../lib/time';
import { holdFlyer, leadOrder, steer, type Trip } from './flight';
import {
  diffPlacements,
  outOfOrder,
  placeRows,
  type Diff,
  type Move,
  type Placement,
  type Spot,
  type SpotAt,
} from './placement';
import {
  beat,
  ensureGroup,
  fadeTint,
  freeKey,
  groupOfScene,
  keysOf,
  live,
  newGroup,
  newSlot,
  placeSlot,
  removeSlot,
  slotOf,
  tint,
  type Flight,
  type Scene,
  type SceneGroup,
  type Slot,
} from './scene';

// A list of tickets never jumps, so the eye can follow a ticket: one that changes place (another group, or
// another rank inside its own) first gets a place opened where it lands, flies there, then the gap it left
// closes. One that leaves the list closes its gap at once. Sections grow in and shrink out, counts tick as rows
// lift off and land. A group that folds takes its rows into its header, and may keep what just came in in sight
// for a while first. One change plays at a time: what the server says meanwhile plays next, compared with what
// is on screen. A section draws a page of rows, then a Show more button: a row pushed past the page sinks into
// it. The list of an app and the rack of the Overview both move this way.

// Durations, in ms. The height animations of motion.ts take `open` and `close`.
export const MS = {
  open: 380, // a section or a landing place grows in
  travel: 640,
  close: 380, // a gap or an emptied section shrinks out
  stagger: 110, // between rows moving together
  linger: 1100, // a merged ticket says so before leaving
  arrive: 320, // a new ticket fades in
  hold: 700, // a row that landed keeps the color of its group
  recent: 30_000, // what just came into a folded group that lingers stays in sight
};

export const PAGE = 50; // the rows a section shows, then adds at each Show more

// A group of the list. `K` names the groups.
export interface GlideGroup<K extends string> {
  key: K;
  tone: Tone; // the tint of a row on its way into the group
  folds?: boolean; // its rows fold into its header
  lingers?: boolean; // folded, it keeps what just came in in sight for a while before taking it in
}

export interface ListGroup<K extends string, T> {
  key: K;
  items: T[];
}

// What a list glides between. `T` is what a row shows, named by its id wherever it goes in the list.
export interface GlideSource<K extends string, T extends { id: string }> {
  layout: readonly GlideGroup<K>[]; // every group there can be, in display order
  groups: () => ListGroup<K, T>[] | undefined; // the non-empty groups to show, undefined while they load
  context: () => string; // another app, other filters: shown at once, without motion
  unfolded: (key: K) => boolean; // a group that folds shows its rows
  words: (item: T) => string; // what a row reads: it flashes when they change
  stuck?: (item: T) => boolean; // its merge waits for the owner: it shakes when it gets there
  merged?: (move: Move<K>) => boolean; // the row says Merged where it is before it goes
  page?: number; // the rows a section shows before its Show more button
}

export function useGlide<K extends string, T extends { id: string }>(
  source: GlideSource<K, T>,
  root: Ref<HTMLElement | null>,
) {
  const order = source.layout.map((group) => group.key);
  const tones = new Map(source.layout.map((group) => [group.key, group.tone]));
  const folding = source.layout.filter((group) => group.folds).map((group) => group.key);
  const lingering = new Set(source.layout.filter((group) => group.lingers).map((group) => group.key));
  const page = source.page ?? PAGE;
  const scene = shallowRef(live<Scene<K>>({ groups: [], flights: [] }));
  let laidOut = new Set<K>(); // the groups unfolded, as the scene shows them: a fold waiting for its turn changes nothing yet
  const items = shallowRef(new Map<string, T>()); // the rows leaving keep their last data
  const recent = new Map<string, number>(); // row → until when it stays in sight under its folded group
  const limits = new Map<K, number>(); // the rows a group shows after a Show more, as the scene shows them
  let shown: Placement<K> = new Map(); // what the scene shows once its moves are over
  let context: string | null = null;
  let queue = Promise.resolve();
  let generation = 0; // a reset drops the jobs still queued
  let settleQueued = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  watch(
    () => [source.context(), source.groups()] as const,
    ([nextContext, groups]) => {
      if (!groups) {
        context = null;
        return;
      }
      items.value = new Map([...items.value, ...groups.flatMap((group) => group.items.map(byId))]);
      if (nextContext === context) return queueSettle();
      context = nextContext;
      reset();
    },
    { immediate: true },
  );
  watch(
    () => folding.map((key) => source.unfolded(key)),
    () => queueJob(fold),
  );
  onScopeDispose(() => clearTimeout(expiry));

  return {
    scene,
    itemOf: (id: string) => items.value.get(id),
    showMore: (key: K) => queueJob(() => showMore(key)),
  };

  // The data changed: play the difference with what is on screen.
  async function settle(): Promise<void> {
    const s = scene.value;
    const target = aim();
    const diff = diffPlacements(shown, target.placement);
    const shifts = shiftsIn(s, shown, target, new Set(diff.edits));
    shown = target.placement;
    for (const id of diff.edits) flash(s, id, 'blue', 400);
    for (const id of diff.stuck) shake(s, id);
    await Promise.all([
      wave(s, [...diff.moves.filter((move) => !isMerge(move)), ...shifts], diff.enters, diff.exits, target),
      lingerThenGo(s, diff.moves.filter(isMerge), target),
    ]);
    if (!alive(s)) return;
    for (const group of s.groups) {
      group.count = target.counts.get(group.key) ?? 0;
      group.more = target.more.get(group.key) ?? 0;
    }
  }

  // A group folds or unfolds: its rows shrink out or grow in, nothing flies. Unfolded, it shows one page again.
  async function fold(): Promise<void> {
    const turned = folding.filter((key) => laidOut.has(key) !== source.unfolded(key));
    if (!turned.length) return;
    recent.clear();
    for (const key of turned) {
      if (!laidOut.delete(key)) laidOut.add(key);
      limits.delete(key);
      repage(scene.value, key);
    }
    await sleep(MS.open);
  }

  // The next page of a group: its rows grow in below the ones on screen, nothing flies.
  async function showMore(key: K): Promise<void> {
    limits.set(key, limit(key) + page);
    repage(scene.value, key);
    await sleep(MS.open);
  }

  // Another app or other filters: the list shows at once.
  function reset(): void {
    generation++;
    queue = Promise.resolve();
    settleQueued = false;
    recent.clear();
    clearTimeout(expiry);
    limits.clear();
    laidOut = new Set(folding.filter((key) => source.unfolded(key)));
    shown = new Map();
    const target = aim();
    shown = target.placement;
    const keys = keysOf(scene.value);
    scene.value = live<Scene<K>>({
      groups: [...target.counts].map(([key, count]) =>
        newGroup(key, count, target.more.get(key) ?? 0, target.order.get(key) ?? [], keys),
      ),
      flights: [],
    });
  }

  // The rows of a group follow its fold and its page, without flights: the rows it keeps stay as they are, the
  // others grow in or shrink out.
  function repage(s: Scene<K>, key: K): void {
    const ids = [...shown].filter(([, spot]) => spot.group === key).map(([id]) => id);
    const placed = new Map(placeRows(ids, limit(key), isFolded(key), (id) => recent.has(id)));
    shown = new Map([...shown].map(([id, spot]) => [id, { ...spot, at: placed.get(id) ?? spot.at }]));
    const group = groupOfScene(s, key);
    if (!group) return;
    const kept = new Map(group.slots.map((slot) => [slot.id, slot]));
    const rows = ids.filter((id) => placed.get(id) === 'row');
    group.slots.splice(0, group.slots.length, ...rows.map((id) => kept.get(id) ?? newSlot(id, 'row')));
    group.more = ids.filter((id) => placed.get(id) === 'more').length;
  }

  // One wave of changes: places open where rows land (and new sections), rows fly there, the gaps they left
  // close (and emptied sections). With no row to fly, the gaps of the rows gone close at once.
  async function wave(
    s: Scene<K>,
    moves: Move<K>[],
    enters: Diff<K>['enters'],
    exits: Diff<K>['exits'],
    target: Target<K>,
  ) {
    if (!moves.length && !enters.length && !exits.length) return;
    const flights = moves.map((move) => takeOff(s, move, target));
    const arrivals = enters.map((enter) => arrive(s, enter.id, enter.to, target));
    await nextTick();
    if (!alive(s)) return;
    const trips = flights.length ? MS.open + MS.travel + (flights.length - 1) * MS.stagger : 0;
    await Promise.all([
      ...arrivals.map((arrival) => reveal(s, arrival)),
      fly(s, root.value, flights),
      sleep(trips).then(() => closeGaps(s, flights, exits, target)),
    ]);
  }

  // Merged: the row says so where it is, then goes.
  async function lingerThenGo(s: Scene<K>, merges: Move<K>[], target: Target<K>): Promise<void> {
    if (!merges.length) return;
    for (const move of merges) {
      const slot = slotOf(groupOfScene(s, move.from.group), move.id);
      if (!slot) continue;
      slot.merged = true;
      tint(slot, 'green');
    }
    await sleep(MS.linger);
    if (alive(s)) await wave(s, merges, [], [], target);
  }

  // The row hands over to its flyer, drawn in the same place, and a place opens where it lands.
  function takeOff(s: Scene<K>, move: Move<K>, target: Target<K>): Flight<K> {
    const tone: Tone = isMerge(move) ? 'green' : toneOf(move.to.group);
    const origin = move.from.at === 'row' ? (slotOf(groupOfScene(s, move.from.group), move.id) ?? null) : null;
    if (origin) {
      origin.kind = 'hole';
      origin.tint = null;
    }
    const landing = ensureGroup(s, move.to.group, order);
    const pad = move.to.at === 'row' ? newSlot(move.id, 'pad', tone, freeKey(landing, move.id)) : null;
    if (pad) placeSlot(landing, pad, target.order.get(landing.key) ?? []);
    else if (move.to.at === 'head') landing.aim = tone;
    else landing.more++;
    const flight = live<Flight<K>>({
      id: move.id,
      from: move.from,
      to: move.to,
      origin,
      pad,
      tone,
      merged: isMerge(move),
      lifted: false,
    });
    s.flights.push(flight);
    return flight;
  }

  function fly(s: Scene<K>, element: HTMLElement | null, flights: Flight<K>[]): Promise<void> {
    if (!element) for (const flight of flights) land(s, flight);
    if (!element || !flights.length) return Promise.resolve();
    const inOrder = leadOrder(element, flights);
    return new Promise((resolve) => {
      const start = performance.now();
      const airborne = new Set(inOrder);
      const trips = new Map<Flight<K>, Trip | undefined>();
      const frame = (now: number): void => {
        if (!alive(s)) return resolve();
        inOrder.forEach((flight, index) => {
          if (!airborne.has(flight)) return;
          const liftAt = start + MS.open + index * MS.stagger;
          if (now < liftAt) return holdFlyer(element, flight);
          if (!flight.lifted) liftOff(s, flight);
          trips.set(flight, steer(element, flight, trips.get(flight), liftAt, MS.travel, now));
          if (now < liftAt + MS.travel) return;
          airborne.delete(flight);
          land(s, flight);
        });
        if (airborne.size) requestAnimationFrame(frame);
        else resolve();
      };
      frame(start); // on its place before the browser paints it
    });
  }

  function liftOff(s: Scene<K>, flight: Flight<K>): void {
    flight.lifted = true;
    if (flight.origin) flight.origin.kind = 'trail';
    const from = groupOfScene(s, flight.from.group);
    if (from && flight.from.group !== flight.to.group) from.count--;
  }

  function land(s: Scene<K>, flight: Flight<K>): void {
    const index = s.flights.indexOf(flight);
    if (index !== -1) s.flights.splice(index, 1);
    const group = ensureGroup(s, flight.to.group, order);
    const joins = flight.from.group !== flight.to.group;
    if (joins) group.count++;
    beat(group, 'ping', flight.tone);
    if (flight.pad) {
      flight.pad.kind = 'row';
      fadeTint(flight.pad, MS.hold);
      return;
    }
    if (flight.to.at === 'head') {
      group.aim = null;
      beat(group, 'glow', flight.tone);
    } else beat(group, 'moreGlow', flight.tone);
    if (joins) beat(group, 'bump', flight.tone);
  }

  // A new ticket: its place opens with the others, it fades in halfway.
  function arrive(s: Scene<K>, id: string, to: Spot<K>, target: Target<K>): Arrival<K> {
    const group = ensureGroup(s, to.group, order);
    if (to.at === 'more') group.more++;
    if (to.at !== 'row') return { group, slot: null, at: to.at };
    const slot = newSlot(id, 'row', 'blue');
    slot.hidden = true;
    placeSlot(group, slot, target.order.get(group.key) ?? []);
    return { group, slot, at: to.at };
  }

  async function reveal(s: Scene<K>, { group, slot, at }: Arrival<K>): Promise<void> {
    await sleep(MS.open * 0.55);
    if (!alive(s)) return;
    group.count++;
    if (!slot) {
      if (at === 'head') beat(group, 'glow', 'blue');
      beat(group, 'bump', 'blue');
      return;
    }
    slot.hidden = false;
    beat(group, 'ping', 'blue');
    await sleep(MS.arrive);
    fadeTint(slot, MS.hold);
  }

  async function closeGaps(
    s: Scene<K>,
    flights: Flight<K>[],
    exits: Diff<K>['exits'],
    target: Target<K>,
  ): Promise<void> {
    if (!alive(s)) return;
    for (const flight of flights) {
      const group = groupOfScene(s, flight.from.group);
      removeSlot(group, flight.origin);
      if (group && flight.from.at === 'more') group.more--;
    }
    for (const exit of exits) {
      const group = groupOfScene(s, exit.from.group);
      if (!group) continue;
      group.count--;
      if (exit.from.at === 'more') group.more--;
      removeSlot(group, slotOf(group, exit.id));
    }
    const emptied = s.groups.filter((group) => !group.slots.length && !target.counts.has(group.key));
    s.groups = s.groups.filter((group) => !emptied.includes(group));
    await sleep(MS.close);
  }

  function flash(s: Scene<K>, id: string, tone: Tone, hold: number): Slot | undefined {
    const slot = s.groups.map((group) => slotOf(group, id)).find((found) => found?.kind === 'row');
    if (!slot) return;
    tint(slot, tone);
    fadeTint(slot, hold);
    return slot;
  }

  // A merge just got stuck: the row shakes and turns red, the owner has to step in.
  function shake(s: Scene<K>, id: string): void {
    const slot = flash(s, id, 'red', 1600);
    if (!slot) return;
    root.value?.querySelector(`[data-slot="${slot.key}"]`)?.animate(SHAKE, { duration: 480, easing: 'ease-out' });
  }

  // Where every row should sit now. One that just came into a folded group that lingers stays in sight under its
  // header for a while, then goes in.
  function aim(): Target<K> {
    const groups = source.groups() ?? [];
    keepRecent(groups);
    const placement = new Map<string, Spot<K>>();
    const rows = new Map<K, string[]>();
    const counts = new Map<K, number>();
    const more = new Map<K, number>();
    for (const { key, items: members } of groups) {
      const placed = placeRows(members, limit(key), isFolded(key), (item) => recent.has(item.id));
      for (const [item, at] of placed) {
        placement.set(item.id, { group: key, at, words: source.words(item), stuck: source.stuck?.(item) ?? false });
      }
      rows.set(key, idsAt(placed, 'row'));
      counts.set(key, members.length);
      more.set(key, idsAt(placed, 'more').length);
    }
    return { placement, order: rows, counts, more };
  }

  function limit(key: K): number {
    return limits.get(key) ?? page;
  }

  function isFolded(key: K): boolean {
    return folding.includes(key) && !laidOut.has(key);
  }

  function isMerge(move: Move<K>): boolean {
    return source.merged?.(move) ?? false;
  }

  function toneOf(key: K): Tone {
    return tones.get(key) ?? 'muted';
  }

  function keepRecent(groups: ListGroup<K, T>[]): void {
    const kept = new Set<string>(); // the rows of the folded groups that linger
    for (const { key, items: members } of groups) {
      if (!lingering.has(key) || !isFolded(key)) continue;
      for (const item of members) {
        kept.add(item.id);
        const before = shown.get(item.id);
        if (before && before.group !== key) recent.set(item.id, Date.now() + MS.recent);
      }
    }
    for (const id of recent.keys()) if (!kept.has(id)) recent.delete(id);
    clearTimeout(expiry);
    if (recent.size) expiry = setTimeout(expire, Math.min(...recent.values()) - Date.now());
  }

  function expire(): void {
    for (const [id, until] of recent) if (until <= Date.now()) recent.delete(id);
    queueSettle();
  }

  function queueSettle(): void {
    if (settleQueued) return;
    settleQueued = true;
    queueJob(() => {
      settleQueued = false;
      return settle();
    });
  }

  function queueJob(job: () => Promise<void>): void {
    const own = generation;
    queue = queue
      .then(() => (own === generation ? job() : undefined))
      .catch((error: unknown) => console.error('The list could not animate a change', error));
  }

  // A reset replaced the scene: the jobs still running on the previous one stop touching it.
  function alive(s: Scene<K>): boolean {
    return scene.value === s;
  }
}

interface Target<K extends string> {
  placement: Placement<K>;
  order: Map<K, string[]>; // the rows of each group, in order
  counts: Map<K, number>; // the tickets of each non-empty group, rows or not
  more: Map<K, number>; // the tickets in the Show more button of each group
}

interface Arrival<K extends string> {
  group: SceneGroup<K>;
  slot: Slot | null; // null: it goes into the folded header or the Show more button
  at: SpotAt;
}

const SHAKE: Keyframe[] = [
  { transform: 'none' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(4px)' },
  { transform: 'translateX(-3px)' },
  { transform: 'translateX(2px)' },
  { transform: 'none' },
];

// The rows that change place inside their group: they fly there as rows changing group do.
function shiftsIn<K extends string>(
  s: Scene<K>,
  before: Placement<K>,
  target: Target<K>,
  edited: ReadonlySet<string>,
): Move<K>[] {
  return s.groups.flatMap((group) => {
    const onScreen = group.slots.map((slot) => slot.id);
    return outOfOrder(onScreen, target.order.get(group.key) ?? [], edited).flatMap((id) => {
      const from = before.get(id);
      const to = target.placement.get(id);
      return from && to ? [{ id, from, to }] : [];
    });
  });
}

function idsAt<T extends { id: string }>(placed: [T, SpotAt][], at: SpotAt): string[] {
  return placed.filter(([, spot]) => spot === at).map(([item]) => item.id);
}

function byId<T extends { id: string }>(item: T): [string, T] {
  return [item.id, item];
}
