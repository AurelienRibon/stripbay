import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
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

export const FILLED_FOV = 32; // as the screen of the laptop fills the picture

// From where it does, to the pixel.
export function filledFrom(laptop: Laptop): Vector3 {
  const distance = PICTURE.height / 2 / Math.tan((FILLED_FOV * Math.PI) / 360);
  return laptop.middle.clone().addScaledVector(laptop.facing, distance);
}

export function aim(camera: PerspectiveCamera, view: View): void {
  camera.position.copy(view.position);
  camera.up.set(0, 1, 0);
  camera.lookAt(view.target);
  camera.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), view.roll));
  camera.fov = view.fov;
  camera.updateMatrixWorld(true);
}
