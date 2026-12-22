import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { BURST, DIVE, FREEZE, LANDED, POUR, STORM, WALL, WAVE } from './beats';
import { curve, easeInOut, path, progress } from './curves';
import { PICTURE, type Laptop } from './laptop';

// Where the camera is, and how its lens is set.

export interface View {
  position: Vector3;
  target: Vector3;
  roll: number;
  fov: number; // up and down, in degrees
  aperture: number; // the radius of the lens: what is out of focus blurs more
  focus: number; // how far what is sharp is
}

export type CameraMan = (t: number) => View;

const FILLED_FOV = 32; // as the screen of the laptop fills the picture

export function openingCamera(firstPane: Vector3, laptop: Laptop): CameraMan {
  const near = path([0, 0.5, -0.16, 1.02], [0.9, 0.36, -0.1, 1.22], [1.7, 0.1, -0.62, 3.9], [BURST, 1.9, -1.5, 18.6]);
  const nearTarget = path([0, 0.08, 0.03, 0], [0.9, 0.0, 0.0, 0], [1.7, -0.72, -0.48, 0], [BURST, 1.9, -2, 0]);
  // Around the laptop: once all the way round while the storm grows, and slowly as time stops.
  const angle = curve(
    [BURST - 0.6, 0],
    [STORM, 0.5],
    [5.6, 2.9],
    [FREEZE, 5.35],
    [WAVE + 0.6, 5.72],
    [WALL + 0.9, 6.283],
    [POUR, 6.33],
    [DIVE + 0.6, 6.5],
  );
  const radius = curve(
    [BURST - 0.6, 15.5],
    [STORM, 9.8],
    [5.6, 6.2],
    [FREEZE, 7.4],
    [WAVE + 0.6, 8.2],
    [WALL + 0.9, 11.2],
    [POUR, 10.6],
    [DIVE + 0.6, 6.6],
  );
  const height = curve(
    [BURST - 0.6, 4],
    [STORM, 2.6],
    [5.6, 2.3],
    [FREEZE, 1.5],
    [WAVE + 0.6, 1.9],
    [WALL + 0.9, 3.5],
    [POUR, 3.6],
    [DIVE + 0.6, 3],
  );
  const targetHeight = curve(
    [BURST - 0.6, 3.3],
    [STORM, 2.6],
    [5.6, 2.4],
    [FREEZE, 1.8],
    [WAVE + 0.6, 1.75],
    [WALL + 0.9, 2.85],
    [POUR, 2.85],
    [DIVE + 0.6, 1.5],
  );
  const roll = curve(
    [0, 0.09],
    [0.9, 0.05],
    [1.9, 0],
    [STORM, -0.03],
    [5.6, -0.14],
    [FREEZE, -0.05],
    [WALL, 0],
    [POUR, 0],
    [DIVE + 0.5, 0.05],
    [LANDED - 0.5, 0],
  );
  const fov = curve(
    [0, 38],
    [1.75, 38],
    [BURST, 34],
    [5.6, 58],
    [FREEZE, 46],
    [WALL + 0.9, 36],
    [DIVE + 0.4, 44],
    [LANDED, FILLED_FOV],
  );
  const aperture = curve(
    [0, 0.035],
    [0.9, 0.03],
    [1.75, 0.03],
    [BURST, 0.03],
    [5.6, 0.04],
    [FREEZE, 0.055],
    [WALL + 0.6, 0.03],
    [DIVE + 0.6, 0.03],
    [LANDED - 0.4, 0],
  );
  const filled = filledView(laptop);
  return (t) => {
    const leaving = easeInOut(progress(t, 2.5, 1.3));
    const position = near(t).add(firstPane);
    const target = nearTarget(t).add(firstPane);
    const around = new Vector3(Math.sin(angle(t)) * radius(t), height(t), Math.cos(angle(t)) * radius(t));
    position.lerp(around, leaving);
    target.lerp(new Vector3(0, targetHeight(t), 0), leaving);
    const diving = easeInOut(progress(t, DIVE, LANDED - DIVE));
    position.lerp(filled.position, diving);
    target.lerp(laptop.middle, easeInOut(progress(t, DIVE - 0.2, (LANDED - DIVE) * 0.7)));
    shake(position, t);
    const view = { position, target, roll: roll(t), fov: fov(t), aperture: aperture(t) };
    return { ...view, focus: focusOf(t, view.position, target, laptop) };
  };
}

// Out of the screen again, for the end of the film: `t` from 0.
export function closingCamera(laptop: Laptop, lasts: number): CameraMan {
  const filled = filledView(laptop);
  const away = new Vector3(3.1, 2.75, 6.6);
  const fov = curve([0, FILLED_FOV], [1.6, 36], [lasts, 34]);
  const aperture = curve([0, 0], [1.4, 0.03], [lasts, 0.03]);
  return (t) => {
    const out = easeInOut(progress(t, 0, 1.9));
    const drift = Math.max(0, t - 0.9) * 0.16;
    const position = filled.position
      .clone()
      .lerp(away, out)
      .applyAxisAngle(new Vector3(0, 1, 0), -drift * out);
    const target = laptop.middle.clone().lerp(new Vector3(0, 0.62, 0), out);
    const focus = position.distanceTo(laptop.middle);
    return { position, target, roll: 0, fov: fov(t), aperture: aperture(t), focus };
  };
}

// Where the screen of the laptop fills the picture to the pixel.
function filledView(laptop: Laptop): { position: Vector3 } {
  const distance = PICTURE.height / 2 / Math.tan((FILLED_FOV * Math.PI) / 360);
  return { position: laptop.middle.clone().addScaledVector(laptop.facing, distance) };
}

export function aim(camera: PerspectiveCamera, view: View): void {
  camera.position.copy(view.position);
  camera.up.set(0, 1, 0);
  camera.lookAt(view.target);
  camera.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), view.roll));
  camera.fov = view.fov;
  camera.updateMatrixWorld(true);
}

const shaking = curve([STORM, 0], [FREEZE - 0.4, 0.07], [FREEZE + 0.1, 0]);

function shake(position: Vector3, t: number): void {
  const force = shaking(t);
  position.x += Math.sin(t * 31) * Math.sin(t * 17.3) * force;
  position.y += Math.sin(t * 27 + 1) * Math.sin(t * 19.1) * force;
}

// The terminal of the start, then what the camera looks at.
function focusOf(t: number, position: Vector3, target: Vector3, laptop: Laptop): number {
  const onTarget = position.distanceTo(target);
  const onLaptop = position.distanceTo(laptop.middle);
  return onTarget + (onLaptop - onTarget) * easeInOut(progress(t, BURST, 1.2));
}
