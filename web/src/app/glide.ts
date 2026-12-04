import { nextTick, onScopeDispose, reactive, ref, shallowRef, watch, type Ref } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import type { Tone } from '../lib/meta';
import { sleep } from '../lib/time';
import { holdFlyer, leadOrder, steer, type Trip } from './flight';
import { GROUP_BY_KEY, type GroupKey } from './groups';
import { diffPlacements, isMerge, outOfOrder, type Diff, type Move, type Placement, type Spot } from './placement';
import {
  beat,
  ensureGroup,
  fadeTint,
  freeKey,
  groupOfScene,
  keysOf,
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

// The ticket list never jumps, so the eye can follow a ticket: one that changes place (another group, or a
// new priority inside its own) first gets a place opened where it lands, flies there, then the gap it left
// closes. Sections grow in and shrink out, counts tick as rows lift off and land. A merged ticket says so
// where it is before it goes, and folded Closed keeps what just closed in sight for a while before taking it
// in. One change plays at a time: what the server says meanwhile plays next, compared with what is on screen.

// Durations, in ms. The height animations of motion.ts take `open` and `close`.
export const MS = {
  open: 380, // a section or a landing place grows in
  travel: 640,
  close: 380, // a gap or an emptied section shrinks out
  stagger: 110, // between rows moving together
  linger: 1100, // a merged ticket says so before leaving
  arrive: 320, // a new ticket fades in
  hold: 700, // a row that landed keeps the color of its group
  recent: 30_000, // a closed ticket stays in sight under folded Closed
};

export interface ListGroup {
  key: GroupKey;
  tickets: TicketSummary[];
}

export interface GlideSource {
  groups: () => ListGroup[] | undefined; // the non-empty groups to show, undefined while they load
  context: () => string; // another app, other filters: shown at once, without motion
  foldable: () => boolean; // Closed can fold (not while filtering)
  stuck: (ticket: TicketSummary) => boolean;
}

export function useGlide(source: GlideSource, root: Ref<HTMLElement | null>) {
  const scene = ref<Scene>({ groups: [], flights: [] });
  const open = ref(false); // Closed unfolded, as asked
  let unfolded = false; // as the scene shows it: a fold waiting for its turn changes nothing yet
  const tickets = shallowRef(new Map<string, TicketSummary>()); // the rows leaving keep their last data
  const recent = new Map<string, number>(); // ticket → until when it stays in sight under folded Closed
  let shown: Placement = new Map(); // what the scene shows once its moves are over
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
      tickets.value = new Map([...tickets.value, ...groups.flatMap((group) => group.tickets.map(byId))]);
      if (nextContext === context) return queueSettle();
      context = nextContext;
      reset();
    },
    { immediate: true },
  );
  onScopeDispose(() => clearTimeout(expiry));

  return {
    scene,
    open,
    ticketOf: (id: string) => tickets.value.get(id),
    toggleFold: () => {
      open.value = !open.value;
      queueJob(fold);
    },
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
    if (alive(s)) for (const group of s.groups) group.count = target.counts.get(group.key) ?? 0;
  }

  // Closed folds or unfolds: its rows shrink out or grow in, nothing flies.
  async function fold(): Promise<void> {
    const s = scene.value;
    if (unfolded === open.value) return;
    unfolded = open.value;
    recent.clear();
    const closed = [...shown].filter(([, spot]) => isFoldable(spot.group)).map(([id]) => id);
    shown = new Map([...shown].map(([id, spot]) => [id, isFoldable(spot.group) ? { ...spot, row: unfolded } : spot]));
    const group = s.groups.find((other) => isFoldable(other.key));
    if (group) group.slots.splice(0, group.slots.length, ...(unfolded ? closed.map((id) => newSlot(id, 'row')) : []));
    await sleep(MS.open);
  }

  // Another app or other filters: the list shows at once.
  function reset(): void {
    generation++;
    queue = Promise.resolve();
    settleQueued = false;
    recent.clear();
    clearTimeout(expiry);
    unfolded = open.value;
    shown = new Map();
    const target = aim();
    shown = target.placement;
    const keys = keysOf(scene.value);
    scene.value = {
      groups: [...target.counts].map(([key, count]) => newGroup(key, count, target.order.get(key) ?? [], keys)),
      flights: [],
    };
  }

  // One wave of changes: places open where rows land (and new sections), rows fly there, the gaps they left
  // close (and emptied sections).
  async function wave(s: Scene, moves: Move[], enters: Diff['enters'], exits: Diff['exits'], target: Target) {
    if (!moves.length && !enters.length && !exits.length) return;
    const flights = moves.map((move) => takeOff(s, move, target));
    const arrivals = enters.map((enter) => arrive(s, enter.id, enter.to, target));
    await nextTick();
    if (!alive(s)) return;
    const stagger = Math.max(0, flights.length - 1) * MS.stagger;
    await Promise.all([
      ...arrivals.map((arrival) => reveal(s, arrival)),
      fly(s, root.value, flights),
      sleep(MS.open + MS.travel + stagger).then(() => closeGaps(s, flights, exits, target)),
    ]);
  }

  // Merged: the row says so where it is, then goes.
  async function lingerThenGo(s: Scene, merges: Move[], target: Target): Promise<void> {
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
  function takeOff(s: Scene, move: Move, target: Target): Flight {
    const tone: Tone = isMerge(move) ? 'green' : GROUP_BY_KEY[move.to.group].tone;
    const origin = move.from.row ? (slotOf(groupOfScene(s, move.from.group), move.id) ?? null) : null;
    if (origin) {
      origin.kind = 'hole';
      origin.tint = null;
    }
    const landing = ensureGroup(s, move.to.group);
    const pad = move.to.row ? newSlot(move.id, 'pad', tone, freeKey(landing, move.id)) : null;
    if (pad) placeSlot(landing, pad, target.order.get(landing.key) ?? []);
    else landing.aim = tone;
    const flight = reactive<Flight>({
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

  function fly(s: Scene, element: HTMLElement | null, flights: Flight[]): Promise<void> {
    if (!element) for (const flight of flights) land(s, flight);
    if (!element || !flights.length) return Promise.resolve();
    const order = leadOrder(element, flights);
    return new Promise((resolve) => {
      const start = performance.now();
      const airborne = new Set(order);
      const trips = new Map<Flight, Trip | undefined>();
      const frame = (now: number): void => {
        if (!alive(s)) return resolve();
        order.forEach((flight, index) => {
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

  function liftOff(s: Scene, flight: Flight): void {
    flight.lifted = true;
    if (flight.origin) flight.origin.kind = 'trail';
    const from = groupOfScene(s, flight.from.group);
    if (from && flight.from.group !== flight.to.group) from.count--;
  }

  function land(s: Scene, flight: Flight): void {
    const index = s.flights.indexOf(flight);
    if (index !== -1) s.flights.splice(index, 1);
    const group = ensureGroup(s, flight.to.group);
    const joins = flight.from.group !== flight.to.group;
    if (joins) group.count++;
    beat(group, 'ping', flight.tone);
    if (flight.pad) {
      flight.pad.kind = 'row';
      fadeTint(flight.pad, MS.hold);
      return;
    }
    group.aim = null;
    beat(group, 'glow', flight.tone);
    if (joins) beat(group, 'bump', flight.tone);
  }

  // A new ticket: its place opens with the others, it fades in halfway.
  function arrive(s: Scene, id: string, to: Spot, target: Target): Arrival {
    const group = ensureGroup(s, to.group);
    if (!to.row) return { group, slot: null };
    const slot = newSlot(id, 'row', 'blue');
    slot.hidden = true;
    placeSlot(group, slot, target.order.get(group.key) ?? []);
    return { group, slot };
  }

  async function reveal(s: Scene, { group, slot }: Arrival): Promise<void> {
    await sleep(MS.open * 0.55);
    if (!alive(s)) return;
    group.count++;
    if (!slot) {
      beat(group, 'glow', 'blue');
      beat(group, 'bump', 'blue');
      return;
    }
    slot.hidden = false;
    beat(group, 'ping', 'blue');
    await sleep(MS.arrive);
    fadeTint(slot, MS.hold);
  }

  async function closeGaps(s: Scene, flights: Flight[], exits: Diff['exits'], target: Target): Promise<void> {
    if (!alive(s)) return;
    for (const flight of flights) removeSlot(groupOfScene(s, flight.from.group), flight.origin);
    for (const exit of exits) {
      const group = groupOfScene(s, exit.from.group);
      if (!group) continue;
      group.count--;
      removeSlot(group, slotOf(group, exit.id));
    }
    const emptied = s.groups.filter((group) => !group.slots.length && !target.counts.has(group.key));
    s.groups = s.groups.filter((group) => !emptied.includes(group));
    await sleep(MS.close);
  }

  function flash(s: Scene, id: string, tone: Tone, hold: number): Slot | undefined {
    const slot = s.groups.map((group) => slotOf(group, id)).find((found) => found?.kind === 'row');
    if (!slot) return;
    tint(slot, tone);
    fadeTint(slot, hold);
    return slot;
  }

  // A merge just got stuck: the row shakes and turns red, the owner has to step in.
  function shake(s: Scene, id: string): void {
    const slot = flash(s, id, 'red', 1600);
    if (!slot) return;
    root.value?.querySelector(`[data-slot="${slot.key}"]`)?.animate(SHAKE, { duration: 480, easing: 'ease-out' });
  }

  // Where every ticket should sit now. A ticket that just closed while Closed is folded stays in sight under
  // its header for a while, then goes in.
  function aim(): Target {
    const groups = source.groups() ?? [];
    const folded = source.foldable() && !unfolded;
    keepRecent(groups, folded);
    const placement = new Map<string, Spot>();
    const order = new Map<GroupKey, string[]>();
    const counts = new Map<GroupKey, number>();
    for (const { key, tickets: members } of groups) {
      const rows: string[] = [];
      for (const ticket of members) {
        const row = !folded || !isFoldable(key) || recent.has(ticket.id);
        placement.set(ticket.id, { group: key, row, words: wordsOf(ticket), stuck: source.stuck(ticket) });
        if (row) rows.push(ticket.id);
      }
      order.set(key, rows);
      counts.set(key, members.length);
    }
    return { placement, order, counts };
  }

  function keepRecent(groups: ListGroup[], folded: boolean): void {
    const closed = groups.find((group) => isFoldable(group.key));
    if (!folded || !closed) recent.clear();
    for (const ticket of closed?.tickets ?? []) {
      const before = shown.get(ticket.id);
      if (folded && before && before.group !== closed?.key) recent.set(ticket.id, Date.now() + MS.recent);
    }
    const members = new Set(closed?.tickets.map((ticket) => ticket.id));
    for (const id of recent.keys()) if (!members.has(id)) recent.delete(id);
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
      .catch((error: unknown) => console.error('The ticket list could not animate a change', error));
  }

  // A reset replaced the scene: the jobs still running on the previous one stop touching it.
  function alive(s: Scene): boolean {
    return scene.value === s;
  }
}

interface Target {
  placement: Placement;
  order: Map<GroupKey, string[]>; // the rows of each group, in order
  counts: Map<GroupKey, number>; // the tickets of each non-empty group, rows or folded
}

interface Arrival {
  group: SceneGroup;
  slot: Slot | null; // null: it goes into the folded header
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
function shiftsIn(s: Scene, before: Placement, target: Target, edited: ReadonlySet<string>): Move[] {
  return s.groups.flatMap((group) => {
    const onScreen = group.slots.map((slot) => slot.id);
    return outOfOrder(onScreen, target.order.get(group.key) ?? [], edited).flatMap((id) => {
      const from = before.get(id);
      const to = target.placement.get(id);
      return from && to ? [{ id, from, to }] : [];
    });
  });
}

function isFoldable(key: GroupKey): boolean {
  return GROUP_BY_KEY[key].collapsible === true;
}

function wordsOf(ticket: TicketSummary): string {
  return `${ticket.priority}\n${ticket.title}\n${ticket.body}`;
}

function byId(ticket: TicketSummary): [string, TicketSummary] {
  return [ticket.id, ticket];
}
