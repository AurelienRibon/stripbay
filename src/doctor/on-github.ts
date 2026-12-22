import { listApps } from '../core/apps';
import type { Store } from '../core/db';
import { prsToWatch } from '../core/prs';
import { githubOrigin } from '../git/target';

// Whether the owner's work goes through pull requests, which need gh: the folder of an app is a repository on GitHub,
// or a pull request is still to be read or merged. Nobody else has to hear of gh.
export async function worksOnGitHub(store: Store): Promise<boolean> {
  if (prsToWatch(store).length) return true;
  const folders = new Set(listApps(store).flatMap((app) => app.paths));
  const origins = await Promise.all([...folders].map(githubOrigin));
  return origins.some((origin) => origin !== null);
}
