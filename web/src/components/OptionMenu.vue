<script setup lang="ts" generic="T extends string">
import { Check } from 'lucide-vue-next';
import { nextTick, ref } from 'vue';
import { vTooltip } from '../composables/tooltip';

// A trigger that opens a small menu to pick one value. The menu is a popover, so it sits in the top
// layer (never clipped by a scrolling container) and closes on Esc or an outside click by itself.
// An `action` adds one last item, under a line, that does something else than picking a value.
// `checked` makes it a checklist: each pick toggles a value, and the menu stays open for the next one.
const props = defineProps<{
  options: { value: T; label: string }[];
  modelValue: T | null;
  label: string;
  action?: string;
  checked?: T[];
}>();
const emit = defineEmits<{ select: [value: T]; action: []; close: [] }>();
defineExpose({ show: showMenu });

const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLDivElement>();
const open = ref(false);

function toggle(): void {
  if (open.value) menu.value?.hidePopover();
  else showMenu();
}

function showMenu(): void {
  if (!menu.value || !trigger.value) return;
  menu.value.showPopover();
  place(menu.value, trigger.value);
  void nextTick(() => firstFocus(menu.value)?.focus());
}

function onToggle(event: Event): void {
  open.value = event instanceof ToggleEvent && event.newState === 'open';
  if (!open.value) emit('close');
}

function isChecked(value: T): boolean {
  return props.checked ? props.checked.includes(value) : value === props.modelValue;
}

function choose(value: T): void {
  if (props.checked) return emit('select', value);
  menu.value?.hidePopover();
  trigger.value?.focus();
  if (value !== props.modelValue) emit('select', value);
}

function act(): void {
  menu.value?.hidePopover();
  emit('action');
}

function onKeydown(event: KeyboardEvent): void {
  const step = MOVES[event.key];
  if (step === undefined) return;
  event.preventDefault();
  const items = [...(menu.value?.querySelectorAll<HTMLElement>('.menu-item') ?? [])];
  const current = items.findIndex((item) => item === document.activeElement);
  items[(current + step + items.length) % items.length]?.focus();
}
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="menu-trigger"
    :aria-label="label"
    v-tooltip="open ? undefined : label"
    aria-haspopup="menu"
    :aria-expanded="open"
    @click.stop.prevent="toggle"
  >
    <slot name="trigger" />
  </button>
  <div ref="menu" popover="auto" class="menu" role="menu" :aria-label="label" @toggle="onToggle" @keydown="onKeydown">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :role="checked ? 'menuitemcheckbox' : 'menuitemradio'"
      class="menu-item"
      :aria-checked="isChecked(option.value)"
      @click="choose(option.value)"
    >
      <span class="menu-icon"><slot name="option" :value="option.value" /></span>
      <span class="menu-label">{{ option.label }}</span>
      <Check v-if="isChecked(option.value)" class="menu-check" />
    </button>
    <template v-if="action">
      <div v-if="options.length" class="menu-separator" role="separator" />
      <button type="button" role="menuitem" class="menu-item menu-action" @click="act">
        <span class="menu-icon"><slot name="action-icon" /></span>
        <span class="menu-label">{{ action }}</span>
      </button>
    </template>
  </div>
</template>

<script lang="ts">
const GAP = 4;
const MOVES: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1 };

// The value checked, else the first item: the arrows walk the menu from there.
function firstFocus(menu: HTMLElement | undefined): HTMLElement | null | undefined {
  return menu?.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu?.querySelector<HTMLElement>('.menu-item');
}

// Below the trigger, or above it when there is no room left in the viewport.
function place(menu: HTMLElement, trigger: HTMLElement): void {
  const anchor = trigger.getBoundingClientRect();
  const height = menu.offsetHeight;
  const width = menu.offsetWidth;
  const below = anchor.bottom + GAP + height <= window.innerHeight;
  menu.style.top = `${below ? anchor.bottom + GAP : Math.max(GAP, anchor.top - GAP - height)}px`;
  menu.style.left = `${Math.min(anchor.left, window.innerWidth - width - GAP)}px`;
}
</script>

<style scoped>
.menu-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  border-radius: var(--radius-xs);
}

.menu {
  inset: auto;
  margin: 0;
  min-width: 168px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  opacity: 0;
  transform: translateY(-3px);
  transition:
    opacity 140ms var(--ease-out),
    transform 140ms var(--ease-out),
    display 140ms allow-discrete,
    overlay 140ms allow-discrete;
}

.menu:popover-open {
  opacity: 1;
  transform: none;
}

@starting-style {
  .menu:popover-open {
    opacity: 0;
    transform: translateY(-3px);
  }
}

.menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink);
  font-size: var(--text-md);
  text-align: left;
  cursor: pointer;
}

.menu-item:hover,
.menu-item:focus-visible {
  background: var(--surface-2);
  outline: none;
}

.menu-icon {
  display: inline-grid;
  place-items: center;
  width: 16px;
}

.menu-label {
  flex: 1;
}

.menu-separator {
  height: 1px;
  margin: 4px -4px;
  background: var(--line);
}

.menu-action {
  color: var(--ink-3);
}

.menu-action:hover,
.menu-action:focus-visible {
  color: var(--ink);
}

.menu-action .menu-icon :deep(svg) {
  width: 14px;
  height: 14px;
}

.menu-check {
  width: 14px;
  height: 14px;
  color: var(--ink-3);
}
</style>
