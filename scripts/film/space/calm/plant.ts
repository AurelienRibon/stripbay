import {
  CircleGeometry,
  Color,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  QuadraticBezierCurve3,
  RingGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mix, randomOf } from '../curves';
import { cloud } from '../noise';
import { painted, paintedBy } from '../paint';

// A small pilea in a white pot: round leaves on thin stems, which hardly move.

const POT = { radius: 0.62, height: 0.98 };
const STEMS = 30;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export function buildPlant(): { group: Group; update(t: number): void } {
  const random = randomOf(77);
  const group = new Group();
  const pot = new Mesh(
    new LatheGeometry(potOutline(), 80),
    new MeshStandardMaterial({ color: 0xece6da, roughness: 0.72, side: 2 }),
  );
  const soil = new Mesh(
    new CircleGeometry(POT.radius - 0.07, 48),
    new MeshStandardMaterial({ map: earth(), roughness: 1 }),
  );
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = POT.height - 0.12;
  group.add(pot, soil);
  const shape = leafShape();
  const picture = leafPicture();
  const stemColor = new MeshStandardMaterial({ color: 0x8a9a55, roughness: 0.6 });
  const stems = Array.from({ length: STEMS }, (_, index) => {
    const outer = Math.sqrt((index + 0.5) / STEMS); // the first ones stand in the middle
    const angle = index * GOLDEN + random() * 0.3;
    const reach = 0.12 + outer * 0.98 + random() * 0.12;
    const rise = 1.5 - outer * 1.02 + random() * 0.22;
    const tip = new Vector3(Math.cos(angle) * reach, rise, Math.sin(angle) * reach);
    const bend = new Vector3(tip.x * 0.32, rise * 0.86 + 0.12, tip.z * 0.32);
    const stem = new Group();
    stem.position.y = POT.height - 0.12;
    stem.add(new Mesh(new TubeGeometry(new QuadraticBezierCurve3(new Vector3(), bend, tip), 20, 0.013, 8), stemColor));
    const leaf = new Mesh(shape, leafMaterial(picture, random()));
    leaf.position.copy(tip);
    leaf.scale.setScalar(mix(0.2, 0.37, outer) * (0.85 + random() * 0.3));
    const lean = 0.35 + outer * 0.75 + (random() - 0.5) * 0.3;
    leaf.lookAt(
      tip.clone().add(new Vector3(Math.cos(angle) * Math.sin(lean), Math.cos(lean), Math.sin(angle) * Math.sin(lean))),
    );
    stem.add(leaf);
    group.add(stem);
    return { stem, phase: random() * 6.28, soft: 0.008 + outer * 0.012 };
  });
  return {
    group,
    update(t) {
      for (const { stem, phase, soft } of stems) {
        stem.rotation.x = Math.sin(t * 0.9 + phase) * soft;
        stem.rotation.z = Math.sin(t * 0.7 + phase * 1.7) * soft;
      }
    },
  };
}

function leafMaterial(picture: ReturnType<typeof leafPicture>, luck: number): MeshPhysicalMaterial {
  const color = new Color().setHSL(0.27 + luck * 0.045, 0.32, 0.72 + luck * 0.14);
  return new MeshPhysicalMaterial({
    map: picture,
    color,
    roughness: 0.42,
    clearcoat: 0.25,
    clearcoatRoughness: 0.35,
    side: 2,
    emissive: 0x9bc24a, // the sun goes through a little
    emissiveMap: picture,
    emissiveIntensity: 0.1,
  });
}

// A round leaf, hollow in the middle, with a soft wave at its edge.
function leafShape(): BufferGeometry {
  const geometry = new RingGeometry(0.001, 1, 56, 10);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index++) {
    const [x, y] = [position.getX(index), position.getY(index)];
    const far = Math.hypot(x, y);
    const around = Math.atan2(y, x);
    position.setZ(index, far * far * -0.2 + far ** 3 * Math.sin(around * 3) * 0.05);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function leafPicture() {
  return painted(512, 512, (context) => {
    const shade = context.createRadialGradient(256, 256, 4, 256, 256, 256);
    shade.addColorStop(0, '#dbe6ad');
    shade.addColorStop(0.07, '#a9c671');
    shade.addColorStop(0.2, '#5f9a48');
    shade.addColorStop(0.85, '#3f7f3a');
    shade.addColorStop(1, '#4e8b41');
    context.fillStyle = shade;
    context.fillRect(0, 0, 512, 512);
    context.strokeStyle = '#8fb865';
    context.globalAlpha = 0.45;
    for (let vein = 0; vein < 9; vein++) {
      const angle = (vein / 9) * Math.PI * 2 + 0.2;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(256, 256);
      context.quadraticCurveTo(
        256 + Math.cos(angle + 0.16) * 130,
        256 + Math.sin(angle + 0.16) * 130,
        256 + Math.cos(angle) * 235,
        256 + Math.sin(angle) * 235,
      );
      context.stroke();
    }
  });
}

function potOutline(): Vector2[] {
  const { radius, height } = POT;
  return [
    new Vector2(0, 0.01),
    new Vector2(radius * 0.72, 0.01),
    new Vector2(radius * 0.77, 0.05),
    new Vector2(radius * 0.99, height - 0.04),
    new Vector2(radius * 0.98, height),
    new Vector2(radius * 0.91, height),
    new Vector2(radius * 0.89, height - 0.2),
  ];
}

function earth() {
  return paintedBy(256, 256, (x, y) => {
    const value = 28 + cloud(x * 30, y * 30, 3) * 46;
    return [value * 1.15, value * 0.86, value * 0.64];
  });
}
