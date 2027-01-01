import {
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  Path,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Shape,
  ShapeGeometry,
  Vector3,
  type Texture,
  type Vector2,
  type WebGLRenderer,
} from 'three';
import { randomOf } from '../curves';

// A sunny morning: the sun comes in through a window and the leaves of a tree, on the left behind the camera, and the
// sky lights all the rest. The sky is one lamp that stands somewhere else on each look at the scene: added up, they
// come from all over it, and what is close together is dark, as in a room.

const SUN_FROM = new Vector3(-8.6, 6.4, 7.2);
const SUN_WIDTH = 0.5;

export function morningLight(scene: Scene): { update(t: number, spread: Vector2, round: Vector2): void } {
  const sun = new DirectionalLight(0xffd9a3, 3.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.015;
  const sky = new DirectionalLight(0xfff1e0, 3.8);
  sky.castShadow = true;
  sky.shadow.mapSize.set(2048, 2048);
  Object.assign(sky.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sky.shadow.bias = -0.0006;
  sky.shadow.normalBias = 0.03;
  const outside = windowAndTree();
  outside.group.position.copy(SUN_FROM).multiplyScalar(0.85);
  outside.group.lookAt(0, 0.6, -1);
  scene.background = new Color(0xd8cfc0);
  scene.add(sun, sun.target, sky, sky.target, outside.group);
  return {
    update(t, spread, round) {
      sun.position.copy(SUN_FROM).multiplyScalar(1.7);
      sun.position.x += (spread.x - 0.5) * SUN_WIDTH;
      sun.position.y += (spread.y - 0.5) * SUN_WIDTH;
      // Over half a sphere, more from above, and none from behind the wall.
      const high = Math.sqrt(1 - round.x * 0.94);
      const flat = Math.sqrt(1 - high * high);
      const around = Math.PI * (round.y * 1.24 - 0.12);
      sky.position.set(-Math.cos(around) * flat, high, Math.sin(around) * flat).multiplyScalar(18);
      outside.update(t);
    },
  };
}

// They cast their shadow and are never seen.
function windowAndTree(): { group: Group; update(t: number): void } {
  const unseen = new MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: 2 });
  const group = new Group();
  const wall = new Shape();
  wall.moveTo(-16, -14).lineTo(16, -14).lineTo(16, 14).lineTo(-16, 14).closePath();
  for (let column = 0; column < 3; column++) {
    for (let row = 0; row < 3; row++) {
      const [x, y] = [-5.1 + column * 3.45, -4.3 + row * 3.1];
      const pane = new Path();
      pane
        .moveTo(x, y)
        .lineTo(x + 3.25, y)
        .lineTo(x + 3.25, y + 2.9)
        .lineTo(x, y + 2.9)
        .closePath();
      wall.holes.push(pane);
    }
  }
  const frame = new Mesh(new ShapeGeometry(wall), unseen);
  const random = randomOf(41);
  const leaves = Array.from({ length: 90 }, () => {
    const leaf = new Mesh(new CircleGeometry(0.42, 10), unseen);
    leaf.scale.set(0.55 + random() * 0.4, 1 + random() * 0.7, 1);
    const x = -6 + random() * 13;
    leaf.position.set(x, 5.4 - random() ** 1.6 * 6.4 - Math.abs(x) * 0.12, -2.2 - random() * 1.6);
    leaf.rotation.set(random(), random() * 1.2, random() * 6.28);
    return { leaf, turn: leaf.rotation.z, phase: random() * 6.28, x };
  });
  group.add(frame, ...leaves.map(({ leaf }) => leaf));
  return {
    group,
    update(t) {
      for (const { leaf, turn, phase, x } of leaves) {
        leaf.rotation.z = turn + Math.sin(t * 0.9 + phase) * 0.12;
        leaf.position.x = x + Math.sin(t * 0.55 + phase * 0.3) * 0.14;
      }
    },
  };
}

// What shines mirrors: a bright window on the left, and a light room.
export function reflections(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  room.background = new Color(0x8f857a);
  const panel = (width: number, height: number, at: Vector3, color: number, power: number) => {
    const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ color, side: 2 }));
    mesh.material.color.multiplyScalar(power);
    mesh.position.copy(at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  for (let column = 0; column < 3; column++)
    for (let row = 0; row < 3; row++) panel(3, 2.7, new Vector3(-10, 1.2 + row * 3, 2 + column * 3.3), 0xfff4e2, 9);
  panel(30, 30, new Vector3(0, 13, 0), 0xf4efe6, 1.1);
  panel(40, 16, new Vector3(0, 4, -12), 0xe9e0d2, 0.9);
  panel(40, 16, new Vector3(4, 4, 14), 0x8a7f73, 0.7);
  panel(40, 40, new Vector3(0, -3, 0), 0xb98f5f, 0.6);
  return new PMREMGenerator(renderer).fromScene(room, 0.012).texture;
}
