import { ImageBitmapLoader, NoToneMapping, SRGBColorSpace, Texture, Vector2, WebGLRenderer } from 'three';
import { buildCalm } from './calm/calm';
import { Lens } from './lens';
import { FONTS } from './storm/faces';
import { buildStorm } from './storm/storm';
import type { SpaceScene } from './types';
import type { World } from './world';

// The two ends of the main film, in the page: scenes in three dimensions drawn over the desk, picture by picture. The
// storm ends as the screen of its laptop fills the picture, and the calm starts there.

export type WorldName = 'storm' | 'calm';

export interface Space {
  build(canvas: HTMLCanvasElement, scene: SpaceScene): Promise<void>;
  draw(world: WorldName, t: number, samples: number): void; // `t` in seconds
  showOnScreen(app: string): Promise<void>; // another picture of the app
}

function createSpace(): Space {
  const picture = new Texture<ImageBitmap>();
  picture.colorSpace = SRGBColorSpace;
  picture.anisotropy = 16;
  let lens: Lens | null = null;
  let worlds: Record<WorldName, World> | null = null;
  const showOnScreen = async (app: string) => {
    const bitmap = await new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' }).loadAsync(app);
    picture.dispose();
    picture.image = bitmap;
    picture.flipY = false;
    picture.needsUpdate = true;
  };
  return {
    showOnScreen,
    async build(canvas, scene) {
      await Promise.all(FONTS.map((font) => document.fonts.load(font)));
      await showOnScreen(scene.app);
      const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      renderer.toneMapping = NoToneMapping;
      renderer.shadowMap.enabled = true;
      renderer.setSize(canvas.width, canvas.height, false);
      const size = new Vector2(canvas.width, canvas.height);
      lens = new Lens(renderer, size);
      worlds = { storm: buildStorm(renderer, size, scene, picture), calm: buildCalm(renderer, picture) };
    },
    draw(world, t, samples) {
      if (!lens || !worlds) throw new Error('The scenes are not built yet');
      lens.expose(worlds[world], t, samples);
    },
  };
}

declare global {
  interface Window {
    __space: Space;
  }
}
window.__space = createSpace();
