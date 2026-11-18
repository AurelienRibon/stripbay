import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  type ComputedRef,
  type Ref,
  type ShallowRef,
} from 'vue';
import type { AppWithCounts, TicketBrief } from '../../../src/core/types';
import { appsStarting, idStepAt, ticketsNumbered, windowStart, type IdStep } from '../lib/id-completion';
import { caretOf, textFieldOf, writeText, type TextField } from '../lib/text-field';
import { appBriefs } from './briefs';
import { visibleApps } from './privacy';

// Completes the ticket id being typed, in any text field of the page: it listens on the document, so a field has
// nothing to do for it, and `data-no-ticket-ids` on a field or around it keeps it out (a field that holds no prose).
// While options show, the arrows walk them (Page Up and Page Down by a page of a long list), Enter or Tab writes
// the one walked to, Esc puts them away: the keys are taken before the field hears them, whatever it does with
// them otherwise.

// One way to complete what is typed.
export interface IdOption {
  text: string; // what it writes: "STOIC-", then "STOIC-12"
  app: AppWithCounts;
  ticket?: TicketBrief; // the ticket it names, once the prefix is written
}

export interface IdTyping {
  field: TextField;
  step: IdStep;
}

export interface IdCompletion {
  typing: ShallowRef<IdTyping | null>; // what is being completed, null when nothing is
  options: ComputedRef<IdOption[]>;
  active: Ref<number>; // the option the arrows walked to
  first: ComputedRef<number>; // the option at the top of the list, which shows SHOWN_OPTIONS of them
  pick: (option: IdOption) => void;
  close: () => void;
}

export const SHOWN_OPTIONS = 4; // at once, the list follows the arrows through the others: a page of it

const STEPS: Partial<Record<string, number>> = {
  ArrowDown: 1,
  ArrowUp: -1,
  PageDown: SHOWN_OPTIONS,
  PageUp: -SHOWN_OPTIONS,
};
const PICKS = ['Enter', 'Tab'];
const LEAVES = ['ArrowLeft', 'ArrowRight', 'Home', 'End']; // they move the caret away

// `appOnScreen`: the key of the app the page is about, whose prefix comes first.
export function useIdCompletion(appOnScreen: () => string | null): IdCompletion {
  const typing = shallowRef<IdTyping | null>(null);
  const active = ref(0);
  const options = computed(() => (typing.value ? optionsOf(typing.value.step, appOnScreen()) : []));
  const first = computed<number>((previous) => windowStart(previous ?? 0, active.value, SHOWN_OPTIONS));
  let writing = false; // what a pick writes is not typed

  function read(field: TextField): void {
    const caret = caretOf(field);
    const step = caret === null ? null : idStepAt(field.value, caret, prefixes());
    typing.value = step && { field, step };
    active.value = 0;
    if (step?.kind === 'number') loadTickets(step.prefix);
  }

  function close(): void {
    typing.value = null;
  }

  // A prefix written, its tickets come next.
  function pick(option: IdOption): void {
    const current = typing.value;
    if (!current) return;
    writing = true;
    writeText(current.field, current.step.start, current.step.end, option.text);
    writing = false;
    if (option.ticket) close();
    else read(current.field);
  }

  // One step past an end goes round to the other one, a page stops there.
  function move(step: number): void {
    const count = options.value.length;
    const next = active.value + step;
    active.value = Math.abs(step) === 1 ? (next + count) % count : Math.min(Math.max(next, 0), count - 1);
  }

  // Only what is typed completes: the text a dictation puts in the field is not.
  function onInput(event: Event): void {
    if (writing) return;
    const field = completedFieldOf(event.target);
    if (field && event instanceof InputEvent && !event.isComposing) read(field);
    else close();
  }

  function onKeydown(event: KeyboardEvent): void {
    const current = typing.value;
    const option = options.value[active.value];
    if (!current || !option || event.isComposing) return;
    // A shortcut may send or empty the field, and what it writes is read again anyway.
    if (caretOf(current.field) !== current.step.end || event.metaKey || event.ctrlKey) return close();
    const plain = !(event.altKey || event.shiftKey);
    const step = STEPS[event.key];
    if (plain && step !== undefined) take(event, () => move(step));
    else if (plain && PICKS.includes(event.key)) take(event, () => pick(option));
    else if (plain && event.key === 'Escape') take(event, close);
    else if (step !== undefined || LEAVES.includes(event.key)) close();
  }

  function onFocusOut(event: FocusEvent): void {
    if (event.target === typing.value?.field) close();
  }

  onMounted(() => {
    document.addEventListener('input', onInput, true);
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('focusout', onFocusOut, true);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('input', onInput, true);
    document.removeEventListener('keydown', onKeydown, true);
    document.removeEventListener('focusout', onFocusOut, true);
  });

  return { typing, options, active, first, pick, close };
}

function optionsOf(step: IdStep, appOnScreen: string | null): IdOption[] {
  if (step.kind === 'prefix') {
    return appsStarting(step.typed, visibleApps.value, appOnScreen).map((app) => ({ text: `${app.prefix}-`, app }));
  }
  const app = appOfPrefix(step.prefix);
  if (!app) return [];
  return ticketsNumbered(step.digits, appBriefs.get(app.key) ?? []).map((ticket) => ({ text: ticket.id, app, ticket }));
}

function prefixes(): string[] {
  return visibleApps.value.map((app) => app.prefix);
}

function appOfPrefix(prefix: string): AppWithCounts | undefined {
  return visibleApps.value.find((app) => app.prefix === prefix);
}

function loadTickets(prefix: string): void {
  const app = appOfPrefix(prefix);
  if (app) appBriefs.load(app.key);
}

function completedFieldOf(target: EventTarget | null): TextField | null {
  const field = textFieldOf(target);
  return field && !field.closest('[data-no-ticket-ids]') ? field : null;
}

// The field and the page hear nothing of a key the completion took.
function take(event: KeyboardEvent, action: () => void): void {
  event.preventDefault();
  event.stopPropagation();
  action();
}
