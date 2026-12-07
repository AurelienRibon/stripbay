import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appPlace, infoPlist, installDesktopApp, installedApp } from '../src/desktop/app';
import { run } from '../src/update/run';
import { tempDir } from './helpers';

const CAN_BUILD = process.platform === 'darwin' && Bun.which('swiftc') !== null;
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

describe('Docket.app', () => {
  test("of the owner's Docket goes to ~/Applications, under the identifier his notifications know", () => {
    expect(appPlace(join(homedir(), '.docket'))).toEqual({
      bundle: join(homedir(), 'Applications', 'Docket.app'),
      identifier: 'dev.docket.notifier',
      name: 'Docket',
    });
  });

  test('of another home stays inside it, named after it, under an identifier of its own', () => {
    const home = join(tempDir(), 'docket-preview-dock-7');
    const place = appPlace(home);
    expect(place.bundle).toBe(join(home, 'Docket.app'));
    expect(place.name).toBe('Docket (docket-preview-dock-7)');
    expect(place.identifier).toMatch(/^dev\.docket\.notifier\.[0-9a-f]{8}$/);
    expect(appPlace(join(tempDir(), 'other')).identifier).not.toBe(place.identifier);
  });

  test('names the server its window opens on, and stays a background app for the notifier', () => {
    const plist = infoPlist(
      { bundle: '/x/Docket.app', identifier: 'dev.docket.notifier', name: 'A & B' },
      'http://localhost:7900',
    );
    expect(plist).toContain('<key>DocketServerURL</key>\n    <string>http://localhost:7900</string>');
    expect(plist).toContain('<string>A &amp; B</string>');
    expect(plist).toContain('<key>NSMicrophoneUsageDescription</key>');
    expect(plist).toContain('<key>LSUIElement</key>\n    <true/>');
  });

  test('is what docket open uses once its executable is there', () => {
    const home = tempDir();
    expect(installedApp(home)).toBeNull();
    mkdirSync(join(home, 'Docket.app', 'Contents', 'MacOS'), { recursive: true });
    expect(installedApp(home)).toBeNull();
    writeFileSync(join(home, 'Docket.app', 'Contents', 'MacOS', 'Docket'), '');
    expect(installedApp(home)).toBe(join(home, 'Docket.app'));
  });

  test.skipIf(!CAN_BUILD)(
    'is built once for a port, again for another, and replaces the former notifier',
    async () => {
      const home = tempDir();
      mkdirSync(join(home, 'notifier', 'Docket.app'), { recursive: true });
      const executable = await installDesktopApp(home, 7900);
      try {
        expect(executable).toBe(join(home, 'Docket.app', 'Contents', 'MacOS', 'Docket'));
        expect(existsSync(join(home, 'Docket.app', 'Contents', 'Resources', 'AppIcon.icns'))).toBe(true);
        expect(existsSync(join(home, 'notifier'))).toBe(false);
        const built = statSync(executable).mtimeMs;
        await installDesktopApp(home, 7900);
        expect(statSync(executable).mtimeMs).toBe(built);
        await installDesktopApp(home, 7901);
        expect(await Bun.file(join(home, 'Docket.app', 'Contents', 'Info.plist')).text()).toContain('localhost:7901');
      } finally {
        await run([LSREGISTER, '-u', join(home, 'Docket.app')], home);
      }
    },
    60_000,
  );
});
