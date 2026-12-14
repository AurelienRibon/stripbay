import type { Ref } from 'vue';
import { useGlide, type GlideGroup } from '../app/glide';
import type { Scene } from '../app/scene';
import { olderShown, onOthersShown } from './state';
import type { CallStrip, Strip, TicketStrip } from './strips';

// The rack of the Overview moves as the ticket list of an app does (glide.ts): a strip that goes from one
// designator to another flies there, one that arrives gets its place opened first, one that leaves closes its gap,
// and a pile takes in the strips that go behind it.

// Where a strip is in the rack: the fresh calls under Needs you, the older ones piled up behind them, the tickets
// waiting on others piled up too, then In progress and Done today.
export type RackGroup = 'fresh' | 'older' | 'onOthers' | 'working' | 'done';

export interface Rack {
  fresh: CallStrip[];
  older: CallStrip[];
  onOthers: TicketStrip[];
  working: TicketStrip[];
  done: TicketStrip[];
}

const LAYOUT: GlideGroup<RackGroup>[] = [
  { key: 'fresh', tone: 'amber' },
  { key: 'older', tone: 'amber', folds: true },
  { key: 'onOthers', tone: 'teal', folds: true },
  { key: 'working', tone: 'green' },
  { key: 'done', tone: 'green' },
];

// From a component's setup: the scene of the rack, which glides to the strips of `rack`, null while they load.
// `root` is the rack, which holds its flights.
export function useRackGlide(rack: () => Rack | null, root: Ref<HTMLElement | null>) {
  return useGlide<RackGroup, Strip>(
    {
      layout: LAYOUT,
      groups: () => {
        const strips = rack();
        return strips
          ? LAYOUT.map(({ key }) => ({ key, items: strips[key] })).filter((group) => group.items.length)
          : undefined;
      },
      context: () => '',
      unfolded: (key) => (key === 'older' ? olderShown.value : onOthersShown.value),
      words: (strip) => `${strip.ticket.priority}\n${strip.ticket.title}`,
      page: Infinity,
    },
    root,
  );
}

// Changes whenever the scene draws other strips, or the same ones elsewhere.
export function sceneShape(scene: Scene<RackGroup>): string {
  const slots = scene.groups.flatMap((group) => group.slots.map((slot) => `${slot.key}/${slot.kind}/${slot.hidden}`));
  return [...slots, ...scene.flights.map((flight) => `fly:${flight.id}`)].join(' ');
}
