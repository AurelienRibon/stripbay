import { reactive } from 'vue';
import type { Tone } from '../lib/meta';
import { GROUPS, type GroupKey } from './groups';
import { insertionIndex, type Spot } from './placement';

// What the ticket list draws while it moves: its sections, their rows, the places rows leave and land in, and
// the rows in flight between them. useGlide (glide.ts) changes it step by step, StatusGroup and FlightLayer
// draw it.

export interface Scene {
  groups: SceneGroup[]; // in display order
  flights: Flight[];
}

export interface SceneGroup {
  key: GroupKey;
  count: number; // ticks as rows land and lift off, not as soon as the data changes
  slots: Slot[];
  aim: Tone | null; // a row is on its way into the folded header
  glow: Beat | null; // the folded header just took a row in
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
  kind: SlotKind;
  tint: Beat | null; // the color of where the row goes, held then faded
  fading: boolean;
  hold: number; // ms the tint holds before it fades
  merged: boolean; // the row says Merged before it leaves for Closed
  hidden: boolean; // a new row, shown once its place has opened
}

export interface Flight {
  id: string;
  from: Spot;
  to: Spot;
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
const BEAT_MS = { glow: 1900, ping: 1200, bump: 820 }; // as long as their animations in StatusGroup.vue

export function newGroup(key: GroupKey, count: number, ids: string[]): SceneGroup {
  return reactive({
    key,
    count,
    slots: ids.map((id) => newSlot(id, 'row')),
    aim: null,
    glow: null,
    ping: null,
    bump: null,
  });
}

export function newSlot(id: string, kind: SlotKind, tone?: Tone): Slot {
  return reactive({
    id,
    kind,
    tint: tone ? { tone, round: 1 } : null,
    fading: false,
    hold: 0,
    merged: false,
    hidden: false,
  });
}

export function groupOfScene(scene: Scene, key: GroupKey): SceneGroup | undefined {
  return scene.groups.find((group) => group.key === key);
}

// The group, added at its place in the list when it is not there yet (it grows in).
export function ensureGroup(scene: Scene, key: GroupKey): SceneGroup {
  const found = groupOfScene(scene, key);
  if (found) return found;
  const group = newGroup(key, 0, []);
  const index = scene.groups.findIndex((other) => rank(other.key) > rank(key));
  scene.groups.splice(index === -1 ? scene.groups.length : index, 0, group);
  return group;
}

export function slotOf(group: SceneGroup | undefined, id: string): Slot | undefined {
  return group?.slots.find((slot) => slot.id === id);
}

// At its place in the order of the list, among the rows on screen.
export function placeSlot(group: SceneGroup, slot: Slot, order: string[]): void {
  const index = insertionIndex(
    group.slots.map((other) => other.id),
    slot.id,
    order,
  );
  group.slots.splice(index, 0, slot);
}

export function removeSlot(group: SceneGroup | undefined, id: string): void {
  const index = group?.slots.findIndex((slot) => slot.id === id) ?? -1;
  if (group && index !== -1) group.slots.splice(index, 1);
}

// Rows that stay in their group take its new order (a new priority), each in a place one of them had.
// Rows that are leaving keep theirs.
export function sortRows(group: SceneGroup, order: string[]): void {
  const ranks = new Map(order.map((id, index) => [id, index]));
  const stayers = group.slots.filter((slot) => ranks.has(slot.id));
  const sorted = stayers.toSorted((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0));
  if (sorted.every((slot, index) => slot === stayers[index])) return;
  const queue = sorted.values();
  group.slots.splice(
    0,
    group.slots.length,
    ...group.slots.map((slot) => (ranks.has(slot.id) ? (queue.next().value ?? slot) : slot)),
  );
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
export function beat(group: SceneGroup, kind: 'glow' | 'ping' | 'bump', tone: Tone): void {
  const next = { tone, round: (group[kind]?.round ?? 0) + 1 };
  group[kind] = next;
  setTimeout(() => {
    if (group[kind]?.round === next.round) group[kind] = null;
  }, BEAT_MS[kind]);
}

function rank(key: GroupKey): number {
  return GROUPS.findIndex((group) => group.key === key);
}
