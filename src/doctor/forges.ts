import { listApps } from '../core/apps';
import type { Store } from '../core/db';
import { parsePrUrl, type Forge } from '../core/pr-rules';
import { prsToWatch } from '../core/prs';
import { pullRequestOrigin } from '../git/target';

// Whether the owner's work goes through pull requests there, which need gh on GitHub, glab on GitLab: the folder of
// an app is a repository of that host, or a pull request is still to be read or merged. Nobody else has to hear of
// them.
export async function worksOn(store: Store, forge: Forge): Promise<boolean> {
  if (prsToWatch(store).some((url) => parsePrUrl(url)?.forge === forge)) return true;
  const folders = new Set(listApps(store).flatMap((app) => app.paths));
  const origins = await Promise.all([...folders].map(pullRequestOrigin));
  return origins.some((origin) => origin?.forge === forge);
}
