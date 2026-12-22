import { Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping } from 'three';
import { mix } from '../curves';
import { cloud } from '../noise';
import { paintedBy } from '../paint';
import { slab } from '../slab';

// A desk of light oak against a plain wall.

const LIGHT = [221, 187, 146] as const;
const DARK = [182, 139, 97] as const;

export function buildRoom(): Group {
  const room = new Group();
  const desk = new Mesh(new PlaneGeometry(26, 13), oak());
  desk.rotation.x = -Math.PI / 2;
  desk.position.z = 2.6;
  const wall = new Mesh(new PlaneGeometry(60, 26), plaster());
  wall.name = 'wall';
  wall.position.set(0, 12, -4.6);
  const skirt = new Mesh(slab(26, 0.5, 0.3, 0.02), desk.material);
  skirt.position.set(0, -0.25, 9);
  return room.add(desk, wall, skirt);
}

function oak(): MeshPhysicalMaterial {
  const grain = (x: number, y: number) => {
    const bent = y * 13 + cloud(x * 2.2, y * 5, 3) * 1.9;
    const rings = 0.5 + 0.5 * Math.sin(bent * 6.283 * 1.7 + cloud(x * 5, y * 30, 2) * 2.4);
    const fibers = cloud(x * 26, y * 620, 3);
    const spots = cloud(x * 3, y * 4, 3);
    return rings ** 2.2 * 0.34 + fibers * 0.36 + spots * 0.3;
  };
  const color = paintedBy(3072, 1536, (x, y) => {
    const dark = grain(x, y);
    return [mix(LIGHT[0], DARK[0], dark), mix(LIGHT[1], DARK[1], dark), mix(LIGHT[2], DARK[2], dark)];
  });
  const rough = paintedBy(
    1024,
    512,
    (x, y) => {
      const value = 118 + grain(x, y) * 70;
      return [value, value, value];
    },
    true,
  );
  return new MeshPhysicalMaterial({
    map: color,
    roughnessMap: rough,
    roughness: 1,
    clearcoat: 0.12,
    clearcoatRoughness: 0.4,
  });
}

function plaster(): MeshStandardMaterial {
  const relief = paintedBy(
    1024,
    512,
    (x, y) => {
      const value = 110 + cloud(x * 90, y * 45, 4) * 60;
      return [value, value, value];
    },
    true,
  );
  relief.wrapS = relief.wrapT = RepeatWrapping;
  relief.repeat.set(2, 2);
  return new MeshStandardMaterial({ color: 0xfbeed9, roughness: 0.95, bumpMap: relief, bumpScale: 0.6 });
}
