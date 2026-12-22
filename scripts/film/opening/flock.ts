import {
  CubicBezierCurve3,
  Euler,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from 'three';
import { BURST, FREEZE, POUR, STORM, WALL, WAVE } from './beats';
import { clamp01, curve, easeIn, easeInOut, easeOutBack, mix, progress, randomOf, travelled } from './curves';
import { drawTerminal, drawTicket, terminalPicture, ticketPicture, type Picture } from './faces';
import { PICTURE, type Laptop } from './laptop';
import type { OpeningTicket, Slot } from './types';
import { sessionOf, type Session } from './sessions';
import { face, slab } from './slab';

// The sessions, which are terminals first and tickets in the end. Each has four places: a quarter of a window, a turn
// around the laptop, a spot on the wall of tickets, and its row in the app.

const TERMINAL = { width: 1.5, height: 1.025, depth: 0.05 };
const TICKET = { width: 1.9, height: 0.64, depth: 0.045 };
const PANES = 4; // in a window
const PANE_GAP = 0.035;
const BAR = 0.17; // of a window, over its panes
const WALL_COLUMNS = 8;
const WAVE_SPEED = 9; // in units a second
const FLIP_S = 0.75;
const POUR_EVERY = 0.027;
const POUR_S = 0.85;
const DRAWN_EVERY = 1 / 20; // how often a terminal is drawn again, in seconds
const FIRST = 21; // the session the film starts on
const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);

interface Pose {
  position: Vector3;
  turn: Quaternion;
}

interface Orbit {
  angle: number;
  radius: number;
  height: number;
  pace: number;
  lean: Quaternion;
  bob: number;
}

interface Member {
  session: Session;
  terminal: Group;
  card: Group;
  screen: Picture;
  edge: MeshStandardMaterial;
  drawnAt: number;
  inWindow: Pose;
  onWall: Pose;
  orbit: Orbit;
  burstAt: number;
  wallAt: number;
  pourAt: number;
  slot: Slot;
  fall: CubicBezierCurve3; // from the wall to its row
}

export interface Landing {
  at: number;
  slot: Slot;
}

export interface Flock {
  update(t: number, camera: Vector3): void; // where all are at that time, out of the way of the camera
  draw(t: number): void; // what their terminals print at that time
  landings: Landing[];
  firstPane: Vector3;
}

// How fast they turn, in radians a second.
const swirled = travelled(
  curve([BURST, 0], [STORM + 0.2, 0.7], [FREEZE - 0.5, 1.7], [FREEZE + 0.15, 0.05], [WALL + 1, 0.03]),
  13,
);

// None comes closer to the camera than this: near enough to rush past it in the storm, farther once time stops.
const clearance = curve(
  [BURST, 0],
  [STORM, 1.5],
  [FREEZE - 0.6, 1.7],
  [FREEZE + 0.1, 3.4],
  [WALL + 0.5, 3],
  [WALL + 1.2, 0],
);
// None stands that close to the line from the camera to the laptop, once time stops.
const sightRoom = curve([FREEZE - 0.9, 0], [FREEZE, 2.1], [WALL + 0.3, 2.1], [WALL + 1, 0]);

export function buildFlock(scene: Scene, tickets: OpeningTicket[], slots: Slot[], laptop: Laptop): Flock {
  const windows = windowPoses(Math.ceil(tickets.length / PANES));
  const bars = windows.map((pose) => windowBar(pose));
  scene.add(...bars);
  const build = memberBuilder(windows, tickets.length, laptop);
  const members = tickets.map((ticket, index) => build(ticket, slots[index], index));
  for (const { terminal, card } of members) scene.add(terminal, card);
  const lidTurn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), laptop.facing);
  return {
    firstPane: members[FIRST]?.inWindow.position ?? new Vector3(),
    landings: members.map(({ pourAt, slot }) => ({ at: pourAt + POUR_S, slot })),
    update(t, camera) {
      for (const member of members) place(member, laptop, lidTurn, t, camera);
      for (const bar of bars) {
        const gone = easeInOut(progress(t, BURST - 0.1, 0.45));
        bar.visible = gone < 1;
        bar.scale.set(1 - gone, 1 - gone, 1);
      }
    },
    draw(t) {
      const slowed = t < FREEZE ? t : FREEZE + (t - FREEZE) * 0.05;
      for (const member of members) {
        if (!member.terminal.visible || t - member.drawnAt < DRAWN_EVERY) continue;
        member.drawnAt = t;
        drawTerminal(member.screen, member.session, slowed);
      }
    },
  };
}

function memberBuilder(windows: Pose[], count: number, laptop: Laptop) {
  const random = randomOf(5);
  const shapes = {
    terminal: slab(TERMINAL.width, TERMINAL.height, TERMINAL.depth, 0.05),
    screen: face(TERMINAL.width - 0.02, TERMINAL.height - 0.02, 0.042),
    ticket: slab(TICKET.width, TICKET.height, TICKET.depth, 0.06),
    face: face(TICKET.width - 0.006, TICKET.height - 0.006, 0.057),
  };
  const cardBody = new MeshStandardMaterial({ color: 0xe8eeee, roughness: 0.5 });
  return (ticket: OpeningTicket, slot: Slot | undefined, index: number): Member => {
    const window = windows[Math.floor(index / PANES)];
    if (!window || !slot) throw new Error(`${ticket.id} has no place`);
    const screen = terminalPicture();
    const edge = new MeshStandardMaterial({ color: 0x223338, roughness: 0.35, metalness: 0.6, emissive: 0xff8a1f });
    const card = ticketPicture();
    drawTicket(card, ticket);
    const onWall = wallPose(index, count);
    const ring = (index * 0.618034) % 1;
    return {
      session: sessionOf(ticket, index),
      terminal: twoSided(shapes.terminal, edge, shapes.screen, glowing(screen, 1.7), TERMINAL.depth),
      card: twoSided(shapes.ticket, cardBody, shapes.face, paper(card), TICKET.depth),
      screen,
      edge,
      drawnAt: -Infinity,
      inWindow: paneOf(window, index % PANES),
      onWall,
      orbit: {
        angle: (index / count) * Math.PI * 2 * 5 + random() * 0.4,
        radius: 2.9 + ring * 4.6,
        height: 1 + ((index * 0.37) % 1) * 5.2,
        pace: 1.25 - ring * 0.5,
        lean: new Quaternion().setFromEuler(
          new Euler((random() - 0.5) * 0.7, (random() - 0.5) * 0.9, (random() - 0.5) * 0.5),
        ),
        bob: random() * Math.PI * 2,
      },
      burstAt: BURST + random() * 0.4,
      wallAt: WALL + (index % WALL_COLUMNS) * 0.05 + Math.floor(index / WALL_COLUMNS) * 0.045,
      pourAt: POUR + index * POUR_EVERY,
      slot,
      fall: fallOf(onWall.position, slot, laptop),
    };
  };
}

function place(member: Member, laptop: Laptop, lidTurn: Quaternion, t: number, camera: Vector3): void {
  const { terminal, card, edge, session, orbit, slot } = member;
  const pose = poseAt(member, lidTurn, t);
  pose.position.add(awayFrom(camera, pose.position, t)).add(asideOf(camera, laptop.middle, pose.position, t));
  const flippedAt = WAVE + orbitPose(orbit, WAVE).position.distanceTo(laptop.middle) / WAVE_SPEED;
  const flip = Math.PI * easeOutBack(progress(t, flippedAt, FLIP_S));
  const isTicket = flip > Math.PI / 2;
  const pour = progress(t, member.pourAt, POUR_S);
  terminal.visible = !isTicket;
  card.visible = isTicket && pour < 1;
  const shown = isTicket ? card : terminal;
  shown.position.copy(pose.position);
  const flipped = new Quaternion().setFromAxisAngle(RIGHT, isTicket ? flip - Math.PI : flip);
  shown.quaternion.copy(pose.turn).multiply(flipped);
  const alarm = session.asksAt === null ? 0 : clamp01((t - session.asksAt) * 6);
  edge.emissiveIntensity = alarm * (1.3 + 0.9 * Math.sin(t * 11 + orbit.bob));
  // It takes the size of its row on the way in.
  const near = easeIn(pour);
  const grown = mix(1, 1.35, easeInOut(progress(t, member.burstAt, 1.15)));
  terminal.scale.setScalar(grown);
  const wide = (slot.width * PICTURE.width) / TICKET.width;
  const high = (slot.height * PICTURE.height) / TICKET.height;
  card.scale.set(mix(1, wide, near), mix(1, high, near), mix(1, 0.1, near));
}

function poseAt(member: Member, lidTurn: Quaternion, t: number): Pose {
  const burst = easeInOut(progress(t, member.burstAt, 1.15));
  const toWall = easeInOut(progress(t, member.wallAt, 1.05));
  const pour = progress(t, member.pourAt, POUR_S);
  const orbiting = orbitPose(member.orbit, t);
  const position = member.inWindow.position.clone().lerp(orbiting.position, burst);
  position.y += Math.sin(burst * Math.PI) * 0.8;
  position.lerp(member.onWall.position, toWall);
  position.z += Math.sin(toWall * Math.PI) * 1.4;
  const turn = member.inWindow.turn.clone().slerp(orbiting.turn, burst).slerp(member.onWall.turn, toWall);
  if (pour > 0) {
    position.copy(member.fall.getPoint(easeIn(pour) * 0.6 + pour * 0.4));
    turn.slerp(lidTurn, easeInOut(clamp01(pour * 1.15)));
  }
  return { position, turn };
}

function awayFrom(camera: Vector3, position: Vector3, t: number): Vector3 {
  const away = position.clone().sub(camera);
  const distance = away.length();
  const missing = clearance(t) - distance;
  return missing > 0 ? away.multiplyScalar(missing / distance) : away.set(0, 0, 0);
}

function asideOf(camera: Vector3, laptop: Vector3, position: Vector3, t: number): Vector3 {
  const sight = laptop.clone().sub(camera);
  const along = position.clone().sub(camera).dot(sight) / sight.lengthSq();
  const aside = position.clone().sub(camera.clone().addScaledVector(sight, along));
  const distance = Math.max(0.01, aside.length());
  const missing = along > 0 && along < 1.25 ? sightRoom(t) * Math.min(1, (1.25 - along) * 4) - distance : 0;
  return missing > 0 ? aside.multiplyScalar(missing / distance) : aside.set(0, 0, 0);
}

function orbitPose(orbit: Orbit, t: number): Pose {
  const angle = orbit.angle + swirled(t) * orbit.pace;
  const position = new Vector3(
    Math.sin(angle) * orbit.radius,
    orbit.height + Math.sin(t * 0.9 + orbit.bob) * 0.12,
    Math.cos(angle) * orbit.radius,
  );
  return { position, turn: new Quaternion().setFromAxisAngle(UP, angle).multiply(orbit.lean) };
}

// Over the laptop and down in front of it, then straight into the screen.
function fallOf(from: Vector3, slot: Slot, laptop: Laptop): CubicBezierCurve3 {
  const x = slot.x + slot.width / 2;
  const y = slot.y + slot.height / 2;
  const over = from.clone().add(new Vector3(0, 0.9, 2.6));
  return new CubicBezierCurve3(from, over, laptop.onScreen(x, y - 0.25, 2.4), laptop.onScreen(x, y, 0.01));
}

// Twelve windows in three rows, bent around the camera.
function windowPoses(count: number): Pose[] {
  const random = randomOf(11);
  return Array.from({ length: count }, (_, index) => {
    const column = index % 4;
    const row = Math.floor(index / 4);
    const x = (column - 1.5) * 3.75 + (random() - 0.5) * 0.7;
    const y = 7.2 - row * 2.62 + (random() - 0.5) * 0.4;
    const z = -4.2 + Math.abs(x) * 0.3 + (random() - 0.5) * 1.6;
    return { position: new Vector3(x, y, z), turn: new Quaternion().setFromAxisAngle(UP, -x * 0.055) };
  });
}

function paneOf(window: Pose, pane: number): Pose {
  const x = (pane % 2 ? 1 : -1) * (TERMINAL.width / 2 + PANE_GAP / 2);
  const y = (pane < 2 ? 1 : -1) * (TERMINAL.height / 2 + PANE_GAP / 2);
  const position = new Vector3(x, y, 0).applyQuaternion(window.turn).add(window.position);
  return { position, turn: window.turn.clone() };
}

// The bar at the top of a window, with its three buttons.
function windowBar(window: Pose): Group {
  const bar = new Group();
  const width = TERMINAL.width * 2 + PANE_GAP;
  bar.add(
    new Mesh(slab(width, BAR, TERMINAL.depth, 0.05), new MeshStandardMaterial({ color: 0xc9d2d3, roughness: 0.5 })),
  );
  for (const [index, color] of [0xff5f57, 0xfebc2e, 0x28c840].entries()) {
    const button = new Mesh(face(0.062, 0.062, 0.031), new MeshBasicMaterial({ color }));
    button.position.set(-width / 2 + 0.1 + index * 0.1, 0, TERMINAL.depth / 2 + 0.003);
    bar.add(button);
  }
  const rise = TERMINAL.height + PANE_GAP * 1.5 + BAR / 2;
  bar.position.copy(new Vector3(0, rise, 0).applyQuaternion(window.turn).add(window.position));
  bar.quaternion.copy(window.turn);
  return bar;
}

function wallPose(index: number, count: number): Pose {
  const rows = Math.ceil(count / WALL_COLUMNS);
  const x = ((index % WALL_COLUMNS) - (WALL_COLUMNS - 1) / 2) * (TICKET.width + 0.13);
  const y = 2.72 + (rows - 1 - Math.floor(index / WALL_COLUMNS)) * (TICKET.height + 0.12);
  return {
    position: new Vector3(x, y, -2.2 + (x * x) / 17),
    turn: new Quaternion().setFromAxisAngle(UP, -x / 8.5),
  };
}

// The same picture on both sides, so that it reads from everywhere.
function twoSided(
  body: BufferGeometry,
  edge: Material,
  front: BufferGeometry,
  picture: Material,
  depth: number,
): Group {
  const group = new Group();
  const slabMesh = new Mesh(body, edge);
  slabMesh.castShadow = true;
  const faces = [0, Math.PI].map((turn) => {
    const side = new Mesh(front, picture);
    side.rotation.y = turn;
    side.position.z = (turn ? -1 : 1) * (depth / 2 + 0.002);
    return side;
  });
  return group.add(slabMesh, ...faces);
}

function glowing({ texture }: Picture, intensity: number): Material {
  return new MeshStandardMaterial({
    color: 0x020404,
    roughness: 0.42,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: intensity,
  });
}

function paper({ texture }: Picture): Material {
  return new MeshStandardMaterial({
    map: texture,
    color: 0xa8a8a8,
    roughness: 0.6,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0.64,
  });
}
