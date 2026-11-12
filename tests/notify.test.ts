import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { addEntry } from '../src/core/journal';
import { createTicket, setStatus } from '../src/core/tickets';
import type { ChangeHub } from '../src/server/changes';
import { notifyHandovers } from '../src/server/notify';
import { agent, testStore } from './helpers';

describe('notifications', () => {
  test('tell the owner when an agent asks a question or hands a ticket over, once each', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Chart glitch' }, USER);
    addEntry(store, id, { kind: 'question', title: 'Asked before the server started' }, agent('s1'));
    const { hub, notices } = watch(store);

    setStatus(store, id, 'doing', agent('s1'));
    addEntry(store, id, { kind: 'progress', title: 'Reproduced' }, agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'Any news?' }, USER);
    hub.notify();
    expect(notices).toEqual([]);

    addEntry(store, id, { kind: 'question', title: 'Dark mode too?' }, agent('s1'));
    hub.notify();
    addEntry(store, id, { kind: 'summary', title: 'Fixed the glitch' }, agent('s1'));
    hub.notify();
    hub.notify();
    expect(notices).toEqual([
      [`${id} needs your answer`, 'Dark mode too?'],
      [`${id} is ready for review`, 'Fixed the glitch'],
    ]);
  });

  test('name a ticket of a private app by its id only', () => {
    const store = testStore();
    createApp(store, { key: 'secret', name: 'Secret', prefix: 'SEC', private: true });
    const { id } = createTicket(store, { app: 'secret', title: 'Hush' }, USER);
    const { hub, notices } = watch(store);
    addEntry(store, id, { kind: 'summary', title: 'Done with the hush thing' }, agent('s1'));
    hub.notify();
    expect(notices).toEqual([['SEC-1 is ready for review', '']]);
  });
});

// A change hub the test fires by hand, and what the owner was told.
function watch(store: ReturnType<typeof testStore>): { hub: ChangeHub; notices: [string, string][] } {
  const listeners = new Set<() => void>();
  const hub: ChangeHub = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => listeners.forEach((listener) => listener()),
    stop: () => {},
  };
  const notices: [string, string][] = [];
  notifyHandovers(store, hub, (headline, detail) => notices.push([headline, detail]));
  return { hub, notices };
}
