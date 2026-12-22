import { ImageBitmapLoader, NoToneMapping, Scene, Texture, Vector2, WebGLRenderer } from 'three';
import { LANDED } from './beats';
import { closingCamera, openingCamera, type CameraMan } from './camera';
import { curve } from './curves';
import { FONTS } from './faces';
import { buildFlock } from './flock';
import { buildGround } from './ground';
import { buildLaptop } from './laptop';
import { Lens } from './lens';
import { lightUp } from './light';
import { coverRows } from './rows';
import { buildScreen } from './screen';
import type { OpeningScene } from './types';

// The opening of the main film, in the page: a scene in three dimensions drawn over the desk, picture by picture, and
// taken away once the screen of its laptop fills the picture.

export interface Opening {
  build(canvas: HTMLCanvasElement, scene: OpeningScene): Promise<void>;
  open(t: number, samples: number): void; // draws the opening at that time, in seconds
  close(t: number, samples: number): void; // and the end of the film
  showOnScreen(app: string): Promise<void>; // another picture of the app
}

const CLOSING_S = 4;
const bloom = curve([0, 0.32], [LANDED - 1.6, 0.25], [LANDED - 0.5, 0]);
const plain = curve([LANDED - 0.9, 0], [LANDED - 0.1, 1]);

export function createOpening(): Opening {
  let draw: ((t: number, samples: number, closing: boolean) => void) | null = null;
  const picture = new Texture<ImageBitmap>();
  const showOnScreen = async (app: string) => {
    const bitmap = await new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' }).loadAsync(app);
    picture.dispose();
    picture.image = bitmap;
    picture.flipY = false;
    picture.needsUpdate = true;
  };
  return {
    showOnScreen,
    async build(canvas, { tickets, slots, rows, app }) {
      await Promise.all(FONTS.map((font) => document.fonts.load(font)));
      await showOnScreen(app);
      const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      renderer.toneMapping = NoToneMapping;
      renderer.shadowMap.enabled = true;
      renderer.setSize(canvas.width, canvas.height, false);
      const size = new Vector2(canvas.width, canvas.height);
      const scene = new Scene();
      const screen = buildScreen(picture);
      const laptop = buildLaptop(screen.material);
      const ground = buildGround(size);
      scene.add(laptop.group, ground.mesh);
      const flock = buildFlock(scene, tickets, slots, laptop);
      const covers = coverRows(scene, laptop, rows, flock.landings);
      const lights = lightUp(scene, renderer, laptop);
      const lens = new Lens(renderer, size);
      const opening = openingCamera(flock.firstPane, laptop);
      const closing = closingCamera(laptop, CLOSING_S);
      draw = (t, samples, isClosing) => {
        const at = isClosing ? LANDED + t : t; // the end finds the scene as the opening left it
        flock.draw(at);
        const cameraMan: CameraMan = isClosing ? closing : opening;
        lens.expose(scene, {
          t,
          samples,
          cameraMan,
          bloom: isClosing ? 0.25 * (1 - plainAtEnd(t)) : bloom(t),
          plain: isClosing ? plainAtEnd(t) : plain(t),
          update(moment, { camera, spread }) {
            const now = isClosing ? LANDED + 1 : moment;
            flock.update(now, camera.position);
            covers.update(now);
            screen.update(now);
            lights.update(now, spread, screen.glow(now));
            ground.update(now, lights.ground);
            ground.mirror(renderer, scene, camera, spread);
          },
        });
      };
    },
    open: (t, samples) => draw?.(t, samples, false),
    close: (t, samples) => draw?.(t, samples, true),
  };
}

const plainAtEnd = curve([0, 1], [0.9, 0]);

declare global {
  interface Window {
    __opening: Opening;
  }
}
window.__opening = createOpening();
