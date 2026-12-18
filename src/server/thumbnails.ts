import { mkdirSync, renameSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import { thumbnailPath } from '../core/artifacts';
import { gifThumbnail } from '../shot/gif-thumbnail';

// What the thumbnails of the UI load for a stored file. WebKit decodes each frame of an animated GIF at its full
// size, on the thread that runs the page, even to show it 72 pixels high: with a few big clips on screen, keys
// typed take seconds to show. A big animated GIF gets a copy THUMBNAIL_HEIGHT pixels high, made the first time a
// thumbnail asks for it and kept at its thumbnailPath. The copies are made one at a time and a frame at a time: the
// server answers in between.

const THUMBNAIL_HEIGHT = 336; // twice the tallest thumbnail of the UI (the images of a journal entry), for Retina

const making = new Map<string, Promise<boolean>>(); // by GIF, resolves to whether it got a copy
let queue: Promise<unknown> = Promise.resolve();

// The file a thumbnail of `path` shows: the copy of a big animated GIF, `path` itself for anything else.
export async function thumbnailOf(path: string): Promise<string> {
  if (extname(path).toLowerCase() !== '.gif') return path;
  const copy = thumbnailPath(path);
  if (await Bun.file(copy).exists()) return copy;
  let made = making.get(path);
  if (!made) {
    made = makeCopy(path, copy);
    making.set(path, made);
    void made.finally(() => making.delete(path));
  }
  return (await made) ? copy : path;
}

// A GIF the copy cannot be made of (a broken one) shows as it is, as the browser can.
async function makeCopy(path: string, copy: string): Promise<boolean> {
  try {
    const steps = gifThumbnail(await Bun.file(path).bytes(), THUMBNAIL_HEIGHT);
    if (!steps) return false;
    const gif = await inTurn(() => runAside(steps));
    mkdirSync(dirname(copy), { recursive: true });
    const partial = `${copy}.partial`; // a copy cut short by a restart is never taken for a whole one
    await Bun.write(partial, gif);
    renameSync(partial, copy);
    return true;
  } catch {
    return false;
  }
}

function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const turn = queue.then(task);
  queue = turn.catch(() => undefined);
  return turn;
}

// Runs the steps to the end, letting the server answer requests between two.
async function runAside<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await Bun.sleep(0);
  }
}
