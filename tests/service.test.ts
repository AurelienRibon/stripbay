import { describe, expect, test } from 'bun:test';
import { plistXml } from '../src/service/launchd';

describe('LaunchAgent plist', () => {
  test('runs the server at load, keeps it alive, logs and passes the environment', () => {
    const xml = plistXml({
      label: 'dev.docket.test',
      program: ['/bin/bun', '--no-env-file', '/repo/src/server/main.ts'],
      workingDirectory: '/repo',
      logPath: '/data/R&D/server.log',
      env: { DOCKET_HOME: '/data/R&D', DOCKET_PORT: '7879' },
    });
    expect(xml).toContain('<key>Label</key>\n    <string>dev.docket.test</string>');
    expect(xml).toContain(
      '<array>\n      <string>/bin/bun</string>\n      <string>--no-env-file</string>\n      <string>/repo/src/server/main.ts</string>\n    </array>',
    );
    expect(xml).toContain('<key>RunAtLoad</key>\n    <true/>\n    <key>KeepAlive</key>\n    <true/>');
    expect(xml).toContain('<key>StandardErrorPath</key>\n    <string>/data/R&amp;D/server.log</string>');
    expect(xml).toContain('<key>DOCKET_PORT</key>\n      <string>7879</string>');
    if (process.platform === 'darwin') {
      expect(Bun.spawnSync(['plutil', '-lint', '-'], { stdin: new Blob([xml]) }).exitCode).toBe(0);
    }
  });
});
