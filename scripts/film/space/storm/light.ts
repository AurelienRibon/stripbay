import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  FogExp2,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  SpotLight,
  Vector2,
  type WebGLRenderer,
} from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { WALL, WAVE } from './beats';
import { curve, randomOf } from '../curves';
import type { Laptop } from '../laptop';

// The light of the scene: cold and low in the storm, then the colors of Stripbay once the tickets are there.

export interface Lights {
  update(t: number, spread: Vector2, screenGlow: number): void;
  ground: Color; // the color of the ground at that time
}

const NIGHT = new Color('#010b0e');
const DAY = new Color('#033c44');
const NIGHT_GROUND = new Color('#04161a');
const DAY_GROUND = new Color('#05444d');
const SOFT = 1.5; // how wide the lamp is: soft shadows

const day = curve([WAVE, 0], [WAVE + 0.5, 0.7], [WALL + 0.8, 1]);
const flash = curve([WAVE - 0.15, 0], [WAVE + 0.05, 1], [WAVE + 0.4, 0.35], [WAVE + 0.9, 0]);

export function lightUp(scene: Scene, renderer: WebGLRenderer, laptop: Laptop): Lights {
  RectAreaLightUniformsLib.init();
  scene.environment = studio(renderer);
  const background = new Color();
  scene.background = background;
  const fog = new FogExp2(0x000000, 0.03);
  scene.fog = fog;
  const lamp = new SpotLight(0xffffff, 0, 60, 0.75, 0.6, 1.6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.camera.near = 2;
  lamp.shadow.camera.far = 40;
  lamp.shadow.bias = -0.0006;
  lamp.shadow.normalBias = 0.02;
  const rim = new DirectionalLight(0x7fdcff, 1);
  rim.position.set(5, 6, -9);
  const burst = new PointLight(0xffc400, 0, 40, 1.4);
  burst.position.copy(laptop.middle).addScaledVector(laptop.facing, 0.9);
  const dust = floatingDust();
  scene.add(lamp, lamp.target, rim, burst, dust);
  const ground = new Color();
  return {
    ground,
    update(t, spread, screenGlow) {
      const bright = day(t);
      background.lerpColors(NIGHT, DAY, bright);
      fog.color.copy(background);
      fog.density = 0.042 - 0.022 * bright;
      ground.lerpColors(NIGHT_GROUND, DAY_GROUND, bright);
      lamp.position.set(-6 + (spread.x - 0.5) * SOFT, 13, 8 + (spread.y - 0.5) * SOFT);
      lamp.intensity = 70 + 75 * bright;
      rim.intensity = 0.8 - 0.2 * bright;
      burst.intensity = 120 * flash(t);
      laptop.screenLight.intensity = 2.2 * screenGlow;
      scene.environmentIntensity = 0.3 + 0.25 * bright;
      dust.rotation.y = t * 0.05;
    },
  };
}

// Lamps around a dark room, which the metal mirrors.
function studio(renderer: WebGLRenderer) {
  const room = new Scene();
  room.background = new Color(0x06090a);
  const lamp = (width: number, height: number, at: [number, number, number], power: number, color = 0xffffff) => {
    const panel = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ color, side: 2 }));
    panel.material.color.multiplyScalar(power);
    panel.position.set(...at);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  };
  lamp(10, 4, [0, 9, 1], 7);
  lamp(3, 9, [-10, 3, 3], 5, 0xcdf3ff);
  lamp(3, 9, [10, 4, -2], 4, 0xfff1c4);
  lamp(14, 1.2, [0, 2.5, -11], 6);
  const generator = new PMREMGenerator(renderer);
  return generator.fromScene(room, 0.03).texture;
}

function floatingDust(): Points {
  const random = randomOf(23);
  const count = 900;
  const at = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    at[index * 3] = (random() - 0.5) * 26;
    at[index * 3 + 1] = random() * 10;
    at[index * 3 + 2] = (random() - 0.5) * 26;
  }
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(at, 3));
  const material = new PointsMaterial({
    color: 0xbfeff0,
    size: 0.028,
    transparent: true,
    opacity: 0.5,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  return new Points(geometry, material);
}
