import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { USER } from '../src/core/context';
import { addEntry } from '../src/core/journal';
import { loopOf } from '../src/core/loop';
import { pinArtifact } from '../src/core/pins';
import { createTicket } from '../src/core/tickets';
import { tempDir, testStore } from './helpers';

describe('a video that loops', () => {
  test('has no sound track and lasts 30 seconds at most: its size is read from the file', () => {
    expect(loopOf(file('clip.mp4', mp4({ seconds: 4, tracks: ['vide'] })))).toEqual({ width: 768, height: 362 });
    expect(loopOf(file('edge.mp4', mp4({ seconds: 30, tracks: ['vide'] })))).toEqual({ width: 768, height: 362 });
    expect(loopOf(file('phone.mov', mp4({ seconds: 4, tracks: ['vide'] })))).toEqual({ width: 768, height: 362 });
  });

  test('is found with its index after the media, as a recorder writes it', () => {
    const recorded = mp4({ seconds: 4, tracks: ['vide'], indexLast: true });
    expect(loopOf(file('recorded.mp4', recorded))).toEqual({ width: 768, height: 362 });
  });

  test('is not one with sound, one that lasts, or a file that is no MP4', () => {
    expect(loopOf(file('talk.mp4', mp4({ seconds: 4, tracks: ['vide', 'soun'] })))).toBeNull();
    expect(loopOf(file('long.mp4', mp4({ seconds: 31, tracks: ['vide'] })))).toBeNull();
    expect(loopOf(file('sound.mp4', mp4({ seconds: 4, tracks: ['soun'] })))).toBeNull();
    expect(loopOf(file('clip.webm', mp4({ seconds: 4, tracks: ['vide'] })))).toBeNull();
    expect(loopOf(file('broken.mp4', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])))).toBeNull();
    expect(loopOf(join(tempDir(), 'missing.mp4'))).toBeNull();
  });

  test('is told on its artifact and on its pin, a video to play is not', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Clips' }, USER);
    const attachments = [
      { type: 'bytes' as const, name: 'clip.mp4', data: mp4({ seconds: 4, tracks: ['vide'] }), caption: '' },
      { type: 'bytes' as const, name: 'talk.mp4', data: mp4({ seconds: 4, tracks: ['vide', 'soun'] }), caption: '' },
      { type: 'bytes' as const, name: 'shot.png', data: new Uint8Array([1, 2, 3]), caption: '' },
    ];
    const artifacts = addEntry(store, id, { kind: 'progress', title: 'Filmed', attachments }, USER).artifacts;
    expect(artifacts.map((artifact) => artifact.loop)).toEqual([{ width: 768, height: 362 }, null, null]);
    const [clip] = artifacts;
    expect(clip && pinArtifact(store, clip.id).loop).toEqual({ width: 768, height: 362 });
  });
});

function file(name: string, data: Uint8Array): string {
  const path = join(tempDir(), name);
  writeFileSync(path, data);
  return path;
}

// The boxes of an MP4 a player reads before the media: a movie header with its duration, and a header and a
// handler per track. Its video shows at 768x362.
function mp4(movie: { seconds: number; tracks: string[]; indexLast?: boolean }): Uint8Array {
  const timescale = 1000;
  const header = box('mvhd', u32(0), u32(0), u32(0), u32(timescale), u32(movie.seconds * timescale), zeros(80));
  const tracks = movie.tracks.map((handler) => {
    const shown = handler === 'vide' ? [u32(768 << 16), u32(362 << 16)] : [u32(0), u32(0)];
    const trackHeader = box('tkhd', u32(0), zeros(72), ...shown);
    return box('trak', trackHeader, box('mdia', box('hdlr', u32(0), u32(0), text(handler), zeros(13))));
  });
  const index = box('moov', header, ...tracks);
  const media = box('mdat', zeros(64));
  const parts = [box('ftyp', text('isom'), u32(512)), ...(movie.indexLast ? [media, index] : [index, media])];
  return Buffer.concat(parts);
}

function box(type: string, ...content: Uint8Array[]): Uint8Array {
  const size = 8 + content.reduce((total, part) => total + part.length, 0);
  return Buffer.concat([u32(size), text(type), ...content]);
}

function u32(value: number): Uint8Array {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function text(value: string): Uint8Array {
  return Buffer.from(value, 'latin1');
}

function zeros(length: number): Uint8Array {
  return new Uint8Array(length);
}
