import { describe, expect, test } from 'bun:test';
import { injectNonBreakingSpaces } from '../web/src/lib/format';
import { resumeCommand } from '../web/src/ticket/sessions';

describe('web helpers', () => {
  test('the resume command quotes the directory and the session id', () => {
    const session = {
      ticketId: 'STOIC-1',
      sessionId: "x'; rm -rf ~ #",
      cwd: '/Users/me/My Repo',
      branch: null,
      name: null,
      firstSeenAt: '',
      lastSeenAt: '',
      claimed: false,
      live: null,
    };
    expect(resumeCommand(session)).toBe(`cd '/Users/me/My Repo' && claude --resume 'x'\\''; rm -rf ~ #'`);
  });
});

describe('non-breaking spaces', () => {
  test('glue double punctuation and guillemets to their word', () => {
    expect(injectNonBreakingSpaces('Le besoin : suivre ; vite ! Non ? « oui »')).toBe(
      'Le besoin : suivre ; vite ! Non ? « oui »',
    );
  });

  test('leave text without a space before the mark alone', () => {
    expect(injectNonBreakingSpaces('Ready: https://example.com/a?b=c!')).toBe('Ready: https://example.com/a?b=c!');
  });
});
