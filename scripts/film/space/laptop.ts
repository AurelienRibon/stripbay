import {
  CanvasTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RectAreaLight,
  SRGBColorSpace,
  Texture,
  Vector3,
  type Material,
} from 'three';
import { face, slab } from './slab';

// A laptop of no brand, open, its front toward +z, standing on the ground at the origin. One unit is 10 cm.

export const PICTURE = { width: 3.2, height: 1.8 }; // of the screen: the shape of the film
const BASE = { width: 3.44, depth: 2.36, height: 0.13 };
const LID = { width: 3.44, height: 2.12, depth: 0.06 };
const OPEN = 0.24; // how far the screen leans back, in radians
const HINGE = new Vector3(0, BASE.height + 0.01, -BASE.depth / 2 + 0.05);
const PICTURE_RISE = LID.height / 2 + 0.05; // from the hinge to the middle of the picture, along the lid
const KEY = 0.182;
const KEY_GAP = 0.034;
const KEY_ROWS = ['`1234567890-=⌫', '⇥qwertyuiop[]\\', "⇪asdfghjkl;'⏎", '⇧zxcvbnm,./⇧', '⌃⌥⌘ ⌘⌥◂▸'];
const WIDE: Record<string, number> = { '⌫': 1.5, '⇥': 1.5, '⇪': 1.8, '⏎': 1.92, '⇧': 2.36, ' ': 5.6, '⌘': 1.25 };

export interface Laptop {
  group: Group;
  screenLight: RectAreaLight;
  // The middle of the picture, and the way it faces.
  middle: Vector3;
  facing: Vector3;
  // A point of the picture in the world, from its left (0) to its right (1) and from its top to its foot.
  onScreen(x: number, y: number, over?: number): Vector3;
}

export function buildLaptop(screen: Material): Laptop {
  const group = new Group();
  const metal = new MeshPhysicalMaterial({ color: 0x9aa3a6, metalness: 0.95, roughness: 0.36, envMapIntensity: 1 });
  const base = new Mesh(slab(BASE.width, BASE.depth, BASE.height, 0.17, 0.02), metal);
  base.rotation.x = -Math.PI / 2;
  base.position.y = BASE.height / 2 + 0.012;
  group.add(base, trackpad(), ...keyboard());

  const lid = new Group();
  lid.position.copy(HINGE);
  lid.rotation.x = -OPEN;
  const shell = new Mesh(slab(LID.width, LID.height, LID.depth, 0.15, 0.018), metal);
  shell.position.set(0, LID.height / 2, -LID.depth / 2);
  const glass = new Mesh(
    face(LID.width - 0.03, LID.height - 0.03, 0.135),
    new MeshPhysicalMaterial({
      color: 0x050708,
      roughness: 0.12,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  );
  glass.position.set(0, LID.height / 2, 0.002);
  const picture = new Mesh(face(PICTURE.width, PICTURE.height, 0.001), screen);
  picture.position.set(0, PICTURE_RISE, 0.005);
  picture.name = 'picture';
  const screenLight = new RectAreaLight(0xffffff, 2, PICTURE.width, PICTURE.height);
  screenLight.position.set(0, PICTURE_RISE, 0.02);
  screenLight.rotation.y = Math.PI; // a light of this kind shines toward its -z
  lid.add(shell, glass, picture, screenLight);
  group.add(lid);
  group.traverse((part) => {
    if (!(part instanceof Mesh) || part.name === 'picture') return;
    part.castShadow = true;
    part.receiveShadow = true;
  });
  group.updateMatrixWorld(true);

  const onScreen = (x: number, y: number, over = 0) =>
    lid.localToWorld(new Vector3((x - 0.5) * PICTURE.width, PICTURE_RISE + (0.5 - y) * PICTURE.height, 0.005 + over));
  const middle = onScreen(0.5, 0.5);
  return { group, screenLight, middle, facing: onScreen(0.5, 0.5, 1).sub(middle), onScreen };
}

function trackpad(): Mesh {
  const pad = new Mesh(
    face(1.24, 0.76, 0.06),
    new MeshPhysicalMaterial({ color: 0x868f92, metalness: 0.75, roughness: 0.3 }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, BASE.height + 0.0135, 0.72);
  return pad;
}

// The keys, on a dark ground let into the base, and what is written on them.
function keyboard(): Mesh[] {
  const keys = KEY_ROWS.flatMap((row, line) => rowOfKeys(row, line));
  const widths = [...new Set(keys.map((key) => key.width))];
  const top = BASE.height + 0.012;
  const well = new Mesh(face(3.06, 1.16, 0.05), new MeshStandardMaterial({ color: 0x0a0d0e, roughness: 0.8 }));
  well.rotation.x = -Math.PI / 2;
  well.position.set(0, top + 0.001, -0.36);
  const plastic = new MeshStandardMaterial({ color: 0x15191b, roughness: 0.52, metalness: 0.05 });
  const caps = widths.map((width) => {
    const same = keys.filter((key) => key.width === width);
    const caps = new InstancedMesh(slab(width, KEY, 0.03, 0.028, 0.006), plastic, same.length);
    const flat = new Matrix4().makeRotationX(-Math.PI / 2);
    same.forEach((key, index) => caps.setMatrixAt(index, flat.clone().setPosition(key.x, top + 0.016, key.z)));
    return caps;
  });
  const legends = new Mesh(
    face(3.06, 1.16, 0.05),
    new MeshBasicMaterial({ map: drawLegends(keys), transparent: true, opacity: 0.75, depthWrite: false }),
  );
  legends.rotation.x = -Math.PI / 2;
  legends.position.set(0, top + 0.0325, -0.36);
  return [well, ...caps, legends];
}

interface Key {
  label: string;
  x: number;
  z: number;
  width: number;
}

function rowOfKeys(row: string, line: number): Key[] {
  const widths = [...row].map((label) => (WIDE[label] ?? 1) * KEY);
  const total = widths.reduce((sum, width) => sum + width + KEY_GAP, -KEY_GAP);
  const stretch = (2.98 - KEY_GAP * (widths.length - 1)) / (total - KEY_GAP * (widths.length - 1));
  let x = -1.49;
  return [...row].map((label, index) => {
    const width = Math.round((widths[index] ?? KEY) * stretch * 1000) / 1000;
    const key = { label, width, x: x + width / 2, z: -0.36 - 0.44 + line * (KEY + KEY_GAP + 0.004) };
    x += width + KEY_GAP;
    return key;
  });
}

function drawLegends(keys: Key[]): Texture {
  const scale = 640;
  const canvas = new OffscreenCanvas(3.06 * scale, 1.16 * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas for the keys');
  context.fillStyle = '#dfe8e8';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `500 ${0.062 * scale}px "Schibsted Grotesk Variable", system-ui`;
  for (const { label, x, z } of keys)
    context.fillText(label.toUpperCase(), (x + 1.53) * scale, (z + 0.36 + 0.58) * scale);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}
