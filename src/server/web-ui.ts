import type { BunFile } from 'bun';
import { statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { embeddedFiles } from '../binary/embedded';

// The built web UI the server serves: the one the binary carries, else web/dist of the checkout.
export interface WebUi {
  file(relative: string): BunFile | null; // null when the UI has no file there
  version(): string; // names the build in service, empty while the UI is not built
}

const WEB_DIST = join(import.meta.dir, '../../web/dist');

export function builtWebUi(): WebUi {
  const embedded = embeddedFiles();
  return embedded ? embeddedUi(embedded.web) : diskUi(WEB_DIST);
}

// The self-update rebuilds web/dist in place: its version changes with every build, and open pages offer to reload.
export function diskUi(dist: string): WebUi {
  return {
    file(relative) {
      const path = inside(dist, relative);
      return path ? Bun.file(path) : null;
    },
    version() {
      try {
        const index = statSync(join(dist, 'index.html'));
        return `${Math.round(index.mtimeMs)}-${index.size}`;
      } catch {
        return '';
      }
    },
  };
}

// The UI of a binary stays the same while it runs. The name the build gives its index changes with its content.
function embeddedUi(files: Record<string, string>): WebUi {
  const paths = new Map(Object.entries(files));
  return {
    file(relative) {
      const path = paths.get(relative);
      return path ? Bun.file(path) : null;
    },
    version: () => paths.get('index.html') ?? '',
  };
}

// The absolute path of `relative` under `root`, or null when it would escape it.
export function inside(root: string, relative: string | null): string | null {
  if (relative === null) return null;
  const base = resolve(root);
  const path = resolve(base, relative);
  return path.startsWith(base + sep) ? path : null;
}
