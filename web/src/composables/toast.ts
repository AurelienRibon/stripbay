import { ref } from 'vue';
import { ApiError } from '../lib/api-error';

export interface Toast {
  id: number;
  message: string; // after the ticket id when there is one: "agent launched"
  tone: 'error' | 'info';
  to?: string; // the page the toast opens when clicked
  ticketId?: string; // the ticket it is about: a newer toast of the same ticket takes its place
}

const TOAST_MS = 5000;
const ERROR_MS = 6500;
const AFTER_HOLD_MS = 1500; // the least a toast stays once the pointer leaves

export const toasts = ref<Toast[]>([]);
let nextId = 1;

export function showToast(message: string, tone: Toast['tone'] = 'info', to?: string): void {
  add({ id: nextId++, message, tone, to });
}

// "STORM-8 added": opens the ticket, and replaces the toast already showing for it rather than stacking.
export function showTicketToast(ticketId: string, what: string): void {
  const known = toasts.value.find((toast) => toast.ticketId === ticketId);
  const toast: Toast = { id: known?.id ?? nextId++, message: what, tone: 'info', to: `/t/${ticketId}`, ticketId };
  if (!known) return add(toast);
  toasts.value = toasts.value.map((shown) => (shown.id === toast.id ? toast : shown));
  schedule(toast);
}

export function dismissToast(id: number): void {
  clearTimeout(clocks.get(id)?.timer);
  clocks.delete(id);
  toasts.value = toasts.value.filter((toast) => toast.id !== id);
}

// While the pointer is on the toasts, none goes away.
export function holdToasts(): void {
  held = true;
  const now = Date.now();
  for (const clock of clocks.values()) {
    clearTimeout(clock.timer);
    clock.remaining -= now - clock.since;
  }
}

export function releaseToasts(): void {
  held = false;
  for (const [id, clock] of clocks) start(id, clock, Math.max(clock.remaining, AFTER_HOLD_MS));
}

// Runs a write; a failure becomes an error toast and resolves to null, so callers only handle success. A failure
// Stripbay's journal tells in full opens its entry there.
export async function attempt<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error), 'error', journalPath(error));
    return null;
  }
}

function journalPath(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.journal === undefined) return undefined;
  return error.journal === null ? '/journal' : `/journal#${error.journal}`;
}

// The newest last: the stack shows it on top.
function add(toast: Toast): void {
  toasts.value = [...toasts.value, toast];
  schedule(toast);
}

// Each toast's time left, counted only while the toasts are not held.
interface Clock {
  remaining: number;
  since: number;
  timer?: ReturnType<typeof setTimeout>;
}

const clocks = new Map<number, Clock>();
let held = false;

function schedule(toast: Toast): void {
  clearTimeout(clocks.get(toast.id)?.timer);
  const clock: Clock = { remaining: toast.tone === 'error' ? ERROR_MS : TOAST_MS, since: Date.now() };
  clocks.set(toast.id, clock);
  if (!held) start(toast.id, clock, clock.remaining);
}

function start(id: number, clock: Clock, ms: number): void {
  clock.remaining = ms;
  clock.since = Date.now();
  clock.timer = setTimeout(() => dismissToast(id), ms);
}
