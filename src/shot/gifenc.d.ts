// gifenc ships no types: the part of its API stripbay uses. https://github.com/mattdesl/gifenc
declare module 'gifenc' {
  export type Color = [number, number, number];

  export interface FrameOptions {
    palette?: Color[]; // the global palette on the first frame, a local one after
    delay?: number; // ms, rounded to hundredths of a second
    repeat?: number; // 0 loops forever, -1 plays once
    transparent?: boolean;
    transparentIndex?: number;
    dispose?: number; // 1 leaves the frame in place under the next one
  }

  export interface Encoder {
    writeFrame(index: Uint8Array, width: number, height: number, options?: FrameOptions): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array; // what is written so far, in the encoder's own buffer
  }

  export function GIFEncoder(): Encoder;

  // rgba is read through its whole underlying buffer, as 32-bit pixels.
  export function quantize(rgba: Uint8Array, maxColors: number): Color[];
  export function applyPalette(rgba: Uint8Array, palette: Color[]): Uint8Array;
}
