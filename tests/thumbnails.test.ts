import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { GifReader } from 'omggif';
import { artifactPath, thumbnailPath, type Attachment } from '../src/core/artifacts';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { createTicket } from '../src/core/tickets';
import type { Artifact } from '../src/core/types';
import { encodeGif } from '../src/shot/gif';
import { gifThumbnail } from '../src/shot/gif-thumbnail';
import { startServer, type RunningServer } from '../src/server/main';
import { tempDir, testStore } from './helpers';

const RED = [255, 0, 0, 255];
const WHITE = [255, 255, 255, 255];

describe('GIF thumbnails', () => {
  test('play the same frames at the same pace, shrunk to the height asked', () => {
    // A red block moving over white, blocks of 2 by 2 pixels: shrunk by 2, each block is one pixel.
    const frames = [null, 0, 1].map((block) => blocks(4, 2, block, 2));
    const gif = encodeGif({ width: 8, height: 4, count: 3, frame: (i) => at(frames, i).slice() }, 30);
    const thumbnail = new GifReader(run(gifThumbnail(gif, 2)));
    expect([thumbnail.width, thumbnail.height]).toEqual([4, 2]);
    expect([0, 1, 2].map((i) => thumbnail.frameInfo(i).delay)).toEqual([3, 4, 3]);
    // After the first frame, the source only draws what changed: the thumbnail plays it drawn over the frames before.
    expect(playedFrames(thumbnail)).toEqual([null, 0, 1].map((block) => blocks(4, 2, block, 1)));
  });

  test('are none for a still GIF, or one a copy would not make half as many pixels', () => {
    const still = encodeGif({ width: 8, height: 4, count: 1, frame: () => blocks(4, 2, 0, 2) }, 30);
    const short = encodeGif({ width: 8, height: 4, count: 2, frame: (i) => blocks(4, 2, i, 2) }, 30);
    expect(gifThumbnail(still, 2)).toBeNull();
    expect(gifThumbnail(short, 3)).toBeNull();
  });
});

describe('serving thumbnails', () => {
  let store: Store;
  let server: RunningServer;

  beforeAll(() => {
    store = testStore();
    server = startServer({ store, port: 0, webDist: tempDir() });
  });
  afterAll(() => server.stop());

  test('a big animated GIF shows shrunk, kept beside it, the original everywhere else', async () => {
    const [clip] = attach(store, gifFile('clip.gif', 500, 2));
    const url = clip?.url ?? '';
    const thumbnail = await gifAt(`${url}?thumbnail`);
    expect([thumbnail.width, thumbnail.height, thumbnail.numFrames()]).toEqual([3, 336, 2]);
    expect(existsSync(thumbnailOf(clip))).toBe(true);
    expect((await gifAt(`${url}?thumbnail`)).height).toBe(336); // the kept copy
    expect((await gifAt(url)).height).toBe(500);
    const kept = url.replace(/\/([^/]+)$/, '/.thumbnails/$1');
    expect((await fetch(`${server.url}${kept}`)).status).toBe(404);
  });

  test('a GIF a copy would not make much lighter, a still one, or any other image, shows as it is', async () => {
    const [small, still, png] = attach(store, gifFile('small.gif', 400, 2), gifFile('still.gif', 500, 1), {
      type: 'bytes',
      name: 'shot.png',
      data: new Uint8Array([1, 2, 3]),
      caption: '',
    });
    expect((await gifAt(`${small?.url}?thumbnail`)).height).toBe(400);
    expect((await gifAt(`${still?.url}?thumbnail`)).height).toBe(500);
    const served = await fetch(`${server.url}${png?.url}?thumbnail`);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    for (const artifact of [small, still, png]) expect(existsSync(thumbnailOf(artifact))).toBe(false);
  });

  function thumbnailOf(artifact: Artifact | undefined): string {
    const path = artifact && artifactPath(store.home, artifact);
    if (!path) throw new Error('No stored file');
    return thumbnailPath(path);
  }

  async function gifAt(url: string): Promise<GifReader> {
    const response = await fetch(`${server.url}${url}`);
    expect(response.headers.get('content-type')).toBe('image/gif');
    return new GifReader(new Uint8Array(await response.arrayBuffer()));
  }
});

// A GIF 4 pixels wide, `count` frames of a red pixel going right.
function gifFile(name: string, height: number, count: number): Attachment {
  const film = { width: 4, height, count, frame: (i: number) => blocks(4, height, i, 1) };
  return { type: 'bytes', name, data: encodeGif(film, 10), caption: '' };
}

function attach(store: Store, ...attachments: Attachment[]): Artifact[] {
  const { id } = createTicket(store, { app: 'storm', title: 'Clips' }, USER);
  return addEntry(store, id, { kind: 'progress', title: 'Filmed', attachments }, USER).artifacts;
}

// Blocks of `size` pixels, `columns` across and `rows` down, white but the one at `red` (row after row).
function blocks(columns: number, rows: number, red: number | null, size: number): Uint8Array {
  const width = columns * size;
  const rgba = new Uint8Array(width * rows * size * 4);
  for (let i = 0; i < width * rows * size; i++) {
    const block = Math.floor(i / width / size) * columns + Math.floor((i % width) / size);
    rgba.set(block === red ? RED : WHITE, i * 4);
  }
  return rgba;
}

// Each frame as a viewer shows it: drawn over the ones before, its transparent pixels left as they were.
function playedFrames(gif: GifReader): Uint8Array[] {
  const canvas = new Uint8Array(gif.width * gif.height * 4);
  return Array.from({ length: gif.numFrames() }, (_, index) => {
    gif.decodeAndBlitFrameRGBA(index, canvas);
    return canvas.slice();
  });
}

function run<T>(steps: Generator<void, T> | null): T {
  if (!steps) throw new Error('No thumbnail');
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

function at<T>(list: T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`No item ${index}`);
  return item;
}
