import {
  CircleGeometry,
  Color,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { WAVE } from './beats';
import { curve } from '../curves';

// The ground: dark and polished, so that it mirrors what is over it, softer the higher it is. The light that turns the
// sessions into tickets runs over it.

export interface Ground {
  mesh: Mesh;
  // Before each look at the scene: what this camera sees in the mirror. `spread` tilts it a little.
  mirror(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, spread: Vector2): void;
  update(t: number, color: Color): void;
}

const POLISH = 0.022; // how far the mirror tilts, in radians: more is less polished
const WAVE_SPEED = 11;
const waveForce = curve([WAVE - 0.05, 0], [WAVE + 0.06, 1], [WAVE + 0.5, 0.75], [WAVE + 1.7, 0]);

const REFLECTED = `
  vec4 mirrorAt = mirrorMatrix * vec4(groundAt, 1.0);
  vec3 mirrored = min(texture2D(mirrorMap, mirrorAt.xy / mirrorAt.w).rgb, vec3(6.0));
  float grazing = pow(1.0 - clamp(dot(normalize(cameraPosition - groundAt), vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 3.0);
  float away = length(groundAt.xz);
  outgoingLight += mirrored * mix(0.1, 0.62, grazing) * smoothstep(34.0, 10.0, away);
  vec2 cell = abs(fract(groundAt.xz / 0.62) - 0.5) * 0.62;
  outgoingLight += vec3(0.5, 0.8, 0.8) * smoothstep(0.022, 0.012, length(cell - 0.31)) * 0.09 * smoothstep(15.0, 3.0, away);
  float front = (away - waveAt) / 0.5;
  float ring = exp(-front * front) + 0.3 * exp(-max(0.0, -front) * 0.35) * step(front, 0.0);
  outgoingLight += vec3(1.0, 0.68, 0.0) * ring * waveForce * 2.4;
`;

export function buildGround(size: Vector2): Ground {
  const reflector = new Reflector(new PlaneGeometry(1, 1), {
    textureWidth: size.x / 2,
    textureHeight: size.y / 2,
    clipBias: 0.001,
    multisample: 0,
  });
  const uniforms = {
    mirrorMap: { value: reflectionOf(reflector) },
    mirrorMatrix: { value: new Matrix4() },
    waveAt: { value: 0 },
    waveForce: { value: 0 },
  };
  const material = new MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, envMapIntensity: 0.25 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 groundAt;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ngroundAt = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 groundAt; uniform sampler2D mirrorMap; uniform mat4 mirrorMatrix; uniform float waveAt; uniform float waveForce;',
      )
      .replace('#include <opaque_fragment>', `${REFLECTED}\n#include <opaque_fragment>`);
  };
  const mesh = new Mesh(new CircleGeometry(70, 96), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return {
    mesh,
    mirror(renderer, scene, camera, spread) {
      reflector.rotation.set(-Math.PI / 2 + (spread.x - 0.5) * POLISH, (spread.y - 0.5) * POLISH, 0);
      reflector.updateMatrixWorld(true);
      mesh.visible = false;
      reflector.onBeforeRender(
        renderer,
        scene,
        camera,
        reflector.geometry,
        reflector.material as ShaderMaterial,
        null as never,
      );
      mesh.visible = true;
      const ofReflector = (reflector.material as ShaderMaterial).uniforms['textureMatrix']?.value as Matrix4;
      uniforms.mirrorMatrix.value.copy(ofReflector).multiply(reflector.matrixWorld.clone().invert());
    },
    update(t, color) {
      material.color.copy(color);
      uniforms.waveAt.value = Math.max(0, t - WAVE) * WAVE_SPEED;
      uniforms.waveForce.value = waveForce(t);
    },
  };
}

function reflectionOf(reflector: Reflector) {
  const target: WebGLRenderTarget = reflector.getRenderTarget();
  return target.texture;
}
