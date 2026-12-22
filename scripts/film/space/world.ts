import type { Scene } from 'three';
import type { Curve } from './curves';
import type { LensSample } from './lens';
import type { CameraMan } from './view';

// A scene in three dimensions of the film, and how it is shot. Its time starts at 0.
export interface World {
  scene: Scene;
  cameraMan: CameraMan;
  bloom: Curve;
  plain: Curve; // 1: the colors as they are, as the picture is the one of the app
  prepare?(t: number): void; // once for each picture
  update(t: number, sample: LensSample): void; // for each look at the scene
}
