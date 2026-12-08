import {
  ArrowBigUp,
  ArrowDown,
  ArrowRightToLine,
  Command,
  CornerDownLeft,
  MousePointerClick,
  type LucideIcon,
} from 'lucide-vue-next';
import { h } from 'vue';
import KeyTip from '../components/KeyTip.vue';
import type { TooltipContent } from './tooltip';

// A key of the keyboard, or the click of the mouse, as a tooltip draws it: a keycap with its icon, its name, or both.
export interface Key {
  label: string;
  icon: LucideIcon | null;
}

export const KEYS = {
  shift: { label: 'Shift', icon: ArrowBigUp },
  click: { label: 'Click', icon: MousePointerClick },
  enter: { label: 'Enter', icon: CornerDownLeft },
  esc: { label: 'Esc', icon: null },
  tab: { label: 'Tab', icon: ArrowRightToLine },
  cmd: { label: '', icon: Command },
  down: { label: '', icon: ArrowDown },
} satisfies Record<string, Key>;

// What a key, or keys pressed together, do: `keys` first, then `action`, one line in the imperative ("Send the
// message").
export interface Shortcut {
  keys: Key[];
  action: string;
}

// The tooltip of a control with shortcuts: `about` says what it is or why, when it needs saying, then one line per
// shortcut, keys first.
export function keyTip(shortcuts: Shortcut[], about = ''): TooltipContent {
  return () => [h(KeyTip, { shortcuts, about })];
}
