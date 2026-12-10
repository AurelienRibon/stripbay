import { createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

// The appcast of a version, as Sparkle's generate_appcast writes it, read back to check it before it goes online: one
// item, the version, its disk image and its deltas, each where the release will serve it, with its size and an EdDSA
// signature the key of the app accepts. generate_appcast only warns when it cannot sign: an update nobody could
// install would go out.

export interface Appcast {
  versions: string[]; // the short version of each item
  files: AppcastFile[]; // the disk image, then the deltas
}

export interface AppcastFile {
  url: string;
  length: number;
  signature: string | null; // sparkle:edSignature, base64
  deltaFrom: string | null; // the build a delta updates from, null for the disk image
}

export function readAppcast(xml: string): Appcast {
  const versions = [...xml.matchAll(/<sparkle:shortVersionString>([^<]*)</g)].map((match) => match[1] ?? '');
  const files = [...xml.matchAll(/<enclosure\s([^>]*?)\/?>/g)].map((match) => fileOf(attributes(match[1] ?? '')));
  return { versions, files };
}

export interface Expected {
  version: string;
  urlPrefix: string; // where the release serves its files, up to the file name
  deltasFrom: string[]; // the builds of the previous versions downloaded, each of which needs a delta
  folder: string; // where the files are, by the name their URL ends with
  // The one the app carries, base64. Null to only check that each file is signed: Sparkle signs a delta with the key
  // the version it updates from carries, and a key that is not the owner's gives each delta a signature nothing
  // accepts.
  publicKey: string | null;
}

// What stops the appcast from going online, nothing when it is ready.
export function appcastProblems(appcast: Appcast, expected: Expected): string[] {
  const problems: string[] = [];
  if (appcast.versions.join() !== expected.version) {
    problems.push(`the appcast lists ${appcast.versions.join(', ') || 'nothing'}, not ${expected.version} alone`);
  }
  if (!appcast.files.some((file) => file.deltaFrom === null)) problems.push('the appcast has no disk image');
  for (const from of expected.deltasFrom) {
    if (!appcast.files.some((file) => file.deltaFrom === from)) {
      problems.push(`no delta from build ${from}: its users would download the whole app`);
    }
  }
  for (const file of appcast.files) problems.push(...fileProblems(file, expected));
  return problems;
}

// The files the appcast points to, on disk.
export function appcastPaths(appcast: Appcast, folder: string): string[] {
  return appcast.files.map((file) => join(folder, basename(file.url)));
}

function fileProblems(file: AppcastFile, expected: Expected): string[] {
  const name = basename(file.url);
  if (!file.url.startsWith(expected.urlPrefix)) return [`${name} is not served from ${expected.urlPrefix}`];
  const path = join(expected.folder, name);
  if (!existsSync(path)) return [`${name} is missing`];
  if (statSync(path).size !== file.length) return [`${name} is not the size the appcast gives`];
  if (!file.signature) return [`${name} is not signed: the EdDSA key does not match the one of the app`];
  if (expected.publicKey && !signedBy(readFileSync(path), file.signature, expected.publicKey)) {
    return [`${name} has a signature the key of the app refuses`];
  }
  return [];
}

// Sparkle's keys are raw Ed25519 keys in base64.
function signedBy(data: Buffer, signature: string, publicKey: string): boolean {
  const x = Buffer.from(publicKey, 'base64').toString('base64url');
  const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
  return verify(null, data, key, Buffer.from(signature, 'base64'));
}

function fileOf(attrs: Map<string, string>): AppcastFile {
  return {
    url: attrs.get('url') ?? '',
    length: Number(attrs.get('length')),
    signature: attrs.get('sparkle:edSignature') ?? null,
    deltaFrom: attrs.get('sparkle:deltaFrom') ?? null,
  };
}

function attributes(text: string): Map<string, string> {
  return new Map([...text.matchAll(/([\w:]+)="([^"]*)"/g)].map((match) => [match[1] ?? '', match[2] ?? '']));
}
