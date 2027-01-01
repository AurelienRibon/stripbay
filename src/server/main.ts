import { claudeAsides } from '../claude/aside';
import { claudeChat } from '../claude/chat';
import { claudeLauncher } from '../claude/launcher';
import type { AsideAnswerer } from '../core/asides';
import { BACKUP_EVERY_MS, scheduleBackups } from '../core/backup';
import type { BranchNamer } from '../core/branch-name';
import type { ClaudeLoginReader } from '../core/claude-login';
import type { ChatAgent } from '../core/chat';
import type { Concluder } from '../core/conclude';
import { withoutChatSession } from '../core/chat-conversations';
import { askedPort } from '../core/config';
import { openStore, type Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { Doctor } from '../core/doctor';
import type { CallExplainer } from '../core/explain';
import { macFinder, type Finder } from '../core/finder';
import type { AgentLauncher } from '../core/launch';
import { readLiveSessions, type LiveMap } from '../core/live';
import type { PrHost } from '../core/pr-sync';
import { prsToWatch } from '../core/prs';
import type { TicketRewriter } from '../core/rewrite';
import type { TerminalHost } from '../core/terminal';
import type { UpdateStatus } from '../core/types';
import type { UsageReader } from '../core/usage';
import type { Transcriber } from '../core/voice';
import { claudeLoginReader } from '../claude/login';
import { claudeUsageReader } from '../claude/usage';
import { setUpMachine } from '../cli/setup';
import { embeddedFiles } from '../binary/embedded';
import { packagedApp, updatedBySparkle } from '../desktop/app';
import { FEED_URL } from '../desktop/product';
import { feedReader, type ReleaseReader } from '../desktop/releases';
import { environmentDoctor } from '../doctor/checks';
import { worksOnGitHub } from '../doctor/on-github';
import { ghHost } from '../github/gh';
import { claudeBranchNamer } from '../llm/branch-namer';
import { claudeConcluder } from '../llm/concluder';
import { claudeExplainer } from '../llm/explainer';
import { claudeRewriter } from '../llm/rewriter';
import { voiceTranscriber } from '../llm/transcriber';
import { macTerminals } from '../terminal/mac';
import { selfUpdateRoot } from '../update/checkout';
import { PREFLIGHT, updateSteps } from '../update/steps';
import { appDeployment, appUpdateSteps } from '../update/app-update';
import { sourcesDeployment, startUpdater, UPDATE_EVERY_MS, type Deployment, type Updater } from '../update/updater';
import { agentRoutes, launchChosenAgents, resumeOnBlockedMerge } from './agents';
import { SETUP_EVERY_MS, watchSetups } from './app-setup';
import { appRoutes } from './apps';
import { answerAsides, asideRoutes } from './asides';
import { watchChanges } from './changes';
import { chatRoutes, openChatDesk } from './chat';
import { CLAUDE_LOGIN_EVERY_MS, claudeLoginRoutes, claudeLoginState, watchClaudeLogin } from './claude-login';
import { CLEANUP_EVERY_MS, cleanUpSessions } from './cleanup';
import { CONCLUDE_EVERY_MS, conclusionRoutes, writeConclusions } from './conclusions';
import { DOCTOR_EVERY_MS, doctorRoutes, doctorState, watchDoctor } from './doctor';
import { explainDeniedCalls } from './explain';
import { feedRoutes } from './feed';
import { helperRoutes } from './helpers';
import { journalRoutes, watchJournal } from './journal';
import { loginRoutes } from './login';
import { loopBoard } from './loops';
import { newVersionRoutes, RELEASES_EVERY_MS, watchReleases } from './new-version';
import { artifactRoutes, serveStatic } from './files';
import { hookRoutes } from './hooks';
import { errorResponse, type ServerContext } from './http';
import { watchListeners } from './listeners';
import { serveOnLoopback } from './loopback';
import { journaledNotifier, notifyHandovers, systemNotifier, type Notifier } from './notify';
import { takeOwnerShellEnv } from './owner-shell';
import { pinRoutes } from './pins';
import { portToServe } from './port';
import { LOCAL_MERGES_EVERY_MS, startLocalMerges } from './local-merges';
import { prRoutes, startPrSync, SYNC_EVERY_MS } from './prs';
import { ROOT } from './spawn';
import { STALLED_EVERY_MS, watchStalled } from './stalled';
import { watchWorking } from './working';
import { rewriteNewTickets } from './rewrite';
import { TIDY_EVERY_MS, tidyFinishedWork } from './tidy';
import { terminalRoutes } from './terminal';
import { tintRoutes } from './tint';
import { uiSettingsRoutes } from './ui-settings';
import { relaunch, updateRoutes } from './update';
import { ticketRoutes } from './tickets';
import { USAGE_EVERY_MS, usageRoutes, usageState, watchUsage } from './usage';
import { voiceRoutes } from './voice';
import { builtWebUi, diskUi } from './web-ui';

export interface ServerOptions {
  store: Store;
  port: number; // 0 picks a free port
  webDist?: string;
  rewriter?: TicketRewriter | null; // rewrites new tickets, off when absent
  explainer?: CallExplainer | null; // tells the owner what a call auto mode refused does, off when absent
  concluder?: Concluder | null; // writes what a ticket closed as done came to, off when absent
  asides?: AsideAnswerer | null; // answers the side questions of the owner from a copy of a session, off when absent
  prHost?: PrHost | null; // reads and merges pull requests, off when absent
  launcher?: AgentLauncher | null; // starts an agent on a ticket, off when absent
  namer?: BranchNamer | null; // names in English the branch of a ticket without a slug, off when absent
  selfUpdateRoot?: string | null; // the checkout kept on origin/main, that this server or its app runs; off when absent
  sparkle?: boolean; // runs in a Stripbay.app that updates itself with Sparkle, false when absent
  releases?: ReleaseReader | null; // reads the latest version of Stripbay.app out, to announce; off when absent
  notifier?: Notifier | null; // tells the owner when an agent hands a ticket over or stops on an error, off when absent
  transcriber?: Transcriber | null; // turns voice dictation into text, off when absent
  terminals?: TerminalHost | null; // opens an agent's session in a terminal, off when absent
  finder?: Finder | null; // shows the file of an artifact in the Finder, off when absent
  claudeLogin?: ClaudeLoginReader | null; // reads whether Claude Code is logged in, off when absent
  usage?: UsageReader | null; // reads how much of the owner's Claude plan is used, off when absent
  doctor?: Doctor | null; // checks what Stripbay needs of the machine, off when absent
  chat?: ChatAgent | null; // runs the agent the owner chats with, off when absent
  changesEveryMs?: number; // how often the database is looked at for writes of other processes
  liveCacheMs?: number; // how long the running sessions read from Claude Code are kept
}

export interface RunningServer {
  port: number;
  url: string;
  stop(): Promise<void>;
}

const LIVE_CACHE_MS = 2000;

export function startServer(options: ServerOptions): RunningServer {
  const { store, selfUpdateRoot: root } = options;
  const changes = watchChanges(store.db, options.changesEveryMs);
  const loops = loopBoard();
  const restart = () => relaunch(running, store.home);
  const updater: Updater | null = root
    ? startUpdater(root, deploymentOf(root, store.home, restart), {
        onChange: changes.notify,
        journal: (note) => recordJournal(store, note),
        onChecked: loops.add('Self-update', UPDATE_EVERY_MS, () => (updater ? updateState(updater.status()) : '')),
      })
    : null;
  // A pull request Stripbay merges may be one of its own: the update does not wait for the next check.
  const checkForUpdate = () => void updater?.check();
  const copies = new Set<string>();
  const live = cachedLiveSessions(options.liveCacheMs ?? LIVE_CACHE_MS, store.home, copies);
  const ctx: ServerContext = {
    store,
    live: live.get,
    readLive: live.read,
    changes,
    web: options.webDist ? diskUi(options.webDist) : builtWebUi(),
    rewriter: options.rewriter ?? null,
    rewriting: new Set(),
    explainer: options.explainer ?? null,
    explaining: new Set(),
    concluder: options.concluder ?? null,
    concluding: new Set(),
    asides: options.asides ?? null,
    asking: new Set(),
    copies,
    prs: options.prHost
      ? startPrSync(store, options.prHost, changes, {
          onMerged: checkForUpdate,
          onBlocked: (ticketIds) => resumeOnBlockedMerge(ctx, ticketIds),
          onRun: loops.add('Pull requests', SYNC_EVERY_MS, () => watchedState(store)),
        })
      : null,
    prHost: options.prHost ?? null,
    localMerges: startLocalMerges(store, live.read, changes, {
      onBlocked: (ticketIds) => resumeOnBlockedMerge(ctx, ticketIds),
      onRun: loops.add('Local merges', LOCAL_MERGES_EVERY_MS),
    }),
    launcher: options.launcher ?? null,
    setups: options.launcher
      ? watchSetups(store, options.launcher, changes, loops.add('Setup of the apps', SETUP_EVERY_MS))
      : null,
    launching: new Set(),
    namer: options.namer ?? null,
    resuming: new Set(),
    updater,
    sparkle: options.sparkle ?? false,
    releases: options.releases
      ? watchReleases(
          options.releases,
          changes,
          loops.add('New versions', RELEASES_EVERY_MS, () => ctx.releases?.state() ?? ''),
        )
      : null,
    transcriber: options.transcriber ?? null,
    terminals: options.terminals ?? null,
    finder: options.finder ?? null,
    claudeLogin: options.claudeLogin
      ? watchClaudeLogin(store, options.claudeLogin, changes, {
          onRun: loops.add('Claude Code login', CLAUDE_LOGIN_EVERY_MS, () =>
            claudeLoginState(ctx.claudeLogin?.latest() ?? null),
          ),
          onTurn: () => void ctx.doctor?.check(),
        })
      : null,
    usage: options.usage
      ? watchUsage(
          store,
          options.usage,
          changes,
          loops.add('Claude usage', USAGE_EVERY_MS, () => usageState(ctx.usage?.latest() ?? null)),
        )
      : null,
    doctor: options.doctor
      ? watchDoctor(
          store,
          options.doctor,
          changes,
          loops.add('Machine checks', DOCTOR_EVERY_MS, () => doctorState(ctx.doctor?.latest() ?? null)),
        )
      : null,
    chat: options.chat ? openChatDesk(store, options.chat, live.get) : null,
    loops,
  };
  const routes = {
    ...appRoutes(ctx),
    ...ticketRoutes(ctx),
    ...prRoutes(ctx),
    ...agentRoutes(ctx),
    ...asideRoutes(ctx),
    ...conclusionRoutes(ctx),
    ...helperRoutes(ctx),
    ...hookRoutes(ctx),
    ...updateRoutes(ctx),
    ...newVersionRoutes(ctx),
    ...voiceRoutes(ctx),
    ...terminalRoutes(ctx),
    ...tintRoutes(ctx),
    ...uiSettingsRoutes(ctx),
    ...loginRoutes(ctx),
    ...feedRoutes(ctx),
    ...journalRoutes(ctx),
    ...claudeLoginRoutes(ctx),
    ...usageRoutes(ctx),
    ...doctorRoutes(ctx),
    ...chatRoutes(ctx),
    ...artifactRoutes(ctx),
    ...pinRoutes(ctx),
  };
  const servers = serveOnLoopback(options.port, (hostname, port) =>
    Bun.serve({
      hostname,
      port,
      development: false,
      // Bun shares the port between servers out of development: a second server of the home would start beside the
      // first, and another program could answer in its place.
      reusePort: false,
      routes,
      fetch: (req, srv) => serveStatic(ctx, req, srv),
      error: errorResponse, // anything a handler did not catch: a JSON message, never a stack or a path
    }),
  );
  const stopBackups = scheduleBackups(store, loops.add('Database backup', BACKUP_EVERY_MS));
  const stopRewrites = rewriteNewTickets(ctx);
  const stopExplanations = explainDeniedCalls(ctx);
  const stopAsides = answerAsides(ctx);
  const stopConclusions = options.concluder
    ? writeConclusions(ctx, options.concluder, loops.add('Conclusions of closed tickets', CONCLUDE_EVERY_MS))
    : () => {};
  const stopLaunches = launchChosenAgents(ctx);
  const stopListeners = watchListeners(store, changes);
  const notifier = options.notifier ? journaledNotifier(store, options.notifier) : null;
  const stalledRan = loops.add('Agents stopped on an error', STALLED_EVERY_MS);
  const stopStalled = watchStalled(store, changes, live.get, notifier, stalledRan);
  const stopWorking = watchWorking(store, changes, live.get);
  const stopNotices = notifier ? notifyHandovers(store, changes, notifier) : () => {};
  const stopCleanup = options.launcher
    ? cleanUpSessions(store, options.launcher, live.read, loops.add('Session cleanup', CLEANUP_EVERY_MS))
    : () => {};
  const stopTidying = options.prHost
    ? tidyFinishedWork(store, options.prHost, live.read, changes, loops.add('Tidying up', TIDY_EVERY_MS))
    : () => {};
  const stopJournal = watchJournal(store, changes);
  const port = servers[0]?.port ?? options.port;
  recordJournal(store, { source: 'server', kind: 'action', title: `Server started on port ${port}` });
  const running: RunningServer = {
    port,
    url: `http://localhost:${port}`,
    async stop() {
      stopBackups();
      stopRewrites();
      stopExplanations();
      stopAsides();
      stopConclusions();
      stopLaunches();
      stopListeners();
      stopStalled();
      stopWorking();
      stopNotices();
      stopCleanup();
      stopTidying();
      stopJournal();
      updater?.stop();
      ctx.prs?.stop();
      ctx.localMerges.stop();
      ctx.claudeLogin?.stop();
      ctx.usage?.stop();
      ctx.releases?.stop();
      ctx.doctor?.stop();
      ctx.setups?.stop();
      ctx.chat?.stop();
      ctx.changes.stop();
      await Promise.all(servers.map((server) => server.stop(true)));
    },
  };
  return running;
}

// A server run from the sources brings the commits of its checkout into service, one run from Stripbay.app gets a
// new app built from them.
function deploymentOf(root: string, home: string, restart: () => Promise<void>): Deployment {
  const app = packagedApp();
  const embedded = embeddedFiles();
  if (app && embedded) return appDeployment(embedded.commit, appUpdateSteps(root, app, home, restart));
  return sourcesDeployment(root, updateSteps(root, home, restart));
}

// What the self-update found on its last check, for the list of loops.
function updateState(status: UpdateStatus): string {
  const commit = status.commit.slice(0, 7);
  if (status.state === 'current') return commit ? `on ${commit}` : '';
  if (status.state === 'updating') return `updating from ${commit}`;
  return `${status.state}, still on ${commit}`;
}

function watchedState(store: Store): string {
  const watched = prsToWatch(store).length;
  return `${watched} watched`;
}

// The running sessions the pages list, read at most every `maxAgeMs` unless asked to read them now. The copies of
// sessions that answer side questions (`copies`, by id) are none of them: each lives for one answer.
function cachedLiveSessions(
  maxAgeMs: number,
  home: string,
  copies: ReadonlySet<string>,
): { get: () => LiveMap; read: () => LiveMap } {
  let cached: { at: number; live: LiveMap } | null = null;
  const read = () => {
    const live = withoutChatSession(readLiveSessions(), home);
    for (const copyId of copies) live.delete(copyId);
    cached = { at: Date.now(), live };
    return live;
  };
  return { get: () => (cached && Date.now() - cached.at <= maxAgeMs ? cached.live : read()), read };
}

if (import.meta.main) {
  const store = openStore();
  // The updater's dry run: getting here proves this code loads and its schema is in place.
  if (Bun.argv.includes(PREFLIGHT)) process.exit(0);
  const server = await startStripbay(store, await portToServe(store.home, askedPort()));
  console.log(`Stripbay listening on ${server.url}`);
}

// The server of the owner, with all it reaches on this machine: Claude Code, gh, Terminal, notifications.
export async function startStripbay(store: Store, port: number): Promise<RunningServer> {
  await takeOwnerShellEnv().catch((error: unknown) => {
    const title = 'Could not read the PATH of your shell: agents may not find stripbay, bun or gh';
    recordJournal(store, { source: 'server', kind: 'problem', title, detail: failureDetail(error) });
  });
  if (packagedApp()) setUpForAgents(store);
  const url = `http://127.0.0.1:${port}`;
  return startServer({
    store,
    port,
    rewriter: claudeRewriter(store.home),
    explainer: claudeExplainer(store.home),
    concluder: claudeConcluder(store.home),
    asides: claudeAsides(),
    prHost: ghHost(),
    launcher: claudeLauncher(url),
    chat: claudeChat(port),
    namer: claudeBranchNamer(store.home),
    selfUpdateRoot: await selfUpdateRoot(ROOT),
    sparkle: updatedBySparkle(),
    releases: releaseFeed(),
    notifier: systemNotifier(store, port),
    transcriber: voiceTranscriber(store.home),
    terminals: macTerminals(),
    finder: macFinder(),
    claudeLogin: claudeLoginReader(),
    usage: claudeUsageReader(),
    doctor: environmentDoctor(store.home, port, () => worksOnGitHub(store)),
  });
}

// An app that updates itself with Sparkle announces the versions out on its feed. STRIPBAY_FEED names another feed to
// watch, whatever runs: a URL, or a file (a demo).
function releaseFeed(): ReleaseReader | null {
  const feed = process.env.STRIPBAY_FEED || (updatedBySparkle() ? FEED_URL : null);
  return feed ? feedReader(feed) : null;
}

// The server of a Stripbay.app puts the skill and the stripbay command in place before its first check of the machine:
// on a new Mac, opening the app is all it takes. What it changed is journaled.
function setUpForAgents(store: Store): void {
  try {
    for (const step of setUpMachine()) {
      if (step.changed) recordJournal(store, { source: 'server', kind: 'action', title: step.line });
    }
  } catch (error) {
    const title = 'Could not install the skill or the stripbay command';
    recordJournal(store, { source: 'server', kind: 'problem', title, detail: failureDetail(error) });
  }
}
