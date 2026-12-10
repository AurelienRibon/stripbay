import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { StripbayError } from '../core/errors';

// An image as RGBA bytes, row after row, in a buffer of its own (gifenc reads the whole buffer).
export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const RGB = 2;
const RGBA = 6;

// Width and height from the PNG header (IHDR chunk).
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

// Decodes the PNGs a browser captures: 8 bits per channel, RGB or RGBA, not interlaced.
export function decodePng(png: Uint8Array): Rgba {
  const { header, data } = readChunks(png);
  const { width, height } = pngSize(png);
  const [bitDepth, colorType, , , interlace] = header.subarray(8, 13);
  if (bitDepth !== 8 || (colorType !== RGB && colorType !== RGBA) || interlace !== 0) {
    throw new StripbayError('failed', `Unsupported PNG: depth ${bitDepth}, color type ${colorType}`);
  }
  const channels = colorType === RGBA ? 4 : 3;
  const pixels = unfilter(inflateSync(data), width * channels, height, channels);
  return { width, height, data: channels === 4 ? pixels : withAlpha(pixels) };
}

// Encodes an image as a PNG with its transparency. Rows go unfiltered: a capture of an interface compresses
// better that way than through the filters.
export function encodePng(image: Rgba): Uint8Array {
  const stride = image.width * 4;
  const rows = new Uint8Array((stride + 1) * image.height); // each row after its filter byte, left at 0
  for (let y = 0; y < image.height; y++) {
    rows.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header.set([8, RGBA], 8); // bit depth and color type, then the default compression, filter and interlace
  const chunks = [
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ];
  return Buffer.concat([SIGNATURE, ...chunks]);
}

// A chunk as PNG stores it: length, type, body, then the CRC of the type and the body.
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'ascii');
  out.set(body, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

// The IHDR body, and the IDAT bodies joined: the zlib stream of the filtered rows.
function readChunks(png: Uint8Array): { header: Uint8Array; data: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const text = new TextDecoder('ascii');
  let header: Uint8Array | undefined;
  const data: Uint8Array[] = [];
  for (let at = SIGNATURE.length; at + 8 <= png.length;) {
    const length = view.getUint32(at);
    const type = text.decode(png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    at += 12 + length; // length, type, body, CRC
  }
  if (!header) throw new StripbayError('failed', 'Not a PNG: no IHDR chunk');
  return { header, data: Buffer.concat(data) };
}

// Each row starts with its filter byte, then predicts each byte from its left, up and up-left neighbours.
function unfilter(filtered: Uint8Array, stride: number, height: number, bpp: number): Uint8Array {
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = filtered[y * (stride + 1)];
    const line = filtered.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = y * stride;
    const prior = row - stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? (out[row + x - bpp] ?? 0) : 0;
      const up = y > 0 ? (out[prior + x] ?? 0) : 0;
      const value = line[x] ?? 0;
      if (filter === 0) out[row + x] = value;
      else if (filter === 1) out[row + x] = value + left;
      else if (filter === 2) out[row + x] = value + up;
      else if (filter === 3) out[row + x] = value + ((left + up) >> 1);
      else if (filter === 4) {
        const upLeft = x >= bpp && y > 0 ? (out[prior + x - bpp] ?? 0) : 0;
        out[row + x] = value + paeth(left, up, upLeft);
      } else throw new StripbayError('failed', `Unsupported PNG filter ${filter}`);
    }
  }
  return out;
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

function withAlpha(rgb: Uint8Array): Uint8Array {
  const rgba = new Uint8Array((rgb.length / 3) * 4);
  for (let from = 0, to = 0; from < rgb.length; from += 3, to += 4) {
    rgba[to] = rgb[from] ?? 0;
    rgba[to + 1] = rgb[from + 1] ?? 0;
    rgba[to + 2] = rgb[from + 2] ?? 0;
    rgba[to + 3] = 255;
  }
  return rgba;
}
