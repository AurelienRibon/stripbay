import { Mesh, MeshBasicMaterial, Scene, Vector3, type Texture, type WebGLRenderer } from 'three';
import { curve } from '../curves';
import { buildLaptop } from '../laptop';
import type { World } from '../world';
import { calmCamera } from './camera';
import { buildCradle } from './cradle';
import { buildMug } from './mug';
import { buildNotebook } from './notebook';
import { buildPlant } from './plant';
import { buildRoom } from './room';
import { morningLight, reflections } from './light';

// The end of the film: the camera comes out of the screen, on a desk in the morning sun. A cup of coffee steams, the
// balls of a cradle knock one after the other, and the leaves of a plant hardly move.
export function buildCalm(renderer: WebGLRenderer, app: Texture): World {
  const scene = new Scene();
  const mirrored = reflections(renderer);
  scene.environment = mirrored;
  scene.environmentIntensity = 0.42;
  const laptop = buildLaptop(new MeshBasicMaterial({ map: app }));
  laptop.screenLight.intensity = 0.5;
  const cradle = buildCradle(mirrored);
  cradle.group.position.set(3.4, 0, -0.95);
  cradle.group.rotation.y = -0.42;
  const mug = buildMug();
  mug.group.position.set(-2.45, 0, 1.7);
  mug.group.rotation.y = 0.2;
  const plant = buildPlant();
  plant.group.position.set(-3.35, 0, -1.15);
  const notebook = buildNotebook();
  notebook.position.set(3, 0, 1.75);
  notebook.rotation.y = -0.3;
  const light = morningLight(scene);
  scene.add(buildRoom(), laptop.group, cradle.group, mug.group, plant.group, notebook);
  scene.traverse((part) => {
    if (!(part instanceof Mesh) || part.name === 'picture' || part.userData['bare']) return;
    part.castShadow = part.name !== 'wall';
    part.receiveShadow = true;
  });
  return {
    scene,
    cameraMan: calmCamera(laptop, new Vector3(0.12, 0.92, 0)),
    bloom: curve([0, 0], [1.2, 0.14]),
    plain: curve([0, 1], [1, 0]),
    update(t, { camera, spread, round }) {
      cradle.update(t);
      mug.update(t, camera);
      plant.update(t);
      light.update(t, spread, round);
    },
  };
}
