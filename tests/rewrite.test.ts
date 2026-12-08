import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BytesAttachment } from '../src/core/artifacts';
import { envFileValue } from '../src/core/config';
import { USER } from '../src/core/context';
import { listEvents } from '../src/core/events';
import {
  applyRewrite,
  draftImages,
  finishRewrite,
  ownerTitles,
  pendingRewrites,
  type TicketRewrite,
} from '../src/core/rewrite';
import { createTicket, deleteTicket, getTicket, updateTicket } from '../src/core/tickets';
import { agent, tempDir, testStore } from './helpers';

const REWRITE: TicketRewrite = {
  title: ' Chart switch glitches on phones ',
  body: 'Switching tabs replays the transition.\n',
  type: 'bug',
  priority: 'high',
  slug: ' Chart switch_Glitch ',
  tags: [],
};
const AUTO = { title: false, type: true, priority: true };
const CHOSEN = { title: false, type: false, priority: false };

describe('quick add rewrite', () => {
  test('replaces the typed line and keeps it in the timeline, with words for the branch', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'chart glitches when switching tabs on phone' }, USER);
    expect(applyRewrite(store, typed, REWRITE, CHOSEN)).toBe(true);
    expect(getTicket(store, typed.id)).toMatchObject({
      title: 'Chart switch glitches on phones',
      body: 'Switching tabs replays the transition.',
      slug: 'chart-switch-glitch',
    });
    expect(listEvents(store, typed.id).at(-1)).toMatchObject({ kind: 'system', author: 'user', body: typed.title });
  });

  test('writes a ticket pasted without a word from its images, with no typed line in the timeline', () => {
    const store = testStore();
    const pasted = createTicket(store, { app: 'storm', title: '' }, USER, [screenshot('img1.png')]);
    const [pending] = pendingRewrites(store);
    expect(pending?.auto).toEqual({ title: true, type: true, priority: true });
    expect(applyRewrite(store, pasted, REWRITE, pending?.auto ?? AUTO)).toBe(true);
    expect(getTicket(store, pasted.id).title).toBe('Chart switch glitches on phones');
    expect(listEvents(store, pasted.id).at(-1)).toMatchObject({
      author: 'user',
      title: 'Written by a language model from the images attached',
      body: '',
    });
  });

  test('leaves a ticket that changed or went away meanwhile', () => {
    const store = testStore();
    const renamed = createTicket(store, { app: 'storm', title: 'a' }, USER);
    updateTicket(store, renamed.id, { title: 'Renamed by hand' }, USER);
    expect(applyRewrite(store, renamed, REWRITE, CHOSEN)).toBe(false);
    expect(getTicket(store, renamed.id)).toMatchObject({ title: 'Renamed by hand', slug: null });

    const described = createTicket(store, { app: 'storm', title: 'b' }, USER);
    updateTicket(store, described.id, { body: 'Written by hand' }, USER);
    expect(applyRewrite(store, described, REWRITE, CHOSEN)).toBe(false);

    const deleted = createTicket(store, { app: 'storm', title: 'c' }, USER);
    deleteTicket(store, deleted.id, USER);
    expect(applyRewrite(store, deleted, REWRITE, AUTO)).toBe(false);
  });

  test('ignores a rewrite that is empty, too long or says nothing new', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'Fix the typo in the README' }, USER);
    expect(applyRewrite(store, typed, { ...REWRITE, title: '  ', body: 'x' }, CHOSEN)).toBe(false);
    expect(applyRewrite(store, typed, { ...REWRITE, title: 'x'.repeat(121), body: 'x' }, CHOSEN)).toBe(false);
    expect(applyRewrite(store, typed, { ...REWRITE, title: typed.title, body: '' }, CHOSEN)).toBe(false);
    expect(listEvents(store, typed.id)).toHaveLength(1);
  });

  test('sets the type and priority left on auto, and keeps the ones chosen', () => {
    const store = testStore();
    const auto = createTicket(store, { app: 'storm', title: 'chart glitches on phone' }, USER);
    expect(applyRewrite(store, auto, REWRITE, AUTO)).toBe(true);
    expect(getTicket(store, auto.id)).toMatchObject({ type: 'bug', priority: 'high' });

    const chosen = createTicket(store, { app: 'storm', title: 'dark mode', type: 'chore', priority: 'low' }, USER);
    applyRewrite(store, chosen, REWRITE, CHOSEN);
    expect(getTicket(store, chosen.id)).toMatchObject({ type: 'chore', priority: 'low' });

    const half = createTicket(store, { app: 'storm', title: 'export to csv', type: 'chore' }, USER);
    applyRewrite(store, half, REWRITE, { ...CHOSEN, priority: true });
    expect(getTicket(store, half.id)).toMatchObject({ type: 'chore', priority: 'high' });
  });

  test('sets them and the words of the branch on a line that needs no rewording', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'Fix the typo in the README' }, USER);
    const rewrite: TicketRewrite = {
      title: typed.title,
      body: '',
      type: 'chore',
      priority: 'low',
      slug: 'readme-typo',
      tags: [],
    };
    expect(applyRewrite(store, typed, rewrite, AUTO)).toBe(true);
    expect(getTicket(store, typed.id)).toMatchObject({
      title: typed.title,
      type: 'chore',
      priority: 'low',
      slug: 'readme-typo',
    });
    expect(listEvents(store, typed.id)).toHaveLength(1);
  });

  test('keeps a type or priority the owner set meanwhile', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'chart glitches on phone' }, USER);
    updateTicket(store, typed.id, { type: 'idea' }, USER);
    expect(applyRewrite(store, typed, REWRITE, AUTO)).toBe(true);
    expect(getTicket(store, typed.id)).toMatchObject({ type: 'idea', priority: 'high', title: REWRITE.title.trim() });
  });

  test('tags a ticket without tags, with the tags of its app only', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'the chart glitches' }, USER);
    expect(applyRewrite(store, typed, { ...REWRITE, tags: ['Charts', 'made-up'] }, CHOSEN)).toBe(true);
    expect(getTicket(store, typed.id).tags).toEqual(['charts']);
    expect(listEvents(store, typed.id).at(-1)).toMatchObject({ title: 'Tags: none → charts', author: 'stripbay' });

    const chosen = createTicket(store, { app: 'storm', title: 'the chart glitches', tags: ['ui'] }, USER);
    applyRewrite(store, chosen, { ...REWRITE, tags: ['charts'] }, CHOSEN);
    expect(getTicket(store, chosen.id).tags).toEqual(['ui']);

    const tagged = createTicket(store, { app: 'storm', title: 'the chart glitches' }, USER);
    updateTicket(store, tagged.id, { tags: ['ui'] }, USER);
    applyRewrite(store, tagged, { ...REWRITE, tags: ['charts'] }, CHOSEN);
    expect(getTicket(store, tagged.id).tags).toEqual(['ui']);
  });

  test('sends a ticket found to be an idea to the backlog, unless it already moved', () => {
    const store = testStore();
    const idea = { ...REWRITE, type: 'idea' } satisfies TicketRewrite;
    const typed = createTicket(store, { app: 'storm', title: 'maybe a widget some day' }, USER);
    applyRewrite(store, typed, idea, AUTO);
    expect(getTicket(store, typed.id)).toMatchObject({ type: 'idea', status: 'backlog' });
    expect(listEvents(store, typed.id).at(-1)).toMatchObject({ title: 'Status: todo → backlog', author: 'stripbay' });

    const started = createTicket(store, { app: 'storm', title: 'maybe a watch app' }, USER);
    updateTicket(store, started.id, { status: 'doing' }, USER);
    applyRewrite(store, started, idea, AUTO);
    expect(getTicket(store, started.id)).toMatchObject({ type: 'idea', status: 'doing' });
  });

  test('keeps a ticket found to be an idea to do when an agent starts on it once rewritten', () => {
    const store = testStore();
    const idea = { ...REWRITE, type: 'idea' } satisfies TicketRewrite;
    const launched = { model: 'claude-opus-5-5', effort: 'high' } as const;
    const typed = createTicket(store, { app: 'storm', title: 'try a widget', agent: launched }, USER);
    applyRewrite(store, typed, idea, AUTO);
    expect(getTicket(store, typed.id)).toMatchObject({ type: 'idea', status: 'todo' });
  });
});

describe('pending rewrites', () => {
  test('hold every new ticket, whoever creates it, with the settings left on auto', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'chart glitch' }, USER);
    const written = createTicket(store, { app: 'storm', title: 'Export', type: 'feature' }, agent('s1'));
    expect(pendingRewrites(store)).toMatchObject([
      { ticket: { id: typed.id }, auto: { type: true, priority: true } },
      { ticket: { id: written.id }, auto: { type: false, priority: true } },
    ]);
    finishRewrite(store, typed.id);
    expect(pendingRewrites(store).map((pending) => pending.ticket.id)).toEqual([written.id]);
  });

  test('give the latest titles of the owner, once rewritten, for the language of a ticket typed without words', () => {
    const store = testStore();
    const titles = ['Corriger le graphique', 'Exporter en csv', 'Ajouter un mode sombre'];
    for (const title of titles) finishRewrite(store, createTicket(store, { app: 'storm', title }, USER).id);
    createTicket(store, { app: 'storm', title: 'Written by an agent' }, agent('s1'));
    createTicket(store, { app: 'storm', title: 'still waiting for its rewrite' }, USER);
    expect(ownerTitles(store)).toEqual(titles.toReversed());
  });

  test('keep the text an agent wrote in the timeline, rewritten by Stripbay', () => {
    const store = testStore();
    const written = createTicket(store, { app: 'storm', title: 'Export', body: 'As csv' }, agent('s1'));
    applyRewrite(store, written, REWRITE, CHOSEN);
    expect(listEvents(store, written.id).at(-1)).toMatchObject({
      author: 'stripbay',
      title: 'Rewritten by a language model from the text the agent wrote',
      body: 'Export\nAs csv',
    });
  });
});

describe('draft images', () => {
  test('are the images of the ticket a model reads, small enough for its API', () => {
    const store = testStore();
    const attached = [
      screenshot('error.png', 9),
      screenshot('logo.svg', 9),
      screenshot('photo.jpg', 4_000_000),
      screenshot('notes.txt', 9),
    ];
    const ticket = createTicket(store, { app: 'storm', title: 'fix this' }, USER, attached);
    expect(draftImages(store, ticket.id)).toEqual([{ type: 'image/png', data: new Uint8Array(9) }]);
  });
});

describe('.env file', () => {
  test('gives the value of a name, without quotes or the export keyword', () => {
    const path = join(tempDir(), '.env');
    writeFileSync(path, '# keys\nOTHER=1\nexport ANTHROPIC_API_KEY = "sk-ant-123"\nEMPTY=\n');
    expect(envFileValue(path, 'ANTHROPIC_API_KEY')).toBe('sk-ant-123');
    expect(envFileValue(path, 'OTHER')).toBe('1');
    expect(envFileValue(path, 'EMPTY')).toBeNull();
    expect(envFileValue(path, 'MISSING')).toBeNull();
    expect(envFileValue(join(tempDir(), '.env'), 'OTHER')).toBeNull();
  });
});

function screenshot(name: string, size = 9): BytesAttachment {
  return { type: 'bytes', name, data: new Uint8Array(size), caption: '' };
}
