import { describe, expect, test } from 'bun:test';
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
      live: null,
    };
    expect(resumeCommand(session)).toBe(`cd '/Users/me/My Repo' && claude --resume 'x'\\''; rm -rf ~ #'`);
  });
});
