import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { embeddedFiles } from '../binary/embedded';
import { serverCommand, serverLog } from '../server/spawn';
import { plistXml } from '../service/plist';
import { run } from '../update/run';

// Stripbay.app: Stripbay in the menu bar, where it keeps its server running, in a window of its own on the UI of that
// server, and the notifications of macOS under Stripbay's name and icon. Built again when its executable changes:
// the binary carries it compiled, the sources compile it with the Xcode command line tools. The owner's Stripbay
// installs it in ~/Applications, where Spotlight and Launchpad find it; another Stripbay home (a demo, a preview)
// keeps its own inside the home, under an identifier of its own. macOS only lets an app it has indexed notify:
// not under /tmp.

const SOURCES = ['main.swift', 'host.swift', 'server.swift', 'menubar.swift', 'window.swift', 'notifier.swift'].map(
  (file) => join(import.meta.dir, file),
);
const EXECUTABLE = 'Stripbay';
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

// Builds Stripbay.app when missing or stale, for the server on this port, and returns its executable. Throws when
// it cannot be built.
export async function installDesktopApp(home: string, port: number): Promise<string> {
  const place = appPlace(home);
  const executable = join(place.bundle, 'Contents', 'MacOS', EXECUTABLE);
  const stamp = appStamp(home);
  const plist = infoPlist(place, hostedServer(home, port), stamp);
  const hash = sourceHash(plist);
  if (existsSync(executable) && readOrNull(stamp) === hash) return executable;
  rmSync(stamp, { force: true });
  await removeFormerApp(home);
  await build(place.bundle, executable, plist);
  writeFileSync(stamp, hash);
  return executable;
}

// The installed Stripbay.app of this home, for `stripbay open`. Null when it is not built.
export function installedApp(home: string): string | null {
  const { bundle } = appPlace(home);
  return existsSync(join(bundle, 'Contents', 'MacOS', EXECUTABLE)) ? bundle : null;
}

export function appPlace(home: string): AppPlace {
  if (home === join(homedir(), '.stripbay')) {
    // The identifier macOS knows Stripbay's notifications by: the owner keeps his notification settings.
    return {
      bundle: join(homedir(), 'Applications', 'Stripbay.app'),
      identifier: 'dev.stripbay.notifier',
      name: 'Stripbay',
    };
  }
  const suffix = new Bun.CryptoHasher('sha256').update(home).digest('hex').slice(0, 8);
  const identifier = `dev.stripbay.notifier.${suffix}`;
  return { bundle: join(home, 'Stripbay.app'), identifier, name: `Stripbay (${basename(home)})` };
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

// The command that compiles the executable of Stripbay.app, here or for the binary to carry it.
export function compileCommand(executable: string): string[] {
  return ['swiftc', '-O', '-swift-version', '5', ...SOURCES, '-o', executable];
}

// What macOS reads of the app, and what the app reads of its server. A background app: it lives in the menu bar,
// the notifier shows no Dock icon, and the window gives itself one while it is open.
export function infoPlist(place: AppPlace, server: HostedServer, stamp: string): string {
  return plistXml({
    CFBundleIdentifier: place.identifier,
    CFBundleName: place.name,
    CFBundleDisplayName: place.name,
    CFBundleExecutable: EXECUTABLE,
    CFBundleIconFile: 'AppIcon',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: '1.0',
    CFBundleVersion: '1',
    NSMicrophoneUsageDescription: 'Stripbay listens to your voice while you dictate a ticket.',
    StripbayServer: { ...server },
    StripbayAppStamp: stamp,
    LSUIElement: true,
  });
}

async function build(bundle: string, executable: string, plist: string): Promise<void> {
  rmSync(bundle, { recursive: true, force: true });
  mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(join(bundle, 'Contents', 'Resources'), { recursive: true });
  writeFileSync(join(bundle, 'Contents', 'Info.plist'), plist);
  await writeExecutable(executable, bundle);
  await run([executable, '--icon', join(bundle, 'Contents', 'Resources', 'AppIcon.icns')], bundle);
  await run(['codesign', '--force', '--sign', '-', bundle], bundle);
  await run([LSREGISTER, '-f', bundle], bundle);
}

// A Stripbay.app left in <home>/notifier shares the identifier: a click on a notification could launch it.
async function removeFormerApp(home: string): Promise<void> {
  const former = join(home, 'notifier');
  if (!existsSync(former)) return;
  const bundle = join(former, 'Stripbay.app');
  if (existsSync(bundle)) await run([LSREGISTER, '-u', bundle], former).catch(() => {});
  rmSync(former, { recursive: true, force: true });
}

async function writeExecutable(executable: string, bundle: string): Promise<void> {
  const compiled = embeddedFiles()?.desktopApp;
  if (compiled) {
    await Bun.write(executable, Bun.file(compiled));
    chmodSync(executable, 0o755);
  } else {
    await run(compileCommand(executable), bundle);
  }
}

function sourceHash(plist: string): string {
  const compiled = embeddedFiles()?.desktopApp;
  const hasher = new Bun.CryptoHasher('sha256');
  for (const file of compiled ? [compiled] : SOURCES) hasher.update(readFileSync(file));
  return hasher.update(plist).digest('hex');
}

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
