import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { version } from '../package.json';
import {
  appPlace,
  appStamp,
  hostedServer,
  infoPlist,
  installDesktopApp,
  installedApp,
  packageOf,
} from '../src/desktop/app';
import { loginState } from '../src/desktop/login';
import { run } from '../src/update/run';
import { tempDir } from './helpers';

const CAN_BUILD = process.platform === 'darwin' && Bun.which('swiftc') !== null;
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

describe('Stripbay.app', () => {
  test("of the owner's Stripbay goes to ~/Applications, under the identifier of the package", () => {
    expect(appPlace(join(homedir(), '.stripbay'))).toEqual({
      bundle: join(homedir(), 'Applications', 'Stripbay.app'),
      identifier: 'com.aurelienribon.stripbay',
      name: 'Stripbay',
    });
  });

  test('of another home stays inside it, named after it, under an identifier of its own', () => {
    const home = join(tempDir(), 'stripbay-preview-bay-7');
    const place = appPlace(home);
    expect(place.bundle).toBe(join(home, 'Stripbay.app'));
    expect(place.name).toBe('Stripbay (stripbay-preview-bay-7)');
    expect(place.identifier).toMatch(/^com\.aurelienribon\.stripbay\.[0-9a-f]{8}$/);
    expect(appPlace(join(tempDir(), 'other')).identifier).not.toBe(place.identifier);
  });

  test('names the server it hosts and how to start it, and stays a background app', () => {
    const server = {
      url: 'http://localhost:7900',
      command: ['/bin/bun', '--no-env-file', '/repo/src/server/main.ts'],
      directory: '/repo',
      environment: { STRIPBAY_HOME: '/data', STRIPBAY_PORT: '7900' },
      log: '/data/server.log',
    };
    const place = { bundle: '/x/Stripbay.app', identifier: 'com.aurelienribon.stripbay', name: 'A & B' };
    const plist = infoPlist(place, { server, stamp: '/data/desktop-app.sha256' });
    expect(plist).toContain('<key>url</key>\n      <string>http://localhost:7900</string>');
    expect(plist).toContain('<array>\n        <string>/bin/bun</string>\n        <string>--no-env-file</string>');
    expect(plist).toContain('<key>STRIPBAY_PORT</key>\n        <string>7900</string>');
    expect(plist).toContain('<key>StripbayAppStamp</key>\n    <string>/data/desktop-app.sha256</string>');
    expect(plist).toContain('<string>A &amp; B</string>');
    expect(plist).toContain('<key>NSMicrophoneUsageDescription</key>');
    expect(plist).toContain('<key>LSUIElement</key>\n    <true/>');
    expect(plist).toContain('<key>StripbayLoginItem</key>\n    <true/>');
    expect(plist).not.toContain('StripbayBinary');
  });

  test('as a package, names the binary that tells how to run the server, and carries the version', () => {
    const place = { bundle: '/Applications/Stripbay.app', identifier: 'com.aurelienribon.stripbay', name: 'Stripbay' };
    const plist = infoPlist(place, { binary: 'Helpers/stripbay', updates: null });
    expect(plist).toContain('<key>StripbayBinary</key>\n    <string>Helpers/stripbay</string>');
    expect(plist).not.toContain('StripbayServer');
    expect(plist).not.toContain('SUFeedURL');
    expect(plist).toContain(`<key>CFBundleShortVersionString</key>\n    <string>${version}</string>`);
    const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
    const build = String(major * 10_000 + minor * 100 + patch);
    expect(plist).toContain(`<key>CFBundleVersion</key>\n    <string>${build}</string>`);
  });

  test('as a package that updates itself, names its feed, its key and its releases, and installs on a click only', () => {
    const place = { bundle: '/Applications/Stripbay.app', identifier: 'com.aurelienribon.stripbay', name: 'Stripbay' };
    const updates = { feed: 'https://x/appcast.xml', publicKey: 'KEY=', releases: 'https://x/releases' };
    const plist = infoPlist(place, { binary: 'Helpers/stripbay', updates });
    expect(plist).toContain('<key>SUFeedURL</key>\n    <string>https://x/appcast.xml</string>');
    expect(plist).toContain('<key>SUPublicEDKey</key>\n    <string>KEY=</string>');
    expect(plist).toContain('<key>SUEnableAutomaticChecks</key>\n    <true/>');
    expect(plist).toContain('<key>SUAllowsAutomaticUpdates</key>\n    <false/>');
    expect(plist).toContain('<key>StripbayReleases</key>\n    <string>https://x/releases</string>');
  });

  test('is the package a binary sits in as its Contents/Helpers/stripbay, and nothing else', () => {
    expect(packageOf('/Applications/Stripbay.app/Contents/Helpers/stripbay')).toBe('/Applications/Stripbay.app');
    expect(packageOf('/Users/me/.local/bin/stripbay')).toBeNull();
    expect(packageOf('/Applications/Stripbay.app/Contents/Resources/stripbay')).toBeNull();
    expect(packageOf('/opt/Stripbay/Contents/Helpers/stripbay')).toBeNull();
    expect(packageOf('/Applications/Stripbay.app/Contents/Helpers/other')).toBeNull();
  });

  test('hosts a server like the one that builds it: its home, its port, its stand-ins for the tools', () => {
    const before = { ...process.env };
    Object.assign(process.env, { STRIPBAY_GH: '/demo/gh.ts', CLAUDE_CONFIG_DIR: '/demo/claude', STRIPBAY_PORT: '1' });
    try {
      const server = hostedServer('/data', 7900);
      expect(server.url).toBe('http://localhost:7900');
      expect(server.log).toBe('/data/server.log');
      expect(server.environment).toMatchObject({
        CLAUDE_CONFIG_DIR: '/demo/claude',
        STRIPBAY_GH: '/demo/gh.ts',
        STRIPBAY_HOME: '/data',
        STRIPBAY_PORT: '7900',
      });
      expect(Object.keys(server.environment)).toEqual(Object.keys(server.environment).sort());
      expect(Object.keys(server.environment).every((name) => /^(STRIPBAY_|CLAUDE_CONFIG_DIR$)/.test(name))).toBe(true);
    } finally {
      for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
      Object.assign(process.env, before);
    }
  });

  test('is what stripbay open uses once its executable is there', () => {
    const home = tempDir();
    expect(installedApp(home)).toBeNull();
    mkdirSync(join(home, 'Stripbay.app', 'Contents', 'MacOS'), { recursive: true });
    expect(installedApp(home)).toBeNull();
    writeFileSync(join(home, 'Stripbay.app', 'Contents', 'MacOS', 'Stripbay'), '');
    expect(installedApp(home)).toBe(join(home, 'Stripbay.app'));
  });

  test.skipIf(!CAN_BUILD)(
    'is built once for a port, again for another, replaces the former notifier, and tells whether it opens at login',
    async () => {
      const home = tempDir();
      mkdirSync(join(home, 'notifier', 'Stripbay.app'), { recursive: true });
      const executable = await installDesktopApp(home, 7900);
      try {
        expect(executable).toBe(join(home, 'Stripbay.app', 'Contents', 'MacOS', 'Stripbay'));
        expect(existsSync(join(home, 'Stripbay.app', 'Contents', 'Resources', 'AppIcon.icns'))).toBe(true);
        expect(existsSync(join(home, 'notifier'))).toBe(false);
        const built = statSync(executable).mtimeMs;
        await installDesktopApp(home, 7900);
        expect(statSync(executable).mtimeMs).toBe(built);
        await installDesktopApp(home, 7901);
        expect(await Bun.file(join(home, 'Stripbay.app', 'Contents', 'Info.plist')).text()).toContain('localhost:7901');
        expect(existsSync(appStamp(home))).toBe(true);
        expect(await loginState(join(home, 'Stripbay.app'))).toBe('off');
      } finally {
        await run([LSREGISTER, '-u', join(home, 'Stripbay.app')], home);
      }
    },
    60_000,
  );
});
