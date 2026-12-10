import { describe, expect, test } from 'bun:test';
import { startServer } from '../src/server/main';
import { fakeStripbayApp, testStore } from './helpers';

// The Open at login switch of Settings, which asks the Stripbay.app of the home: a fake one keeps its answer in a file.
const REMEMBERS =
  'state="$(dirname "$0")/state"; [ -n "$2" ] && echo "$2" > "$state"; cat "$state" 2>/dev/null || echo off';

describe('Open at login', () => {
  test('through the server: nothing to switch without Stripbay.app, then off, on and off again', async () => {
    const store = testStore();
    const server = startServer({ store, port: 0 });
    try {
      expect(await (await fetch(`${server.url}/api/settings/login`)).json()).toEqual({ state: null });
      expect((await patch(server.url, { on: true })).status).toBe(409);
      fakeStripbayApp(store.home, REMEMBERS);
      expect(await (await fetch(`${server.url}/api/settings/login`)).json()).toEqual({ state: 'off' });
      expect((await patch(server.url, { on: 'yes' })).status).toBe(400);
      expect(await (await patch(server.url, { on: true })).json()).toEqual({ state: 'on' });
      expect(await (await fetch(`${server.url}/api/settings/login`)).json()).toEqual({ state: 'on' });
      expect(await (await patch(server.url, { on: false })).json()).toEqual({ state: 'off' });
    } finally {
      await server.stop();
    }
  });
});

function patch(url: string, body: object): Promise<Response> {
  return fetch(`${url}/api/settings/login`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
