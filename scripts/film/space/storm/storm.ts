import { Scene, type Texture, type Vector2, type WebGLRenderer } from 'three';
import { curve } from '../curves';
import { buildLaptop } from '../laptop';
import type { SpaceScene } from '../types';
import type { World } from '../world';
import { LANDED } from './beats';
import { stormCamera } from './camera';
import { buildFlock } from './flock';
import { buildGround } from './ground';
import { lightUp } from './light';
import { coverRows } from './rows';
import { buildScreen } from './screen';

// The opening: the sessions fly around the laptop, become tickets, and go into its screen with the camera.
export function buildStorm(renderer: WebGLRenderer, size: Vector2, given: SpaceScene, app: Texture): World {
  const scene = new Scene();
  const screen = buildScreen(app);
  const laptop = buildLaptop(screen.material);
  const ground = buildGround(size);
  scene.add(laptop.group, ground.mesh);
  const flock = buildFlock(scene, given.tickets, given.slots, laptop);
  const covers = coverRows(scene, laptop, given.rows, flock.landings);
  const lights = lightUp(scene, renderer, laptop);
  return {
    scene,
    cameraMan: stormCamera(flock.firstPane, laptop),
    bloom: curve([0, 0.32], [LANDED - 1.6, 0.25], [LANDED - 0.5, 0]),
    plain: curve([LANDED - 0.9, 0], [LANDED - 0.1, 1]),
    prepare: (t) => flock.draw(t),
    update(t, { camera, spread }) {
      flock.update(t, camera.position);
      covers.update(t);
      screen.update(t);
      lights.update(t, spread, screen.glow(t));
      ground.update(t, lights.ground);
      ground.mirror(renderer, scene, camera, spread);
    },
  };
}
