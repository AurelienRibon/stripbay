// What the binary of Stripbay carries besides its code. Its entry, written by scripts/build-app.ts, registers it
// before the CLI runs. From the sources there is none: Stripbay reads these files in its checkout.
export interface Embedded {
  commit: string; // the commit it was built from
  dirty: boolean; // the checkout had changes to tracked files no commit names
  web: Record<string, string>; // each file of the built UI by its path in web/dist, as a path inside the binary
  checkout: string | null; // the main checkout of Stripbay its app follows, rebuilt at each commit of origin/main
}

let embedded: Embedded | null = null;

export function embed(files: Embedded): void {
  embedded = files;
}

// Null when Stripbay runs from its sources.
export function embeddedFiles(): Embedded | null {
  return embedded;
}

// The commit the binary was built from, as `stripbay --version` names it. Null from the sources.
export function builtCommit(): string | null {
  return embedded ? `${embedded.commit.slice(0, 7)}${embedded.dirty ? '-dirty' : ''}` : null;
}
