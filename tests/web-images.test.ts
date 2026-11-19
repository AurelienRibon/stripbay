import { describe, expect, test } from 'bun:test';
import { pastedNames } from '../web/src/lib/images';

const image = (name: string, type = 'image/png') => ({ name, type });

describe('pastedNames', () => {
  test('numbers pasted images from 1 on a ticket without any', () => {
    expect(pastedNames([image('image.png'), image('image.png')], [])).toEqual(['img1.png', 'img2.png']);
  });

  test('carries on after the highest image number of the ticket', () => {
    const taken = ['img1.png', 'report.html', 'img3.jpg', 'myimg9.png'];
    expect(pastedNames([image('image.png')], taken)).toEqual(['img4.png']);
  });

  test('keeps the extension, or takes it from the type', () => {
    const pasted = [image('photo.JPG', 'image/jpeg'), image('', 'image/jpeg'), image('', 'image/svg+xml')];
    expect(pastedNames(pasted, [])).toEqual(['img1.jpg', 'img2.jpg', 'img3.svg']);
  });

  test('leaves other files as they are', () => {
    expect(pastedNames([{ name: 'notes.pdf', type: 'application/pdf' }, image('image.png')], [])).toEqual([
      'notes.pdf',
      'img1.png',
    ]);
  });
});
