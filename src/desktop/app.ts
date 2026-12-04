import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { embeddedFiles } from '../binary/embedded';
import { run } from '../update/run';

// Docket.app: Docket in a window of its own, on the UI of its server, and the notifications of macOS under
// Docket's name and icon. Built again when its executable changes: the binary carries it compiled, the sources
// compile it with the Xcode command line tools. The owner's Docket installs it in ~/Applications, where Spotlight
// and Launchpad find it; another Docket home (a demo, a preview) keeps its own inside the home, under an identifier
// of its own. macOS only lets an app it has indexed notify: not under /tmp.

const SOURCES = ['main.swift', 'window.swift', 'notifier.swift'].map((file) => join(import.meta.dir, file));
const EXECUTABLE = 'Docket';
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

export interface AppPlace {
  bundle: string; // the .app folder
  identifier: string;
  name: string;
}

// Builds Docket.app when missing or stale, for the server on this port, and returns its executable. Throws when
// it cannot be built.
export async function installDesktopApp(home: string, port: number): Promise<string> {
  const place = appPlace(home);
  const executable = join(place.bundle, 'Contents', 'MacOS', EXECUTABLE);
  const stamp = join(home, 'desktop-app.sha256'); // outside the bundle, which its signature seals
  const plist = infoPlist(place, `http://localhost:${port}`);
  const hash = sourceHash(plist);
  if (existsSync(executable) && readOrNull(stamp) === hash) return executable;
  rmSync(stamp, { force: true });
  await removeFormerApp(home);
  await build(place.bundle, executable, plist);
  writeFileSync(stamp, hash);
  return executable;
}

// The installed Docket.app of this home, for `docket open`. Null when it is not built.
export function installedApp(home: string): string | null {
  const { bundle } = appPlace(home);
  return existsSync(join(bundle, 'Contents', 'MacOS', EXECUTABLE)) ? bundle : null;
}

export function appPlace(home: string): AppPlace {
  if (home === join(homedir(), '.docket')) {
    // The identifier macOS knows Docket's notifications by: the owner keeps his notification settings.
    return { bundle: join(homedir(), 'Applications', 'Docket.app'), identifier: 'dev.docket.notifier', name: 'Docket' };
  }
  const suffix = new Bun.CryptoHasher('sha256').update(home).digest('hex').slice(0, 8);
  const identifier = `dev.docket.notifier.${suffix}`;
  return { bundle: join(home, 'Docket.app'), identifier, name: `Docket (${basename(home)})` };
}

// The command that compiles the executable of Docket.app, here or for the binary to carry it.
export function compileCommand(executable: string): string[] {
  return ['swiftc', '-O', '-swift-version', '5', ...SOURCES, '-o', executable];
}

// What macOS reads of the app, and the server its window opens on. A regular app: Spotlight, the Dock and
// `docket open` launch it in front. Never a background one (LSUIElement), which macOS launches behind the app in
// front and does not let come forward.
export function infoPlist(place: AppPlace, serverUrl: string): string {
  const entries: [string, string][] = [
    ['CFBundleIdentifier', place.identifier],
    ['CFBundleName', place.name],
    ['CFBundleDisplayName', place.name],
    ['CFBundleExecutable', EXECUTABLE],
    ['CFBundleIconFile', 'AppIcon'],
    ['CFBundlePackageType', 'APPL'],
    ['CFBundleShortVersionString', '1.0'],
    ['CFBundleVersion', '1'],
    ['NSMicrophoneUsageDescription', 'Docket listens to your voice while you dictate a ticket.'],
    ['DocketServerURL', serverUrl],
  ];
  const lines = entries.map(([key, value]) => `    <key>${key}</key>\n    <string>${escapeXml(value)}</string>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '  <dict>',
    ...lines,
    '  </dict>',
    '</plist>',
    '',
  ].join('\n');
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

// A Docket.app left in <home>/notifier shares the identifier: a click on a notification could launch it.
async function removeFormerApp(home: string): Promise<void> {
  const former = join(home, 'notifier');
  if (!existsSync(former)) return;
  const bundle = join(former, 'Docket.app');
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

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
