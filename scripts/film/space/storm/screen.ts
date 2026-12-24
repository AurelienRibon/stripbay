import { CanvasTexture, RepeatWrapping, ShaderMaterial, SRGBColorSpace, Texture } from 'three';
import { LANDED, WAVE } from './beats';
import { curve, easeInOut, easeOut, progress, randomOf } from '../curves';

// What the screen of the laptop shows: terminals, then the mark of Stripbay, then the app.

export interface Screen {
  material: ShaderMaterial;
  update(t: number): void;
  glow(t: number): number; // how much light it throws on the keys
}

const MARK_AT = WAVE - 0.12;
const APP_AT = WAVE + 1.25;
const brightness = curve(
  [0, 0.75],
  [WAVE - 0.3, 0.75],
  [WAVE + 0.05, 2],
  [WAVE + 0.6, 1.05],
  [WAVE + 1.2, 0.96],
  [LANDED - 0.6, 1],
);

// The app comes down over the mark: how far, from the foot of the screen (0) to its top.
export const appDownTo = (t: number) => 1.02 - 1.06 * easeInOut(progress(t, APP_AT, 0.7));

const VERTEX = `varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAGMENT = `uniform sampler2D storm; uniform sampler2D mark; uniform sampler2D app;
  uniform float scrolled; uniform float marked; uniform float opened; uniform float gain; varying vec2 at;
  void main() {
    vec3 color = texture2D(storm, vec2(at.x, fract(at.y * 0.5 - scrolled))).rgb;
    float out_ = length((at - 0.5) * vec2(1.78, 1.0));
    color = mix(color, texture2D(mark, at).rgb, smoothstep(marked, marked - 0.03, out_));
    color = mix(color, texture2D(app, at, -0.8).rgb, smoothstep(opened - 0.02, opened, at.y) * step(-0.5, opened));
    gl_FragColor = vec4(color * gain, 1.0);
  }`;

export function buildScreen(app: Texture): Screen {
  app.colorSpace = SRGBColorSpace;
  app.anisotropy = 16;
  const uniforms = {
    storm: { value: stormPicture() },
    mark: { value: markPicture() },
    app: { value: app },
    scrolled: { value: 0 },
    marked: { value: 0 },
    opened: { value: 2 },
    gain: { value: 1 },
  };
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms });
  return {
    material,
    glow: brightness,
    update(t) {
      uniforms.scrolled.value = (t * 0.35) % 1;
      uniforms.marked.value = 1.1 * easeOut(progress(t, MARK_AT, 0.4));
      uniforms.opened.value = appDownTo(t);
      uniforms.gain.value = brightness(t);
    },
  };
}

// Many small terminals, taller than the screen: it rolls by.
function stormPicture(): Texture {
  const random = randomOf(3);
  const { context, texture } = canvasOf(1280, 1440);
  context.fillStyle = '#04090a';
  context.fillRect(0, 0, 1280, 1440);
  const colors = ['#cfdcdb', '#6fe0a0', '#ff8d85', '#7c9195', '#ff8a5c', '#ffab3d'];
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 4; column++) {
      const [x, y] = [column * 320 + 6, row * 180 + 6];
      context.fillStyle = '#0d181b';
      context.fillRect(x, y, 308, 168);
      for (let line = 0; line < 11; line++) {
        context.fillStyle = colors[Math.floor(random() * colors.length)] ?? '#fff';
        context.fillRect(x + 12 + (line % 3) * 8, y + 12 + line * 14, 40 + random() * 220, 5);
      }
    }
  }
  texture.wrapT = RepeatWrapping;
  return texture;
}

// The icon of Stripbay (site/favicon.svg), its ground over the whole screen.
function markPicture(): Texture {
  const { context, texture } = canvasOf(1280, 720);
  context.fillStyle = '#fdd500';
  context.fillRect(0, 0, 1280, 720);
  context.fillStyle = '#141718';
  const scale = 26;
  for (const [x, y] of [
    [3.4, 4.1],
    [6.8, 8.4],
    [3.4, 12.7],
  ] as const) {
    context.beginPath();
    context.roundRect(640 + (x - 10) * scale, 360 + (y - 10) * scale, 9.8 * scale, 3.2 * scale, 1.3 * scale);
    context.fill();
  }
  return texture;
}

function canvasOf(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas to draw on');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { context, texture };
}
