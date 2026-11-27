import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { embeddedFiles } from '../binary/embedded';
import type { Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/docket-journal';
import { run } from '../update/run';

// Docket.app shows the notifications of macOS under Docket's name and icon, and opens the ticket on a click.
// Built into the Docket home, again when its executable changes: the binary carries it compiled, the sources
// compile notifier.swift with the Xcode command line tools. macOS only lets an app it has indexed notify: not
// under /tmp.

const SOURCE = join(import.meta.dir, 'notifier.swift');
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

// The path of the helper's executable, built when missing or stale. Null when it cannot be built, which is
// journaled.
export async function notifierApp(store: Store): Promise<string | null> {
  const app = join(store.home, 'notifier', 'Docket.app');
  const executable = join(app, 'Contents', 'MacOS', 'docket-notifier');
  const stamp = join(store.home, 'notifier', 'source.sha256'); // outside the bundle, which its signature seals
  const hash = sourceHash();
  if (readOrNull(stamp) === hash) return executable;
  try {
    rmSync(stamp, { force: true });
    await build(app, executable);
    writeFileSync(stamp, hash);
    return executable;
  } catch (error) {
    const title = 'Docket.app not built, notifications go through Script Editor';
    recordJournal(store, { source: 'notify', kind: 'problem', title, detail: failureDetail(error) });
    return null;
  }
}

async function build(app: string, executable: string): Promise<void> {
  rmSync(app, { recursive: true, force: true });
  mkdirSync(join(app, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(join(app, 'Contents', 'Resources'), { recursive: true });
  writeFileSync(join(app, 'Contents', 'Info.plist'), INFO_PLIST);
  await writeExecutable(executable, app);
  await run([executable, '--icon', join(app, 'Contents', 'Resources', 'AppIcon.icns')], app);
  await run(['codesign', '--force', '--sign', '-', app], app);
  await run([LSREGISTER, '-f', app], app);
}

// The command that compiles the executable of Docket.app, here or for the binary to carry it.
export function compileCommand(executable: string): string[] {
  return ['swiftc', '-O', '-swift-version', '5', SOURCE, '-o', executable];
}

async function writeExecutable(executable: string, app: string): Promise<void> {
  const compiled = embeddedFiles()?.notifier;
  if (compiled) {
    await Bun.write(executable, Bun.file(compiled));
    chmodSync(executable, 0o755);
  } else {
    await run(compileCommand(executable), app);
  }
}

function sourceHash(): string {
  const source = embeddedFiles()?.notifier ?? SOURCE;
  return new Bun.CryptoHasher('sha256').update(readFileSync(source)).update(INFO_PLIST).digest('hex');
}

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

// A background app: no Dock icon, no menu bar.
const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleIdentifier</key>
    <string>dev.docket.notifier</string>
    <key>CFBundleName</key>
    <string>Docket</string>
    <key>CFBundleExecutable</key>
    <string>docket-notifier</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSUIElement</key>
    <true/>
  </dict>
</plist>
`;
