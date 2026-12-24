import { AdditiveBlending, Mesh, MeshBasicMaterial, PlaneGeometry, type Scene } from 'three';
import { progress } from '../curves';
import { appDownTo } from './screen';
import type { Landing } from './flock';
import { PICTURE, type Laptop } from '../laptop';
import type { Slot } from '../types';

// The rows of the app stay hidden until their ticket is in, and light up as it lands. So does the row of an app in the
// sidebar, for each of its tickets.

const PAPER = 0xf9fbfa; // the ground of a page of the app
const LIT_S = 0.4;

export function coverRows(
  scene: Scene,
  laptop: Laptop,
  rows: Slot[],
  landings: Landing[],
): { update(t: number): void } {
  const covers = rows.map((row) => {
    const cover = plate(laptop, row, 0.0015, new MeshBasicMaterial({ color: PAPER, fog: false }));
    const landing = landings.find(({ slot }) => slot.x === row.x && slot.y === row.y);
    return { cover, foot: 1 - row.y - row.height, until: landing?.at ?? 0 };
  });
  const lit = landings.map(({ at, slot }) => {
    const material = new MeshBasicMaterial({
      color: 0xffc800,
      blending: AdditiveBlending,
      transparent: true,
      fog: false,
    });
    return { at, material, light: plate(laptop, slot, 0.004, material) };
  });
  scene.add(...covers.map(({ cover }) => cover), ...lit.map(({ light }) => light));
  return {
    update(t) {
      for (const { cover, foot, until } of covers) cover.visible = appDownTo(t) < foot && t < until;
      for (const { at, light, material } of lit) {
        material.opacity = t < at ? 0 : 0.7 * (1 - progress(t, at, LIT_S));
        light.visible = material.opacity > 0;
      }
    },
  };
}

function plate(laptop: Laptop, { x, y, width, height }: Slot, over: number, material: MeshBasicMaterial): Mesh {
  const mesh = new Mesh(new PlaneGeometry(width * PICTURE.width, height * PICTURE.height), material);
  mesh.position.copy(laptop.onScreen(x + width / 2, y + height / 2, over));
  mesh.lookAt(mesh.position.clone().add(laptop.facing));
  return mesh;
}
