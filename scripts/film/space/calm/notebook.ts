import { ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { slab } from '../slab';

// A closed notebook and a pencil on it: nothing to write down in a hurry.
export function buildNotebook(): Group {
  const group = new Group();
  const cover = new MeshStandardMaterial({ color: 0x0b4a53, roughness: 0.62 });
  const layers = [
    { height: 0.03, width: 1.62, depth: 2.2, at: 0.018, material: cover },
    {
      height: 0.13,
      width: 1.55,
      depth: 2.12,
      at: 0.095,
      material: new MeshStandardMaterial({ color: 0xf1eadb, roughness: 0.9 }),
    },
    { height: 0.03, width: 1.62, depth: 2.2, at: 0.175, material: cover },
  ];
  for (const { height, width, depth, at, material } of layers) {
    const layer = new Mesh(slab(width, depth, height, 0.06, 0.008), material);
    layer.rotation.x = -Math.PI / 2;
    layer.position.y = at;
    group.add(layer);
  }
  const band = new Mesh(
    slab(0.055, 2.215, 0.19, 0.01, 0.004),
    new MeshStandardMaterial({ color: 0xf3c900, roughness: 0.7 }),
  );
  band.rotation.x = -Math.PI / 2;
  band.position.set(0.58, 0.102, 0);
  return group.add(band, pencil());
}

function pencil(): Group {
  const group = new Group();
  const wood = new MeshStandardMaterial({ color: 0xe2bd8a, roughness: 0.7 });
  const parts = [
    {
      shape: new CylinderGeometry(0.036, 0.036, 1.5, 6),
      at: 0,
      material: new MeshStandardMaterial({ color: 0x23292b, roughness: 0.4 }),
    },
    { shape: new ConeGeometry(0.036, 0.15, 6), at: 0.825, material: wood },
    {
      shape: new ConeGeometry(0.013, 0.05, 6),
      at: 0.877,
      material: new MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 }),
    },
  ];
  for (const { shape, at, material } of parts) {
    const part = new Mesh(shape, material);
    part.position.y = at;
    group.add(part);
  }
  group.rotation.set(Math.PI / 2, 0, 0.5);
  group.position.set(-0.12, 0.226, 0.05);
  return group;
}
