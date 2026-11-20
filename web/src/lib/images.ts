// Pasted images are named img1.png, img2.png... so the owner can point an agent at one by name.
// The numbering runs over the whole ticket: `taken` holds the names of the files it already has, and of those
// waiting to be sent.
export function nameImages(pasted: File[], taken: readonly string[]): File[] {
  const names = pastedNames(pasted, taken);
  return pasted.map((file, index) => {
    const name = names[index] ?? file.name;
    return name === file.name ? file : new File([file], name, { type: file.type, lastModified: file.lastModified });
  });
}

// The name each pasted file gets: images the next number, other files their own.
export function pastedNames(pasted: Pick<File, 'name' | 'type'>[], taken: readonly string[]): string[] {
  let last = Math.max(0, ...taken.map(imageNumber));
  return pasted.map((file) => (file.type.startsWith('image/') ? `img${++last}.${extension(file)}` : file.name));
}

const NUMBERED = /^img(\d+)\.[^.]+$/;

function imageNumber(name: string): number {
  return Number(NUMBERED.exec(name)?.[1] ?? 0);
}

// The browser names a pasted bitmap "image.png": its extension, or the one of its type.
function extension(file: Pick<File, 'name' | 'type'>): string {
  const dot = file.name.lastIndexOf('.');
  if (dot > 0) return file.name.slice(dot + 1).toLowerCase();
  const subtype = file.type.slice('image/'.length).split('+')[0] ?? '';
  return subtype === 'jpeg' ? 'jpg' : subtype || 'png';
}
