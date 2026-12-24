import { Vector3 } from 'three';
import { curve, easeInOut, progress } from '../curves';
import type { Laptop } from '../laptop';
import { FILLED_FOV, filledFrom, type CameraMan } from '../view';

const OUT_S = 3; // to come out of the screen
const AWAY = new Vector3(1.9, 2.95, 9.4);

// Out of the screen, then hardly moving.
export function calmCamera(laptop: Laptop, middle: Vector3): CameraMan {
  const from = filledFrom(laptop);
  const fov = curve([0, FILLED_FOV], [OUT_S, 33]);
  const aperture = curve([0, 0], [1, 0.02], [OUT_S, 0.075]);
  return (t) => {
    const out = easeInOut(progress(t, 0, OUT_S));
    const drift = Math.max(0, t - 1.2) * 0.022;
    const away = AWAY.clone()
      .applyAxisAngle(new Vector3(0, 1, 0), -drift)
      .multiplyScalar(1 - drift * 0.35);
    const position = from.clone().lerp(away, out);
    const target = laptop.middle.clone().lerp(middle, out);
    return { position, target, roll: 0, fov: fov(t), aperture: aperture(t), focus: position.distanceTo(laptop.middle) };
  };
}
