import {
  AdditiveBlending,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { aim, type CameraMan } from './camera';

// Takes one picture as a film camera does: the scene is drawn many times while the shutter is open, each time a little
// later and from another point of the lens, and all are added up. What moves or is out of focus blurs, and no edge has
// steps.

export interface Exposure {
  t: number; // the time of the picture, in seconds
  samples: number;
  cameraMan: CameraMan;
  update(t: number, sample: LensSample): void; // puts the scene at that time
  bloom: number;
  plain: number; // 1: the colors as they are, with no look of film: the picture is the one of the app
}

export interface LensSample {
  camera: PerspectiveCamera;
  // Two numbers from 0 to 1, others on each sample: to spread the lights and the reflections.
  spread: Vector2;
}

const SHUTTER_S = 0.6 / 60; // how long it stays open
const NEAR = 0.05;
const FAR = 120;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const FULL = `varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const ADD = `uniform sampler2D picture; uniform float share; varying vec2 at;
  void main() { gl_FragColor = vec4(min(texture2D(picture, at).rgb, vec3(5.0)) * share, share); }`;
const PRINT = `uniform sampler2D picture; uniform float plain; uniform float t; varying vec2 at;
  // As they are up to 0.75, then the light flattens out.
  vec3 shoulder(vec3 c) { return mix(c, 0.75 + 0.27 * (1.0 - exp(-(c - 0.75) / 0.27)), step(0.75, c)); }
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + t * 37.0) * 43758.5453) - 0.5; }
  void main() {
    vec3 color = texture2D(picture, at).rgb;
    vec2 off = at - 0.5;
    vec3 film = shoulder(color) * mix(1.0, smoothstep(1.05, 0.25, length(off)), 0.55);
    color = mix(film, min(color, 1.0), plain);
    color = mix(color * 12.92, 1.055 * pow(max(color, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, color));
    color += grain(gl_FragCoord.xy) * mix(0.014, 0.0, plain);
    gl_FragColor = vec4(color, 1.0);
  }`;

export class Lens {
  readonly camera = new PerspectiveCamera(35, 16 / 9, NEAR, FAR);
  private readonly sample: WebGLRenderTarget;
  private readonly sum: WebGLRenderTarget;
  private readonly bloom: UnrealBloomPass;
  private readonly add: ShaderMaterial;
  private readonly print: ShaderMaterial;
  private readonly sheet = new Mesh(new PlaneGeometry(2, 2));
  private readonly sheetScene = new Scene();
  private readonly sheetCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly size: Vector2,
  ) {
    const { x, y } = size;
    this.sample = new WebGLRenderTarget(x, y, { type: HalfFloatType, magFilter: LinearFilter });
    this.sum = new WebGLRenderTarget(x, y, { type: FloatType, depthBuffer: false });
    this.bloom = new UnrealBloomPass(new Vector2(x / 2, y / 2), 0.5, 0.65, 1.02);
    this.add = new ShaderMaterial({
      vertexShader: FULL,
      fragmentShader: ADD,
      uniforms: { picture: { value: this.sample.texture }, share: { value: 1 } },
      blending: AdditiveBlending,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
    this.print = new ShaderMaterial({
      vertexShader: FULL,
      fragmentShader: PRINT,
      uniforms: { picture: { value: this.sum.texture }, plain: { value: 0 }, t: { value: 0 } },
      blending: NoBlending,
      depthTest: false,
    });
    this.sheet.frustumCulled = false;
    this.sheetScene.add(this.sheet);
  }

  expose(scene: Scene, exposure: Exposure): void {
    const { renderer, sum, sample, add, print } = this;
    const { t, samples, cameraMan, update, bloom, plain } = exposure;
    renderer.autoClear = false;
    renderer.setRenderTarget(sum);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    setUniform(add, 'share', 1 / samples);
    for (let index = 0; index < samples; index++) {
      const at = t + ((index + 0.5) / samples - 0.5) * SHUTTER_S;
      const view = cameraMan(at);
      aim(this.camera, view);
      this.throughPoint(index, samples, view.aperture, view.focus);
      update(at, { camera: this.camera, spread: spreadOf(index) });
      renderer.setRenderTarget(sample);
      renderer.clear();
      renderer.render(scene, this.camera);
      this.draw(add, sum);
    }
    if (bloom > 0) {
      this.bloom.strength = bloom;
      this.bloom.render(renderer, sample, sum, 0, false);
    }
    setUniform(print, 'plain', plain);
    setUniform(print, 't', t % 10);
    this.draw(print, null);
  }

  // Looks from another point of the lens, turned so that what is in focus stays where it is, and shifted by a part of
  // a pixel.
  private throughPoint(index: number, samples: number, aperture: number, focus: number): void {
    const { camera, size } = this;
    const order = (index * 7) % samples; // the points of the lens do not follow the time
    const radius = aperture * Math.sqrt((order + 0.5) / samples);
    const x = radius * Math.cos(order * GOLDEN);
    const y = radius * Math.sin(order * GOLDEN);
    camera.translateX(x);
    camera.translateY(y);
    camera.updateMatrixWorld(true);
    const top = NEAR * Math.tan((camera.fov * Math.PI) / 360);
    const right = top * (size.x / size.y);
    const spread = spreadOf(index + 3);
    const shiftX = (-x * NEAR) / focus + ((spread.x - 0.5) * 2 * right) / size.x;
    const shiftY = (-y * NEAR) / focus + ((spread.y - 0.5) * 2 * top) / size.y;
    camera.projectionMatrix.makePerspective(-right + shiftX, right + shiftX, top + shiftY, -top + shiftY, NEAR, FAR);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.sheet.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.sheetScene, this.sheetCamera);
  }
}

function setUniform(material: ShaderMaterial, name: string, value: number): void {
  const uniform = material.uniforms[name];
  if (uniform) uniform.value = value;
}

// Points that fill a square evenly, however many are taken.
function spreadOf(index: number): Vector2 {
  return new Vector2((0.5 + index * 0.7548776662) % 1, (0.5 + index * 0.569840291) % 1);
}
