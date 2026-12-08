// What the binary of Stripbay carries besides its code. Its entry, written by scripts/build-bin.ts, registers it
// before the CLI runs. From the sources there is none: Stripbay reads these files in its checkout.
export interface Embedded {
  commit: string; // the commit it was built from, with -dirty when the checkout had changes
  web: Record<string, string>; // each file of the built UI by its path in web/dist, as a path inside the binary
  desktopApp: string; // the compiled executable of Stripbay.app, as a path inside the binary
}

let embedded: Embedded | null = null;

export function embed(files: Embedded): void {
  embedded = files;
}

// Null when Stripbay runs from its sources.
export function embeddedFiles(): Embedded | null {
  return embedded;
}
