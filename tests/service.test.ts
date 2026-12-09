import { describe, expect, test } from 'bun:test';
import { plistXml } from '../src/service/plist';

describe('Property list', () => {
  test('nests lists and dictionaries, and escapes keys and texts', () => {
    const xml = plistXml({
      Name: 'A < B',
      Off: false,
      Server: { command: ['bun', 'a&b'], environment: { 'K&': 'v' } },
    });
    expect(xml).toContain('<key>Name</key>\n    <string>A &lt; B</string>\n    <key>Off</key>\n    <false/>');
    expect(xml).toContain(
      '<key>command</key>\n      <array>\n        <string>bun</string>\n        <string>a&amp;b</string>',
    );
    expect(xml).toContain(
      '<key>environment</key>\n      <dict>\n        <key>K&amp;</key>\n        <string>v</string>',
    );
    expect(lints(xml)).toBe(true);
  });
});

function lints(xml: string): boolean {
  if (process.platform !== 'darwin') return true;
  return Bun.spawnSync(['plutil', '-lint', '-'], { stdin: new Blob([xml]) }).exitCode === 0;
}
