import type { Forge } from '../core/pr-rules';
import type { PrHost, RepoRef } from '../core/pr-sync';
import { ghHost } from '../github/gh';
import { glabHost } from '../gitlab/glab';

// Where pull requests live, whichever repository they are of: each call goes to the host of its repository.
export function prHost(): PrHost {
  const hosts: Record<Forge, PrHost> = { github: ghHost(), gitlab: glabHost() };
  const of = (repo: RepoRef) => hosts[repo.forge];
  return {
    find: (repo, branch) => of(repo).find(repo, branch),
    open: (repo, branch, message) => of(repo).open(repo, branch, message),
    edit: (pr, message) => of(pr).edit(pr, message),
    view: (pr) => of(pr).view(pr),
    brief: (pr) => of(pr).brief(pr),
    merge: (pr, read) => of(pr).merge(pr, read),
    close: (pr) => of(pr).close(pr),
    failedLog: (pr, check) => of(pr).failedLog(pr, check),
    reply: (pr, threadId, body) => of(pr).reply(pr, threadId, body),
    resolve: (pr, threadId) => of(pr).resolve(pr, threadId),
  };
}
