import { reactive } from 'vue';
import type { Tone } from '../lib/meta';
import { insertionIndex, type Spot } from './placement';

// What a list of tickets draws while it moves: its sections, their rows, the places rows leave and land in, and
// the rows in flight between them. useGlide (glide.ts) changes it step by step. The list of an app draws it with
// StatusGroup and FlightLayer, the rack of the Overview with RackSlots and RackFlights. `K` names its sections.

export interface Scene<K extends string> {
  groups: SceneGroup<K>[]; // in display order
  flights: Flight<K>[];
}

export interface SceneGroup<K extends string> {
  key: K;
  count: number; // ticks as rows land and lift off, not as soon as the data changes
  more: number; // the tickets in the Show more button below its rows: opens a place as a row heads there
  slots: Slot[];
  aim: Tone | null; // a row is on its way into the folded header
  glow: Beat | null; // the folded header just took a row in
  moreGlow: Beat | null; // the Show more button just took a row in
  ping: Beat | null; // a row just landed: the icon rings
  bump: Beat | null; // the count jumps
}

export type SlotKind =
  | 'row' // the ticket
  | 'pad' // where a row in flight lands
  | 'hole' // a row about to take off, drawn by its flyer above
  | 'trail'; // the place a row left, until it closes

export interface Slot {
  id: string; // of the ticket
  key: string; // unique in its group: a ticket moving inside its group has two places there for a while
  kind: SlotKind;
  tint: Beat | null; // the color of where the row goes, held then faded
  fading: boolean;
  hold: number; // ms the tint holds before it fades
  merged: boolean; // the row says Merged before it leaves for Closed
  hidden: boolean; // a new row, shown once its place has opened
}

export interface Flight<K extends string> {
  id: string;
  from: Spot<K>;
  to: Spot<K>;
  origin: Slot | null; // the place it leaves, null from a folded header
  pad: Slot | null; // the place it lands in, null into a folded header
  tone: Tone;
  merged: boolean;
  lifted: boolean; // left its place: it casts a shadow, the place shows a trail
}

// A one-off effect. Each new one counts a round: two classes alternate to replay an animation still running.
export interface Beat {
  tone: Tone;
  round: number;
}

const TINT_FADE_MS = 2400; // as long as the tint-out animation of StatusGroup.vue
const BEAT_MS = { glow: 1900, moreGlow: 1900, ping: 1200, bump: 820 }; // as long as their animations in StatusGroup.vue

// `keys`: the keys of rows already on screen, which they keep.
export function newGroup<K extends string>(
  key: K,
  count: number,
  more: number,
  ids: string[],
  keys: ReadonlyMap<string, string> = new Map(),
): SceneGroup<K> {
  return live<SceneGroup<K>>({
    key,
    count,
    more,
    slots: ids.map((id) => newSlot(id, 'row', undefined, keys.get(id))),
    aim: null,
    glow: null,
    moreGlow: null,
    ping: null,
    bump: null,
  });
}

// Reactive, under the type it was given: Vue cannot tell that what a type parameter names holds no ref to unwrap.
export function live<T extends object>(value: T): T {
  return reactive(value) as T;
}

export function newSlot(id: string, kind: SlotKind, tone?: Tone, key = id): Slot {
  return reactive({
    id,
    key,
    kind,
    tint: tone ? { tone, round: 1 } : null,
    fading: false,
    hold: 0,
    merged: false,
    hidden: false,
  });
}

export function groupOfScene<K extends string>(scene: Scene<K>, key: K): SceneGroup<K> | undefined {
  return scene.groups.find((group) => group.key === key);
}

// The group, added at its place in the list when it is not there yet (it grows in). `order`: every group there
// can be, in display order.
export function ensureGroup<K extends string>(scene: Scene<K>, key: K, order: readonly K[]): SceneGroup<K> {
  const found = groupOfScene(scene, key);
  if (found) return found;
  const group = newGroup(key, 0, 0, []);
  const index = scene.groups.findIndex((other) => order.indexOf(other.key) > order.indexOf(key));
  scene.groups.splice(index === -1 ? scene.groups.length : index, 0, group);
  return group;
}

export function slotOf(group: SceneGroup<string> | undefined, id: string): Slot | undefined {
  return group?.slots.find((slot) => slot.id === id);
}

// At its place in the order of the list, among the rows on screen.
export function placeSlot(group: SceneGroup<string>, slot: Slot, order: string[]): void {
  const index = insertionIndex(
    group.slots.map((other) => other.id),
    slot.id,
    order,
  );
  group.slots.splice(index, 0, slot);
}

// A key no slot of the group has, for the place a ticket lands in when it already has one there.
export function freeKey(group: SceneGroup<string>, id: string): string {
  const taken = new Set(group.slots.map((slot) => slot.key));
  let key = id;
  for (let n = 2; taken.has(key); n++) key = `${id}~${n}`;
  return key;
}

export function removeSlot(group: SceneGroup<string> | undefined, slot: Slot | null | undefined): void {
  const index = slot ? (group?.slots.indexOf(slot) ?? -1) : -1;
  if (group && index !== -1) group.slots.splice(index, 1);
}

// The keys of the rows on screen, by ticket.
export function keysOf(scene: Scene<string>): Map<string, string> {
  return new Map(scene.groups.flatMap((group) => group.slots.map((slot) => [slot.id, slot.key] as const)));
}

export function tint(slot: Slot, tone: Tone): void {
  slot.tint = { tone, round: (slot.tint?.round ?? 0) + 1 };
  slot.fading = false;
}

// The tint holds a moment, so the eye finds the row, then fades away.
export function fadeTint(slot: Slot, hold: number): void {
  const current = slot.tint;
  if (!current) return;
  slot.hold = hold;
  slot.fading = true;
  setTimeout(() => {
    if (slot.tint !== current) return;
    slot.tint = null;
    slot.fading = false;
  }, hold + TINT_FADE_MS);
}

// The class of an effect is removed once played: an element moved in the page would replay it.
export function beat(group: SceneGroup<string>, kind: keyof typeof BEAT_MS, tone: Tone): void {
  const next = { tone, round: (group[kind]?.round ?? 0) + 1 };
  group[kind] = next;
  setTimeout(() => {
    if (group[kind]?.round === next.round) group[kind] = null;
  }, BEAT_MS[kind]);
}
