import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { version } from '../../package.json';
import { embeddedFiles } from '../binary/embedded';
import { defaultHome } from '../core/config';
import { serverCommand, serverLog } from '../server/spawn';
import { plistXml, type PlistValue } from '../service/plist';
import { run } from '../update/run';
import { sparkleFramework } from './sparkle';
import { BUNDLE_IDENTIFIER, FEED_URL, PRODUCT_NAME, RELEASES_URL, UPDATES_PUBLIC_KEY } from './product';

// Stripbay.app: Stripbay in the menu bar, where it keeps its server running, in a window of its own on the UI of that
// server, and the notifications of macOS under Stripbay's name and icon. It comes two ways:
//
//   a package      built once by scripts/build-app.ts and signed, the binary of Stripbay inside it. Running from
//                  that binary, Stripbay uses the package where it is, and the app asks the binary how to run the
//                  server.
//   from sources   built by the server of a checkout, for that server, again when its sources change (Xcode command
//                  line tools). The owner's Stripbay installs it in ~/Applications, where Spotlight and Launchpad
//                  find it; another Stripbay home (a demo, a preview) keeps its own inside the home, under an
//                  identifier of its own. macOS only lets an app it has indexed notify: not under /tmp.

const SOURCES = [
  'main.swift',
  'host.swift',
  'instance.swift',
  'server.swift',
  'menubar.swift',
  'window.swift',
  'notifier.swift',
  'icon.swift',
  'updates.swift',
  'login.swift',
].map((file) => join(import.meta.dir, file));
const EXECUTABLE = PRODUCT_NAME;
// The binary of Stripbay in a package, from its Contents: Helpers is where Apple puts the tools an app runs.
export const PACKAGED_BINARY = 'Helpers/stripbay';
export const SPARKLE_IN_BUNDLE = 'Contents/Frameworks/Sparkle.framework';
// In Info.plist: the executable tells whether the app opens at login, and turns it on or off (login.swift).
export const LOGIN_ITEM_KEY = 'StripbayLoginItem';
// The window's web inspector needs 13.3, the binary of Bun 13.0.
const MINIMUM_MACOS = '13.3';
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

export interface AppPlace {
  bundle: string; // the .app folder
  identifier: string;
  name: string;
}

// The server the app hosts: where its window opens, and how the app starts it when it does not answer.
export interface HostedServer {
  url: string;
  command: string[]; // absolute executable, then its arguments
  directory: string;
  environment: Record<string, string>; // on top of the app's own
  log: string; // stdout and stderr
}

// How the app learns its server: the sources write it into the app with the file that tells what they built it
// from, a package names the binary in its Contents, which says it on the machine it runs on. A package may update
// itself.
export type ServerSource = { server: HostedServer; stamp: string } | { binary: string; updates: Updates | null };

// Where a package finds its new versions: the feed Sparkle reads, the key their archives are signed with, and the
// page people download a version from by hand.
export interface Updates {
  feed: string;
  publicKey: string;
  releases: string;
}

export const STRIPBAY_UPDATES: Updates = { feed: FEED_URL, publicKey: UPDATES_PUBLIC_KEY, releases: RELEASES_URL };

// Builds Stripbay.app from the sources when missing or stale, for the server on this port, and returns its
// executable. A package is used as it is. Throws when it cannot be built.
export async function installDesktopApp(home: string, port: number): Promise<string> {
  const place = appPlace(home);
  const executable = appExecutable(place.bundle);
  if (packagedApp()) return executable;
  const stamp = appStamp(home);
  const plist = infoPlist(place, { server: hostedServer(home, port), stamp });
  const hash = sourceHash(plist);
  if (existsSync(executable) && readOrNull(stamp) === hash) return executable;
  rmSync(stamp, { force: true });
  await removeFormerApp(home);
  await assembleApp(place.bundle, plist);
  await run(['codesign', '--force', '--sign', '-', place.bundle], place.bundle);
  await registerApp(place.bundle);
  writeFileSync(stamp, hash);
  return executable;
}

// The installed Stripbay.app of this home, for `stripbay open`. Null when it is not built.
export function installedApp(home: string): string | null {
  const { bundle } = appPlace(home);
  return existsSync(appExecutable(bundle)) ? bundle : null;
}

export function appPlace(home: string): AppPlace {
  const packaged = packagedApp();
  if (packaged) return { bundle: packaged, identifier: BUNDLE_IDENTIFIER, name: PRODUCT_NAME };
  if (home === defaultHome()) {
    const bundle = join(homedir(), 'Applications', `${PRODUCT_NAME}.app`);
    return { bundle, identifier: BUNDLE_IDENTIFIER, name: PRODUCT_NAME };
  }
  const suffix = new Bun.CryptoHasher('sha256').update(home).digest('hex').slice(0, 8);
  const identifier = `${BUNDLE_IDENTIFIER}.${suffix}`;
  return { bundle: join(home, `${PRODUCT_NAME}.app`), identifier, name: `${PRODUCT_NAME} (${basename(home)})` };
}

// The package this binary runs from. Null from the sources, and for a binary on its own.
export function packagedApp(): string | null {
  return embeddedFiles() ? packageOf(realpathSync(process.execPath)) : null;
}

// The package this binary runs from carries Sparkle: it updates itself (scripts/build-app.ts). The owner's app follows
// main instead.
export function updatedBySparkle(): boolean {
  const bundle = packagedApp();
  return bundle !== null && existsSync(join(bundle, SPARKLE_IN_BUNDLE));
}

// The .app a binary sits in as its Contents/Helpers/stripbay, null when it sits anywhere else.
export function packageOf(binary: string): string | null {
  const inside = `/Contents/${PACKAGED_BINARY}`;
  const bundle = binary.endsWith(inside) ? binary.slice(0, -inside.length) : '';
  return bundle.endsWith('.app') ? bundle : null;
}

export function packagedBinary(bundle: string): string {
  return join(bundle, 'Contents', PACKAGED_BINARY);
}

// What the app was built from, written once it is whole: a running app that reads another one starts again.
// Outside the bundle, which its signature seals.
export function appStamp(home: string): string {
  return join(home, 'desktop-app.sha256');
}

// A server like this one: same code, same home and port, same stand-ins for the tools it drives (a demo keeps
// away from GitHub and from real agents however its server is started).
export function hostedServer(home: string, port: number): HostedServer {
  const { argv, cwd } = serverCommand(home);
  const kept = Object.entries(process.env).flatMap(([name, value]): [string, string][] =>
    value !== undefined && (name.startsWith('STRIPBAY_') || name === 'CLAUDE_CONFIG_DIR') ? [[name, value]] : [],
  );
  const environment = { ...Object.fromEntries(kept), STRIPBAY_HOME: home, STRIPBAY_PORT: String(port) };
  return {
    url: `http://localhost:${port}`,
    command: argv,
    directory: cwd,
    environment: Object.fromEntries(Object.entries(environment).sort(([a], [b]) => a.localeCompare(b))),
    log: serverLog(home),
  };
}

// What macOS reads of the app, and what the app reads of its server. A background app: it lives in the menu bar,
// the notifier shows no Dock icon, and the window gives itself one while it is open.
export function infoPlist(place: AppPlace, source: ServerSource): string {
  const server: Record<string, PlistValue> =
    'server' in source
      ? { StripbayServer: { ...source.server }, StripbayAppStamp: source.stamp }
      : { StripbayBinary: source.binary, ...(source.updates ? updateKeys(source.updates) : {}) };
  return plistXml({
    CFBundleIdentifier: place.identifier,
    CFBundleName: place.name,
    CFBundleDisplayName: place.name,
    CFBundleExecutable: EXECUTABLE,
    CFBundleIconFile: 'AppIcon',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: version,
    CFBundleVersion: buildNumber(version),
    LSMinimumSystemVersion: MINIMUM_MACOS,
    NSMicrophoneUsageDescription: 'Stripbay listens to your voice while you dictate a ticket.',
    [LOGIN_ITEM_KEY]: true,
    ...server,
    LSUIElement: true,
  });
}

// The bundle with its Info.plist, its executable compiled and its icon, not signed yet. With `sparkle`, the folder of
// a Sparkle release, the app carries the framework and its updater. Running its executable registers the app with
// macOS, under the identifier of the one in service: a click on a notification could open this build (a release, a
// test), and macOS forgets it at once. The app that goes into service is registered once in place.
export async function assembleApp(bundle: string, plist: string, sparkle: string | null = null): Promise<void> {
  rmSync(bundle, { recursive: true, force: true });
  mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(join(bundle, 'Contents', 'Resources'), { recursive: true });
  writeFileSync(join(bundle, 'Contents', 'Info.plist'), plist);
  if (sparkle) await run(['ditto', sparkleFramework(sparkle), join(bundle, SPARKLE_IN_BUNDLE)], bundle);
  const executable = appExecutable(bundle);
  await run(compileCommand(executable, sparkle), bundle);
  await run([executable, '--icon', join(bundle, 'Contents', 'Resources', 'AppIcon.icns')], bundle);
  await unregisterApp(bundle);
}

// macOS only lets an app it has indexed notify.
export async function registerApp(bundle: string): Promise<void> {
  await run([LSREGISTER, '-f', bundle], dirname(bundle));
}

// An app macOS forgets: one that carries the identifier of another, which a click on a notification could open.
export async function unregisterApp(bundle: string): Promise<void> {
  await run([LSREGISTER, '-u', bundle], dirname(bundle)).catch(() => {});
}

// Without its window, and without taking the front. A package learns its server from its environment: another home or
// port is given there.
export function openInMenuBar(bundle: string, environment: Record<string, string> = {}): string[] {
  const variables = Object.entries(environment).flatMap(([name, value]) => ['--env', `${name}=${value}`]);
  return ['/usr/bin/open', '-g', ...variables, bundle, '--args', '--background'];
}

export function appExecutable(bundle: string): string {
  return join(bundle, 'Contents', 'MacOS', EXECUTABLE);
}

function compileCommand(executable: string, sparkle: string | null): string[] {
  return [
    'swiftc',
    '-O',
    '-swift-version',
    '5',
    '-target',
    `arm64-apple-macos${MINIMUM_MACOS}`,
    ...(sparkle ? sparkleFlags(sparkle) : []),
    ...SOURCES,
    '-o',
    executable,
  ];
}

// updates.swift compiles its updater, linked to the framework the app carries in Contents/Frameworks.
function sparkleFlags(sparkle: string): string[] {
  const rpath = ['-Xlinker', '-rpath', '-Xlinker', '@executable_path/../Frameworks'];
  return ['-D', 'SPARKLE', '-F', sparkle, '-framework', 'Sparkle', ...rpath];
}

// Sparkle checks the feed once a day by itself, and installs only once the owner says so.
function updateKeys(updates: Updates): Record<string, PlistValue> {
  return {
    SUFeedURL: updates.feed,
    SUPublicEDKey: updates.publicKey,
    SUEnableAutomaticChecks: true,
    SUAllowsAutomaticUpdates: false,
    StripbayReleases: updates.releases,
  };
}

// CFBundleVersion, which macOS and the updates compare: an integer that only goes up with the version, as
// major * 10000 + minor * 100 + patch.
export function buildNumber(version: string): string {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  if (minor >= 100 || patch >= 100) throw new Error(`Version ${version}: the build number needs minor and patch < 100`);
  return String(major * 10_000 + minor * 100 + patch);
}

// A Stripbay.app left in <home>/notifier shares the identifier: a click on a notification could launch it.
async function removeFormerApp(home: string): Promise<void> {
  const former = join(home, 'notifier');
  if (!existsSync(former)) return;
  const bundle = join(former, 'Stripbay.app');
  if (existsSync(bundle)) await unregisterApp(bundle);
  rmSync(former, { recursive: true, force: true });
}

function sourceHash(plist: string): string {
  const hasher = new Bun.CryptoHasher('sha256');
  for (const file of SOURCES) hasher.update(readFileSync(file));
  return hasher.update(plist).digest('hex');
}

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
