import { describe, expect, test } from 'bun:test';
import { createApp, updateApp } from '../src/core/apps';
import { askAside } from '../src/core/asides';
import { claimTicket } from '../src/core/claim';
import { STRIPBAY, USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { insertEvent } from '../src/core/events';
import { addEntry } from '../src/core/journal';
import { launchAgent, stopAgent } from '../src/core/launch';
import { moveTicket } from '../src/core/move';
import { listOwnerMoves } from '../src/core/owner-moves';
import { handleRequest } from '../src/core/requests';
import { finishRewrite } from '../src/core/rewrite';
import { scheduleTicket } from '../src/core/schedule';
import { formatStartAt } from '../src/core/start-time';
import { createTicket, deleteTicket, setStatus, updateTicket } from '../src/core/tickets';
import type { AgentLaunch, OwnerMove } from '../src/core/types';
import { setWaiting, stopWaiting } from '../src/core/waiting';
import { agent, fakeLauncher, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

const AGENT = agent('s1');
const OPUS: AgentLaunch = { model: 'claude-opus-5-5', effort: 'high' };
const NOW = Date.now();

describe("the owner's moves on an app", () => {
  test('tell a ticket sent back as one move, with his words: the comment, the status and the agent resumed', () => {
    const store = testStore();
    const id = inReview(store, 'Chart', 60);
    const comment = ago(store, 5, () => {
      const { id: written } = addEntry(
        store,
        id,
        { kind: 'comment', title: 'Keep the old colors', body: 'All.' },
        USER,
      );
      updateTicket(store, id, { status: 'doing' }, USER);
      insertEvent(store, id, { kind: 'system', title: 'Agent resumed: storm - chart' }, USER, at(5));
      return written;
    });
    expect(listOwnerMoves(store, 'storm', 10)).toEqual([
      {
        kind: 'sent back',
        ticketId: id,
        ticketTitle: 'Chart',
        eventId: comment,
        change: { from: 'review', to: 'doing', approved: false, prsLeftOpen: false },
        words: 'Keep the old colors All.',
        about: '',
        at: at(5),
      },
    ]);
  });

  test('tell a question asked on the side as a move of its own, apart from what he does with the ticket', () => {
    const store = testStore();
    const id = inReview(store, 'Chart', 60);
    const asked = ago(store, 20, () => askAside(store, id, { title: 'Why no entry animation?', body: 'At all.' }));
    expect(listOwnerMoves(store, 'storm', 10)).toEqual([
      {
        kind: 'asked',
        ticketId: id,
        ticketTitle: 'Chart',
        eventId: asked.id,
        change: null,
        words: 'Why no entry animation? At all.',
        about: '',
        at: at(20),
      },
    ]);

    // Asked, then moved back to doing in the same gesture: no words sent the ticket back.
    ago(store, 5, () => {
      askAside(store, id, { title: 'And on Android?' });
      updateTicket(store, id, { status: 'doing' }, USER);
    });
    expect(brief(listOwnerMoves(store, 'storm', 10))).toEqual([
      ['status', id, ''],
      ['asked', id, 'Why no entry animation? At all.'],
    ]);
  });

  test('are his gestures, the last one first', () => {
    const store = testStore();
    const [first, second] = [inReview(store, 'First', 90), inReview(store, 'Second', 80)];
    ago(store, 30, () => addEntry(store, first, { kind: 'comment', title: 'One thing' }, USER));
    ago(store, 20, () => updateTicket(store, second, { status: 'done' }, USER));
    ago(store, 10, () => updateTicket(store, first, { status: 'done' }, USER));
    ago(store, 2, () => setStatus(store, second, 'doing', AGENT));
    expect(brief(listOwnerMoves(store, 'storm', 10))).toEqual([
      ['approved', first, ''],
      ['approved', second, ''],
      ['commented', first, 'One thing'],
    ]);
    expect(brief(listOwnerMoves(store, 'storm', 1))).toEqual([['approved', first, '']]);
  });

  test('tell a ticket he wrote, named after its creation whatever comes with it, unless he closed it at once', () => {
    const store = testStore();
    const { id: typed } = ago(store, 30, () => createTicket(store, { app: 'storm', title: 'Typed' }, USER));
    const [created] = lastEventIds(store, 1);
    const scheduled = ago(store, 20, () => {
      const { id } = createTicket(store, { app: 'storm', title: 'Scheduled' }, USER);
      return scheduleTicket(store, id, { startAt: new Date(NOW + 3_600_000).toISOString(), agent: OPUS }, USER).id;
    });
    const dropped = ago(store, 15, () => {
      const { id } = createTicket(store, { app: 'storm', title: 'Dropped' }, USER);
      return updateTicket(store, id, { status: 'dropped' }, USER).id;
    });
    ago(store, 10, () => addEntry(store, typed, { kind: 'comment', title: 'And the legend' }, USER));
    const moves = listOwnerMoves(store, 'storm', 10);
    expect(moves.map((move) => [move.kind, move.ticketId, move.about, move.words])).toEqual([
      ['commented', typed, '', 'And the legend'],
      ['dropped', dropped, '', ''],
      ['created', scheduled, '', ''],
      ['created', typed, '', ''],
    ]);
    expect(moves[3]).toMatchObject({ ticketTitle: 'Typed', eventId: created, change: null, at: at(30) });
  });

  test('keep what he did on a ticket before approving it', () => {
    const store = testStore();
    const id = open(store, 'Chart', 90);
    insertEvent(store, id, { kind: 'system', title: 'Agent launched: Opus 5.5, high effort' }, USER, at(90));
    ago(store, 60, () => {
      claimTicket(store, id, AGENT, NO_LIVE);
      addEntry(store, id, { kind: 'summary', title: 'Fixed' }, AGENT);
    });
    ago(store, 40, () => {
      addEntry(store, id, { kind: 'comment', title: 'Go A' }, USER);
      updateTicket(store, id, { status: 'doing' }, USER);
    });
    ago(store, 20, () => addEntry(store, id, { kind: 'summary', title: 'Fixed for A' }, AGENT));
    ago(store, 10, () => updateTicket(store, id, { status: 'done' }, USER));
    expect(brief(listOwnerMoves(store, 'storm', 10))).toEqual([
      ['approved', id, ''],
      ['sent back', id, 'Go A'],
      ['launched', id, ''],
    ]);
  });

  test('read his events no further than the moves asked for need, as often as asked', () => {
    const store = testStore();
    const ids = [50, 40, 30, 20].map((minutes) =>
      ago(store, minutes, () => {
        const { id } = createTicket(store, { app: 'storm', title: `Ticket ${minutes}` }, USER);
        updateTicket(store, id, { status: 'done' }, USER);
        return id;
      }),
    );
    for (const _ of [1, 2, 3]) {
      expect(listOwnerMoves(store, 'storm', 2).map((move) => move.ticketId)).toEqual(ids.slice(2).toReversed());
    }
    expect(listOwnerMoves(store, 'storm', 10).map((move) => move.ticketId)).toEqual(ids.toReversed());
  });

  test('read as many of his events as it takes, past many that are no move', () => {
    const store = testStore();
    const old = open(store, 'Old', 600);
    ago(store, 500, () => addEntry(store, old, { kind: 'comment', title: 'Long ago' }, USER));
    const tagged = open(store, 'Tagged', 400);
    for (let minutes = 300; minutes > 0; minutes -= 0.5) {
      insertEvent(store, tagged, { kind: 'system', title: 'Tags: +ui' }, USER, at(minutes));
    }
    expect(brief(listOwnerMoves(store, 'storm', 10))).toEqual([['commented', old, 'Long ago']]);
  });

  test('name what he did with the status: approved, approved and sent back, answered, dropped, or moved', () => {
    const store = testStore();
    const approved = inReview(store, 'Approved', 90);
    ago(store, 50, () => {
      addEntry(store, approved, { kind: 'comment', title: 'And the legend too' }, USER);
      updateTicket(store, approved, { status: 'doing', approve: true }, USER);
    });
    const answered = open(store, 'Answered', 90);
    ago(store, 45, () => addEntry(store, answered, { kind: 'question', title: 'A or B?' }, AGENT));
    ago(store, 40, () => {
      addEntry(store, answered, { kind: 'comment', title: 'Go A' }, USER);
      updateTicket(store, answered, { status: 'todo' }, USER);
    });
    const dropped = open(store, 'Dropped', 90);
    ago(store, 30, () => updateTicket(store, dropped, { status: 'dropped' }, USER));
    const parked = open(store, 'Parked', 90);
    ago(store, 20, () => updateTicket(store, parked, { status: 'backlog' }, USER));
    expect(listOwnerMoves(store, 'storm', 10).map((move) => [move.kind, move.change?.to, move.words])).toEqual([
      ['status', 'backlog', ''],
      ['dropped', 'dropped', ''],
      ['answered', 'todo', 'Go A'],
      ['approved', 'doing', 'And the legend too'],
    ]);
  });

  test('tell what the status does not: a wait, a request ended, a schedule, a ticket brought from another app', () => {
    const store = testStore();
    createApp(store, { key: 'pitch', name: 'Pitch', prefix: 'PITCH' });
    const waiting = inReview(store, 'Waiting', 90);
    ago(store, 60, () => setWaiting(store, waiting, 'The review of a colleague', USER));
    const taken = inReview(store, 'Taken back', 90);
    ago(store, 55, () => setWaiting(store, taken, '', USER));
    ago(store, 50, () => stopWaiting(store, taken, USER));
    const asked = open(store, 'Asked', 90);
    ago(store, 45, () => claimTicket(store, asked, AGENT, NO_LIVE));
    const request = ago(store, 42, () =>
      addEntry(store, asked, { kind: 'request', title: 'Delete the bucket' }, AGENT),
    );
    ago(store, 40, () => {
      addEntry(store, asked, { kind: 'comment', title: 'Done, it is gone' }, USER);
      handleRequest(store, request.id, USER);
    });
    const scheduled = open(store, 'Scheduled', 90);
    finishRewrite(store, scheduled);
    const startAt = new Date(NOW + 3_600_000).toISOString();
    ago(store, 30, () => scheduleTicket(store, scheduled, { startAt, agent: OPUS }, USER));
    const elsewhere = createTicket(store, { app: 'pitch', title: 'Moved' }, AGENT).id;
    const moved = ago(store, 20, () => moveTicket(store, elsewhere, 'storm', USER)).id;
    expect(
      listOwnerMoves(store, 'storm', 10).map((move) => [move.kind, move.ticketId, move.about, move.words]),
    ).toEqual([
      ['moved', moved, `${elsewhere} (Pitch)`, ''],
      ['scheduled', scheduled, `${formatStartAt(startAt)}: Opus 5.5, high effort`, ''],
      ['handled', asked, 'Delete the bucket', 'Done, it is gone'],
      ['took back', taken, '', ''],
      ['waiting', taken, '', ''],
      ['waiting', waiting, 'The review of a colleague', ''],
    ]);
    expect(listOwnerMoves(store, 'pitch', 10)).toEqual([]);
  });

  test('name an agent launched or stopped after the agent, not after the status its ticket takes', async () => {
    const store = testStore();
    updateApp(store, 'storm', { paths: [tempDir()] });
    const launcher = fakeLauncher();
    const launched = open(store, 'Launched', 90);
    await launchAgent(store, launcher, launched, OPUS, () => NO_LIVE);
    const stopped = open(store, 'Stopped', 90);
    await launchAgent(store, launcher, stopped, OPUS, () => NO_LIVE);
    const live = liveMap({ sessionId: 's2', name: 'storm - stopped', jobId: 'job2' });
    await stopAgent(store, launcher, stopped, 's2', () => live);
    expect(listOwnerMoves(store, 'storm', 10).map((move) => [move.kind, move.ticketId, move.about])).toEqual([
      ['stopped', stopped, ''],
      ['launched', launched, 'Opus 5.5, high effort'],
    ]);
  });

  test('leave out what he did not do on a ticket: its tags, the tickets agents added, what they and Stripbay wrote', () => {
    const store = testStore();
    const tagged = open(store, 'Tagged', 90);
    ago(store, 50, () => updateTicket(store, tagged, { tags: ['ui'] }, USER));
    const worked = open(store, 'Worked on', 90);
    ago(store, 40, () => claimTicket(store, worked, AGENT, NO_LIVE));
    ago(store, 30, () => addEntry(store, worked, { kind: 'summary', title: 'Fixed' }, AGENT));
    ago(store, 20, () => insertEvent(store, worked, { kind: 'system', title: 'PR #7: merged' }, STRIPBAY, at(20)));
    expect(listOwnerMoves(store, 'storm', 10)).toEqual([]);
  });

  test('keep what he wrote earlier out of a later gesture', () => {
    const store = testStore();
    const id = inReview(store, 'Chart', 90);
    ago(store, 30, () => addEntry(store, id, { kind: 'comment', title: 'A note for later' }, USER));
    const [status] = ago(store, 10, () => {
      updateTicket(store, id, { status: 'done' }, USER);
      return lastEventIds(store, 1);
    });
    expect(listOwnerMoves(store, 'storm', 10)).toMatchObject([
      { kind: 'approved', words: '', eventId: status },
      { kind: 'commented', words: 'A note for later' },
    ]);
  });

  test('cut long words short, on one line', () => {
    const store = testStore();
    const id = open(store, 'Chart', 90);
    ago(store, 10, () =>
      addEntry(store, id, { kind: 'comment', title: 'First line', body: 'word '.repeat(100) }, USER),
    );
    const [move] = listOwnerMoves(store, 'storm', 10);
    expect(move).toMatchObject({ kind: 'commented', ticketId: id });
    expect(move?.words).toStartWith('First line word word');
    expect(move?.words).toEndWith('word…');
    expect(move?.words.length).toBeLessThanOrEqual(281);
  });

  test('remember a ticket he deleted, in its app, though nothing else is left of it', () => {
    const store = testStore();
    createApp(store, { key: 'pitch', name: 'Pitch', prefix: 'PITCH' });
    const kept = inReview(store, 'Kept', 90);
    ago(store, 30, () => updateTicket(store, kept, { status: 'done' }, USER));
    const gone = open(store, 'Gone', 90);
    ago(store, 20, () => addEntry(store, gone, { kind: 'comment', title: 'Not needed after all' }, USER));
    deleteTicket(store, gone, USER);
    deleteTicket(store, open(store, 'Removed by an agent', 90), AGENT);
    const moves = listOwnerMoves(store, 'storm', 10);
    expect(moves).toMatchObject([
      { kind: 'deleted', ticketId: gone, ticketTitle: 'Gone', eventId: null, words: '' },
      { kind: 'approved', ticketId: kept },
    ]);
    expect(Date.parse(moves[0]?.at ?? '')).toBeGreaterThanOrEqual(NOW);
    expect(listOwnerMoves(store, 'pitch', 10)).toEqual([]);
    expect(listOwnerMoves(store, 'storm', 1)).toMatchObject([{ kind: 'deleted' }]);
  });

  test('follow an app that takes another key', () => {
    const store = testStore();
    deleteTicket(store, open(store, 'Gone', 90), USER);
    updateApp(store, 'storm', { key: 'gale' });
    expect(listOwnerMoves(store, 'gale', 10)).toMatchObject([{ kind: 'deleted', ticketTitle: 'Gone' }]);
  });
});

function brief(moves: OwnerMove[]): [string, string, string][] {
  return moves.map((move) => [move.kind, move.ticketId, move.words]);
}

// A ticket an agent added that long ago: no move of the owner.
function open(store: Store, title: string, minutesAgo: number): string {
  return ago(store, minutesAgo, () => createTicket(store, { app: 'storm', title }, AGENT)).id;
}

// A ticket its agent handed over for review.
function inReview(store: Store, title: string, minutesAgo: number): string {
  const id = open(store, title, minutesAgo);
  ago(store, minutesAgo, () => {
    claimTicket(store, id, AGENT, NO_LIVE);
    addEntry(store, id, { kind: 'summary', title: 'Fixed' }, AGENT);
  });
  return id;
}

// Runs `act`, then dates the events it wrote to that long ago.
function ago<T>(store: Store, minutes: number, act: () => T): T {
  const [before = 0] = lastEventIds(store, 1);
  const result = act();
  store.db.run('UPDATE events SET created_at = ? WHERE id > ?', [at(minutes), before]);
  return result;
}

function at(minutesAgo: number): string {
  return new Date(NOW - minutesAgo * 60_000).toISOString();
}

// The last events written, newest first.
function lastEventIds(store: Store, count: number): number[] {
  return store.db
    .query<{ id: number }, [number]>('SELECT id FROM events ORDER BY id DESC LIMIT ?')
    .all(count)
    .map((row) => row.id);
}
