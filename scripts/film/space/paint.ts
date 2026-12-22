import { CanvasTexture, SRGBColorSpace } from 'three';

type Context = OffscreenCanvasRenderingContext2D;

// A picture drawn once, to lay on a thing. `raw`: numbers for a material, no colors.
export function painted(width: number, height: number, paint: (context: Context) => void, raw = false): CanvasTexture {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas to draw on');
  paint(context);
  const texture = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  if (!raw) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

// Each pixel by its place, from 0 to 1 across and down. The colors go from 0 to 255.
export function paintedBy(
  width: number,
  height: number,
  colorAt: (x: number, y: number) => readonly [number, number, number],
  raw = false,
): CanvasTexture {
  return painted(
    width,
    height,
    (context) => {
      const image = context.createImageData(width, height);
      for (let index = 0; index < width * height; index++) {
        const color = colorAt((index % width) / width, Math.floor(index / width) / height);
        image.data.set([...color, 255], index * 4);
      }
      context.putImageData(image, 0, 0);
    },
    raw,
  );
}
