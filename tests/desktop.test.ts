import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appPlace, appStamp, hostedServer, infoPlist, installDesktopApp, installedApp } from '../src/desktop/app';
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

  test('names the server it hosts and how to start it, and stays a background app', () => {
    const server = {
      url: 'http://localhost:7900',
      command: ['/bin/bun', '--no-env-file', '/repo/src/server/main.ts'],
      directory: '/repo',
      environment: { DOCKET_HOME: '/data', DOCKET_PORT: '7900' },
      log: '/data/server.log',
    };
    const place = { bundle: '/x/Docket.app', identifier: 'dev.docket.notifier', name: 'A & B' };
    const plist = infoPlist(place, server, '/data/desktop-app.sha256');
    expect(plist).toContain('<key>url</key>\n      <string>http://localhost:7900</string>');
    expect(plist).toContain('<array>\n        <string>/bin/bun</string>\n        <string>--no-env-file</string>');
    expect(plist).toContain('<key>DOCKET_PORT</key>\n        <string>7900</string>');
    expect(plist).toContain('<key>DocketAppStamp</key>\n    <string>/data/desktop-app.sha256</string>');
    expect(plist).toContain('<string>A &amp; B</string>');
    expect(plist).toContain('<key>NSMicrophoneUsageDescription</key>');
    expect(plist).toContain('<key>LSUIElement</key>\n    <true/>');
  });

  test('hosts a server like the one that builds it: its home, its port, its stand-ins for the tools', () => {
    const before = { ...process.env };
    Object.assign(process.env, { DOCKET_GH: '/demo/gh.ts', CLAUDE_CONFIG_DIR: '/demo/claude', DOCKET_PORT: '1' });
    try {
      const server = hostedServer('/data', 7900);
      expect(server.url).toBe('http://localhost:7900');
      expect(server.log).toBe('/data/server.log');
      expect(server.environment).toMatchObject({
        CLAUDE_CONFIG_DIR: '/demo/claude',
        DOCKET_GH: '/demo/gh.ts',
        DOCKET_HOME: '/data',
        DOCKET_PORT: '7900',
      });
      expect(Object.keys(server.environment)).toEqual(Object.keys(server.environment).sort());
      expect(Object.keys(server.environment).every((name) => /^(DOCKET_|CLAUDE_CONFIG_DIR$)/.test(name))).toBe(true);
    } finally {
      for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
      Object.assign(process.env, before);
    }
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
        expect(existsSync(appStamp(home))).toBe(true);
      } finally {
        await run([LSREGISTER, '-u', join(home, 'Docket.app')], home);
      }
    },
    60_000,
  );
});
