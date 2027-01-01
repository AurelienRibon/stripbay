#!/usr/bin/env bun
import { join, resolve } from 'node:path';
import { shootLaunchFilm, type LaunchFilm } from './film/desk';
import { agents } from './film/launch/agents';
import { dictate } from './film/launch/dictate';
import { focus } from './film/launch/focus';
import { main } from './film/launch/main';
import { demoHome, startDemo, stopDemo } from './readme/demo';

// The films of the launch posts, silent, with captions, 1920 x 1080 at 60 frames a second:
//   bun scripts/launch-films.ts [name]... [--draft] [--built] [--out <dir>]
// All of them, or only the ones named. Each has a demo of its own, on fresh data, and plays the agents, the model and
// GitHub on it. They share a look (film/desk.ts): the whole window first, the camera close to what matters, and back.
// `--draft`: smaller and at half the pace, to look at a scene sooner. `--built`: on the UI as last built.

// A film, once the data of its demo is there: `url` is its server, `home` its $STRIPBAY_HOME.
export type LaunchFilmOf = (url: string, home: string) => LaunchFilm | Promise<LaunchFilm>;

const FILMS: Record<string, LaunchFilmOf> = { main, dictate, focus, agents };
const OUT = '/tmp/stripbay-launch';

const args = Bun.argv.slice(2);
const outAt = args.indexOf('--out');
const dir = resolve(outAt < 0 ? OUT : (args[outAt + 1] ?? OUT));
const names = args.filter((arg, index) => !arg.startsWith('--') && (outAt < 0 || index !== outAt + 1));
const unknown = names.filter((name) => !(name in FILMS));
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(', ')}. Known: ${Object.keys(FILMS).join(', ')}`);
  process.exit(1);
}
const draft = args.includes('--draft');

for (const [name, filmOf] of Object.entries(FILMS)) {
  if (names.length && !names.includes(name)) continue;
  const demo = `launch-${name}`;
  const url = await startDemo(demo, { built: args.includes('--built') });
  try {
    const out = join(dir, `${name}${draft ? '-draft' : ''}.mp4`);
    const seconds = await shootLaunchFilm(await filmOf(url, demoHome(demo)), { url, out, draft });
    console.log(`${out}: ${seconds.toFixed(1)} s`);
  } finally {
    await stopDemo(demo);
  }
}
