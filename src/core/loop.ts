import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { extname } from 'node:path';
import type { Loop } from './types';

// A video the UI shows as it shows a GIF, playing in a loop among the images: one without a sound track, a few
// seconds long, as `stripbay clip` films them. Read from the boxes of the MP4 (ISO 14496-12), which a .mov has too.

const MAX_SECONDS = 30; // longer, it is a recording to play and seek
const MAX_INDEX_BYTES = 1 << 20; // the moov box of a clip is a few KB, a bigger one indexes a long video
const EXTENSIONS = new Set(['.mp4', '.m4v', '.mov']);

const loops = new Map<string, Loop | null>(); // by path: a stored file never changes

// How the video at `path` loops, null when it is to be played as a video (or cannot be read).
export function loopOf(path: string): Loop | null {
  if (!EXTENSIONS.has(extname(path).toLowerCase())) return null;
  const known = loops.get(path);
  if (known !== undefined) return known;
  try {
    const index = readIndex(path);
    const loop = index && loopIn(index);
    loops.set(path, loop);
    return loop;
  } catch {
    return null; // missing, or cut short: not remembered, the file may come back whole
  }
}

interface Box {
  type: string;
  start: number; // of what it holds
  end: number;
}

function loopIn(moov: Buffer): Loop | null {
  const boxes = boxesIn(moov, 0, moov.length);
  const header = boxes.find((box) => box.type === 'mvhd');
  const tracks = boxes.filter((box) => box.type === 'trak').map((box) => trackIn(moov, box));
  const [video] = tracks.filter((track) => track.handler === 'vide');
  if (!header || !video || tracks.some((track) => track.handler === 'soun')) return null;
  if (secondsIn(moov, header) > MAX_SECONDS || !video.width || !video.height) return null;
  return { width: video.width, height: video.height };
}

// The kind of a track (vide, soun) and the size it shows at: the last two fields of its header, in 16.16.
function trackIn(moov: Buffer, track: Box): { handler: string; width: number; height: number } {
  const boxes = boxesIn(moov, track.start, track.end);
  const header = boxes.find((box) => box.type === 'tkhd');
  const media = boxes.find((box) => box.type === 'mdia');
  const handler = media && boxesIn(moov, media.start, media.end).find((box) => box.type === 'hdlr');
  return {
    handler: handler ? moov.toString('latin1', handler.start + 8, handler.start + 12) : '',
    width: header ? Math.round(moov.readUInt32BE(header.end - 8) / 65536) : 0,
    height: header ? Math.round(moov.readUInt32BE(header.end - 4) / 65536) : 0,
  };
}

// The duration of the movie header over its time scale. Version 1 holds its dates and duration on 64 bits.
function secondsIn(moov: Buffer, header: Box): number {
  const wide = moov.readUInt8(header.start) === 1;
  const scaleAt = header.start + (wide ? 20 : 12);
  const duration = wide ? Number(moov.readBigUInt64BE(scaleAt + 4)) : moov.readUInt32BE(scaleAt + 4);
  return duration / moov.readUInt32BE(scaleAt);
}

function boxesIn(data: Buffer, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    const size = data.readUInt32BE(at);
    if (size < 8 || at + size > to) break; // 64-bit sizes are for media data, not for what an index holds
    boxes.push({ type: data.toString('latin1', at + 4, at + 8), start: at + 8, end: at + size });
    at += size;
  }
  return boxes;
}

// What the moov box holds, found by walking the top boxes of the file without reading the media. Null for a file
// that is no MP4, or has an index too big to be a clip.
function readIndex(path: string): Buffer | null {
  const fd = openSync(path, 'r');
  try {
    const fileSize = fstatSync(fd).size;
    const head = Buffer.alloc(16);
    for (let at = 0; at + 8 <= fileSize;) {
      if (readSync(fd, head, 0, 16, at) < 8) return null;
      const small = head.readUInt32BE(0);
      const size = small === 1 ? Number(head.readBigUInt64BE(8)) : small === 0 ? fileSize - at : small;
      const headerSize = small === 1 ? 16 : 8;
      if (size < headerSize) return null;
      if (head.toString('latin1', 4, 8) === 'moov') {
        const length = size - headerSize;
        if (length > MAX_INDEX_BYTES) return null;
        const moov = Buffer.alloc(length);
        if (readSync(fd, moov, 0, length, at + headerSize) !== length) throw new Error('moov cut short');
        return moov;
      }
      at += size;
    }
    return null;
  } finally {
    closeSync(fd);
  }
}
