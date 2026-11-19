import { describe, expect, test } from 'bun:test';
import { pastedNames } from '../web/src/lib/screenshots';

const image = (name: string, type = 'image/png') => ({ name, type });

describe('pastedNames', () => {
  test('numbers pasted images from 1 on a ticket without any', () => {
    expect(pastedNames([image('image.png'), image('image.png')], [])).toEqual(['screenshot1.png', 'screenshot2.png']);
  });

  test('carries on after the highest screenshot of the ticket', () => {
    const taken = ['screenshot1.png', 'report.html', 'screenshot3.jpg', 'myscreenshot9.png'];
    expect(pastedNames([image('image.png')], taken)).toEqual(['screenshot4.png']);
  });

  test('keeps the extension, or takes it from the type', () => {
    const pasted = [image('photo.JPG', 'image/jpeg'), image('', 'image/jpeg'), image('', 'image/svg+xml')];
    expect(pastedNames(pasted, [])).toEqual(['screenshot1.jpg', 'screenshot2.jpg', 'screenshot3.svg']);
  });

  test('leaves other files as they are', () => {
    expect(pastedNames([{ name: 'notes.pdf', type: 'application/pdf' }, image('image.png')], [])).toEqual([
      'notes.pdf',
      'screenshot1.png',
    ]);
  });
});
