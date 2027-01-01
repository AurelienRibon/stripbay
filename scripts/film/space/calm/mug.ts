import {
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  PlaneGeometry,
  ShaderMaterial,
  TubeGeometry,
  Vector2,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import { painted } from '../paint';

// A cup of coffee in the yellow of Stripbay, with its mark, which steams.

export interface Mug {
  group: Group;
  update(t: number, camera: PerspectiveCamera): void;
}

const RADIUS = 0.43;
const HEIGHT = 0.92;
const WALL = 0.045;
const COFFEE_AT = HEIGHT * 0.84;

export function buildMug(): Mug {
  const group = new Group();
  const glaze = new MeshPhysicalMaterial({
    color: 0xf7cd05,
    roughness: 0.32,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const inside = new MeshPhysicalMaterial({
    color: 0xf4eee2,
    roughness: 0.3,
    clearcoat: 0.8,
    clearcoatRoughness: 0.15,
    side: 2,
  });
  const outer = new Mesh(new LatheGeometry(outline(), 96), glaze);
  const lining = new Mesh(new LatheGeometry(hollow(), 96), inside);
  const handle = new Mesh(
    new TubeGeometry(
      new CatmullRomCurve3([
        new Vector3(RADIUS - 0.03, 0.7, 0),
        new Vector3(RADIUS + 0.2, 0.72, 0),
        new Vector3(RADIUS + 0.29, 0.5, 0),
        new Vector3(RADIUS + 0.17, 0.27, 0),
        new Vector3(RADIUS - 0.04, 0.22, 0),
      ]),
      48,
      0.055,
      16,
    ),
    glaze,
  );
  const coffee = new Mesh(
    new CircleGeometry(RADIUS - WALL - 0.004, 64),
    new MeshPhysicalMaterial({ map: crema(), roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.08 }),
  );
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = COFFEE_AT;
  const steam = buildSteam();
  group.add(outer, lining, handle, coffee, markOnTheSide(), steam.mesh);
  return {
    group,
    update(t, camera) {
      const from = group.worldToLocal(camera.position.clone());
      steam.mesh.rotation.y = Math.atan2(from.x, from.z);
      steam.at(t);
    },
  };
}

// From the foot to the lip.
function outline(): Vector2[] {
  const points = [new Vector2(0, 0.012), new Vector2(RADIUS - 0.09, 0.012), new Vector2(RADIUS - 0.045, 0.02)];
  for (let step = 0; step <= 6; step++) {
    const turn = (step / 6) * (Math.PI / 2);
    points.push(new Vector2(RADIUS - 0.06 + Math.sin(turn) * 0.06, 0.08 - Math.cos(turn) * 0.06));
  }
  points.push(new Vector2(RADIUS, 0.5), new Vector2(RADIUS, HEIGHT - 0.03));
  points.push(new Vector2(RADIUS - 0.008, HEIGHT - 0.008), new Vector2(RADIUS - WALL / 2, HEIGHT));
  return points;
}

function hollow(): Vector2[] {
  const inner = RADIUS - WALL;
  return [
    new Vector2(RADIUS - WALL / 2, HEIGHT),
    new Vector2(inner, HEIGHT - 0.02),
    new Vector2(inner, 0.12),
    new Vector2(0, 0.08),
  ];
}

// The icon of Stripbay (site/favicon.svg), bent around the cup on the side of the camera.
function markOnTheSide(): Mesh {
  const size = 0.52;
  const picture = painted(512, 512, (context) => {
    context.fillStyle = '#1b2122';
    for (const [x, y] of [
      [3.4, 4.1],
      [6.8, 8.4],
      [3.4, 12.7],
    ] as const) {
      context.beginPath();
      context.roundRect(x * 25.6, y * 25.6, 9.8 * 25.6, 3.2 * 25.6, 1.3 * 25.6);
      context.fill();
    }
  });
  const turn = size / RADIUS;
  const decal = new Mesh(
    new CylinderGeometry(RADIUS + 0.0015, RADIUS + 0.0015, size, 40, 1, true, -turn / 2, turn),
    new MeshPhysicalMaterial({
      map: picture,
      transparent: true,
      roughness: 0.32,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
  );
  decal.position.y = HEIGHT * 0.5;
  decal.userData['bare'] = true;
  return decal;
}

// Darker in the middle, a thin golden ring at the edge.
function crema() {
  return painted(512, 512, (context) => {
    const shade = context.createRadialGradient(256, 256, 60, 256, 256, 256);
    shade.addColorStop(0, '#2b1409');
    shade.addColorStop(0.72, '#3a1c0c');
    shade.addColorStop(0.9, '#7a4a22');
    shade.addColorStop(0.97, '#a87238');
    shade.addColorStop(1, '#6d421f');
    context.fillStyle = shade;
    context.fillRect(0, 0, 512, 512);
  });
}

const STEAM_VERTEX = `varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const STEAM_FRAGMENT = `uniform float t; varying vec2 at;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float cloud(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 9.2) * 0.15; }
  void main() {
    vec2 p = vec2((at.x - 0.5) * 2.0, at.y);
    float rise = p.y * 2.6 - t * 0.42;
    p.x += (cloud(vec2(p.y * 1.7 - t * 0.2, 4.0)) - 0.5) * 1.5 * p.y;
    vec2 q = vec2(p.x * 1.9, rise) + 0.9 * vec2(cloud(vec2(p.x * 1.6, rise)), cloud(vec2(p.x * 1.6 + 5.2, rise + 1.3)));
    float strand = pow(1.0 - abs(cloud(q) * 2.0 - 1.0), 5.0);
    float width = mix(0.3, 0.75, p.y);
    float inside = smoothstep(width, width * 0.15, abs(p.x));
    float fade = smoothstep(0.0, 0.1, p.y) * pow(1.0 - p.y, 1.5);
    gl_FragColor = vec4(vec3(1.0, 0.97, 0.92), min(1.0, strand * inside * fade * 1.5));
  }`;

function buildSteam(): { mesh: Mesh; at(t: number): void } {
  const uniforms = { t: { value: 0 } };
  const material = new ShaderMaterial({
    vertexShader: STEAM_VERTEX,
    fragmentShader: STEAM_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: 2,
  });
  const mesh = new Mesh(new PlaneGeometry(1.2, 2.4), material);
  mesh.position.y = COFFEE_AT + 1.19;
  mesh.userData['bare'] = true; // casts no shadow
  return { mesh, at: (t) => void (uniforms.t.value = t + 7) };
}
