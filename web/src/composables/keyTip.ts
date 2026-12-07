import {
  ArrowBigUp,
  ArrowDown,
  ArrowRightToLine,
  Command,
  CornerDownLeft,
  MousePointerClick,
  type LucideIcon,
} from 'lucide-vue-next';
import { createTextVNode, h, type VNode } from 'vue';
import TipKey from '../components/TipKey.vue';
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

// A tooltip whose keys are drawn, written as a sentence: keyTip`Close ${KEYS.esc}: the conversation stays`. Text
// put in it stays text.
export function keyTip(words: TemplateStringsArray, ...parts: (Key | string)[]): TooltipContent {
  return () =>
    words.flatMap((text, index): VNode[] => {
      const part = parts[index];
      const drawn =
        part === undefined ? [] : [typeof part === 'string' ? createTextVNode(part) : h(TipKey, { k: part })];
      return text ? [createTextVNode(text), ...drawn] : drawn;
    });
}
