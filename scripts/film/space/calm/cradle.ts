import {
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type Texture,
} from 'three';
import { slab } from '../slab';

// A Newton's cradle: a ball falls, the three in the middle stay still, and the one at the other end takes off.

const BALLS = 5;
const BALL = 0.165;
const TOP = 1.62;
const BALL_AT = 0.42;
const DEPTH = 0.98; // between the two bars the balls hang from
const SWING = 0.62; // how far the last ball goes, in radians
const PERIOD_S = 1.9;

export function buildCradle(mirrored: Texture): { group: Group; update(t: number): void } {
  const steel = new MeshStandardMaterial({
    color: 0xdfe3e6,
    metalness: 1,
    roughness: 0.05,
    envMap: mirrored,
    envMapIntensity: 1.05,
  });
  const thread = new MeshStandardMaterial({ color: 0x8c9396, roughness: 0.6 });
  const group = new Group();
  const foot = new Mesh(
    slab(2.35, 1.32, 0.13, 0.08, 0.02),
    new MeshPhysicalMaterial({ color: 0x4a2d1a, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
  );
  foot.rotation.x = -Math.PI / 2;
  foot.position.y = 0.065;
  group.add(foot, frame(steel, DEPTH / 2), frame(steel, -DEPTH / 2));
  const hung = Array.from({ length: BALLS }, (_, index) => {
    const pendulum = new Group();
    pendulum.position.set((index - (BALLS - 1) / 2) * BALL * 2.004, TOP, 0);
    const ball = new Mesh(new SphereGeometry(BALL, 64, 48), steel);
    ball.position.y = BALL_AT - TOP;
    pendulum.add(ball, ...[1, -1].map((side) => threadTo(thread, side)));
    group.add(pendulum);
    return pendulum;
  });
  return {
    group,
    update(t) {
      const phase = Math.cos((t / PERIOD_S) * Math.PI * 2);
      const [first, last] = [hung[0], hung.at(-1)];
      if (first) first.rotation.z = -Math.max(0, phase) * SWING;
      if (last) last.rotation.z = Math.max(0, -phase) * SWING;
    },
  };
}

// A tube bent into a gate.
function frame(steel: MeshStandardMaterial, z: number): Mesh {
  const [side, round] = [1.02, 0.16];
  const points = [
    new Vector3(-side, 0.1, z),
    new Vector3(-side, 0.8, z),
    new Vector3(-side, TOP - round, z),
    new Vector3(-side + round * 0.3, TOP - round * 0.3, z),
    new Vector3(-side + round, TOP, z),
    new Vector3(0, TOP, z),
    new Vector3(side - round, TOP, z),
    new Vector3(side - round * 0.3, TOP - round * 0.3, z),
    new Vector3(side, TOP - round, z),
    new Vector3(side, 0.8, z),
    new Vector3(side, 0.1, z),
  ];
  return new Mesh(new TubeGeometry(new CatmullRomCurve3(points, false, 'centripetal'), 160, 0.034, 20), steel);
}

// From the top of the ball to one of the bars.
function threadTo(material: MeshStandardMaterial, side: number): Mesh {
  const from = new Vector3(0, BALL_AT - TOP + BALL * 0.94, 0);
  const to = new Vector3(0, 0, (side * DEPTH) / 2);
  const mesh = new Mesh(new CylinderGeometry(0.006, 0.006, from.distanceTo(to), 6), material);
  mesh.position.copy(from).lerp(to, 0.5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.sub(from).normalize());
  return mesh;
}
