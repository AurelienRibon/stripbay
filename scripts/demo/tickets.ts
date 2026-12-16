import { homedir } from 'node:os';
import { join } from 'node:path';
import type {
  AgentLaunch,
  CallExplanation,
  ConclusionContent,
  EventKind,
  Priority,
  RequestVerdict,
  TicketStatus,
  TicketType,
} from '../../src/core/types';
import type { AssetName } from './assets';

// The demo content: six apps, their agent sessions and 27 tickets told as a sequence of steps.

export interface DemoApp {
  key: string;
  name: string;
  prefix: string;
  color: string;
  private?: boolean; // a personal app, left out while the UI hides private apps
  manualMerge?: boolean; // its owner merges the pull requests on GitHub himself
  tags?: string[]; // the only tags its tickets may carry
  agentInstructions?: string; // what its owner tells every agent on its tickets
}

export interface DemoSession {
  name: string;
  app: string;
  branch: string | null;
  live?: 'busy' | 'waiting' | 'shell' | 'idle'; // running right now, as Claude Code reports it
  listening?: true; // its `stripbay claim` runs: it hears the owner on its open tickets
  setup?: AgentLaunch; // the model and effort a running session thinks with
  context?: number; // the tokens its context held before the steps its transcript tells, when it worked long
  stoppedOn?: string; // the API error its last turn ended on: it sits there until it is resumed
  woken?: true; // busy since a notification woke it up a moment ago, after a rest: nothing done yet
  background?: DemoCommand; // what it left running in the background a minute after its last entry, still running
  says?: string; // the last words it wrote in its conversation, since its last entry: where it is now
}

export interface DemoCommand {
  command: string;
  description: string;
}

export type Step =
  | { do: 'claim'; by: string }
  | { do: 'status'; status: TicketStatus; by?: string; note?: string }
  | { do: 'pr'; url: string; by: string }
  // Ends the last request still open, the user when `by` is absent, with his verdict when it is of a denied call.
  | { do: 'handle'; by?: string; note?: string; verdict?: RequestVerdict }
  // Auto mode refused the session that command, and a language model explained it to the owner.
  | { do: 'denied'; by: string; command: string; reason: string; explanation: CallExplanation }
  // What Stripbay read on a pull request and journals by itself: "PR #12: conflict with its base branch".
  | { do: 'news'; title: string; url: string }
  // The owner sets the ticket in review or blocked aside, waiting on someone else.
  | { do: 'wait'; reason: string }
  // The owner asks the agent of the ticket a side question, and a copy of its session answered.
  | { do: 'aside'; question: string; answer: string }
  // What a language model concluded of the ticket once closed. "{summary}" in it is the id of its last summary.
  | { do: 'conclude'; content: ConclusionContent }
  | {
      do: 'log';
      kind: Exclude<EventKind, 'system' | 'aside'>;
      title: string;
      body?: string;
      by?: string; // session key, the user when absent
      files?: [AssetName, string][];
      links?: [string, string][];
    };

export interface DemoTicket {
  app: string;
  title: string;
  type: TicketType;
  priority: Priority;
  body?: string;
  tags?: string[];
  status?: TicketStatus;
  createdBy?: string; // session key when an agent created it
  ageHours: number; // created this long ago
  lastMinutesAgo: number; // the last step happened this long ago
  steps: Step[];
}

export const DEMO_APPS: DemoApp[] = [
  {
    key: 'storm',
    name: 'STORM',
    prefix: 'STORM',
    color: '#5468ff',
    manualMerge: true,
    tags: ['ios', 'android', 'charts', 'export', 'crash', 'profile', 'widget'],
  },
  {
    key: 'brickwise',
    name: 'Brickwise',
    prefix: 'BRICK',
    color: '#14a3b8',
    tags: ['energy', 'dashboard', 'email', 'database', 'import', 'tenants'],
    agentInstructions:
      'Run `bun run check` before each commit.\n' +
      'Never write to the production database: use the staging one for migrations.\n' +
      'Emails go through the Postmark sandbox, never to real tenants.\n' +
      'You may deploy to staging with `bun run deploy:staging`, and restart the staging API with `pm2 restart api`.',
  },
  {
    key: 'luck',
    name: 'Luck',
    prefix: 'LUCK',
    color: '#d4a017',
    tags: ['stats', 'seo', 'dates'],
    private: true,
  },
  {
    key: 'deckbook',
    name: 'Deckbook',
    prefix: 'DECK',
    color: '#e05d8a',
    tags: ['scanner', 'ocr', 'prices', 'charts', 'currency', 'export'],
    private: true,
  },
  {
    key: 'craftly',
    name: 'Craftly',
    prefix: 'CRAFT',
    color: '#8f6ae8',
    tags: ['checkout', 'profile'],
  },
  { key: 'stripbay', name: 'Stripbay', prefix: 'BAY', color: '#64748b' },
];

export const DEMO_SESSIONS: Record<string, DemoSession> = {
  'storm-chart': {
    name: 'storm-chart-flicker',
    app: 'storm',
    branch: 'fix/mood-chart-flicker',
    live: 'shell',
    setup: { model: 'claude-opus-5-5', effort: 'xhigh' },
    context: 210_000,
    listening: true,
    background: { command: 'bunx expo start --port 8081', description: 'Serve the Expo preview of the fix' },
  },
  'storm-export': { name: 'storm-pdf-export', app: 'storm', branch: 'feat/pdf-export' },
  'storm-android': {
    name: 'storm - android 15 crash at launch after 2.4.0',
    app: 'storm',
    branch: 'fix/android-15-crash-expo-notifications',
    live: 'busy',
    setup: { model: 'claude-fable-5-2', effort: 'high' },
    context: 330_000,
    listening: true,
    says: 'The permission flow passes on the emulator, granted and denied. The preview build for QA waits for your go: meanwhile I run the same flow on a real Pixel 8.',
  },
  'storm-sdk': { name: 'storm-sdk-54', app: 'storm', branch: 'chore/expo-sdk-54' },
  'storm-widget': {
    name: 'storm - widget quote stuck on yesterday',
    app: 'storm',
    branch: 'fix/widget-daily-quote',
    live: 'idle',
    setup: { model: 'claude-fable-5-2', effort: 'high' },
    context: 590_000,
    stoppedOn: 'Please run /login · API Error: 403 Attention Required! | Cloudflare',
  },
  'brick-energy-1': { name: 'brick-energy', app: 'brickwise', branch: 'feat/energy-dashboard' },
  'brick-energy-2': { name: 'brick-energy-tests', app: 'brickwise', branch: 'feat/energy-dashboard' },
  'brick-mail': {
    name: 'brick-duplicate-mails',
    app: 'brickwise',
    branch: 'fix/duplicate-notifications',
    live: 'idle',
    setup: { model: 'claude-opus-5-5', effort: 'high' },
    context: 95_000,
    listening: true,
  },
  'brick-uuid': {
    name: 'brick-uuid-migration',
    app: 'brickwise',
    branch: 'chore/tenant-uuids',
    live: 'shell',
    setup: { model: 'claude-sonnet-5-5', effort: 'medium' },
    context: 120_000,
    listening: true,
    stoppedOn:
      'API Error: 529 Overloaded. This is a server-side issue, usually temporary — try again in a moment. If it persists, check https://status.claude.com.',
  },
  'brick-dates': { name: 'brick-dates', app: 'brickwise', branch: 'fix/lease-dates' },
  'luck-dates': { name: 'luck-draw-dates', app: 'luck', branch: 'fix/draw-dates' },
  'luck-stats': {
    name: 'luck-stats',
    app: 'luck',
    branch: 'feat/frequencies',
    live: 'busy',
    setup: { model: 'claude-haiku-5-5', effort: 'low' },
    woken: true,
    says: 'The grid wraps to 7 columns under 480 px, checked on an iPhone SE. Next: the last date each number came out, in the detail on hover.',
  },
  'deck-scan': { name: 'deckbook-holo', app: 'deckbook', branch: 'fix/holo-glare' },
  'deck-export': { name: 'deckbook-export', app: 'deckbook', branch: 'feat/collection-export' },
  'card-prices': { name: 'deckbook-price-history', app: 'deckbook', branch: 'feat/price-history' },
  'craft-checkout': {
    name: 'craftly-checkout',
    app: 'craftly',
    branch: 'fix/shipping-quote',
    live: 'waiting',
    setup: { model: 'claude-opus-5-5', effort: 'max' },
    context: 420_000,
    says: 'Found it: the debounce of the address form cancels the quote request in flight. The fix is in, I need the dev server restarted to check it.',
  },
  'craft-deps': { name: 'craftly-deps', app: 'craftly', branch: 'chore/laravel-12' },
  'art-gallery': { name: 'craftly-gallery', app: 'craftly', branch: 'feat/profile-gallery' },
  scout: { name: 'idea-scout', app: 'stripbay', branch: null },
};

// Running sessions not attached to any ticket.
export const UNTRACKED_SESSIONS = [
  { sessionId: 'b7d1c2e0-41f6-4c37-9a51-1f1e6b0f7a01', name: 'deckbook-perf', dir: 'deckbook', status: 'busy' },
  { sessionId: 'c3a9e5d4-8b2f-4e61-a0c7-5d2b9e8f1a02', name: null, dir: 'luck', status: 'idle' },
  { sessionId: 'd4b0f6e5-9c3a-4f72-b1d8-6e3c0f9a2b03', name: 'storm-onboarding-copy', dir: 'storm', status: 'busy' },
  { sessionId: 'e5c1a7f6-ad4b-4083-82e9-7f4d1a0b3c04', name: 'dotfiles', dir: 'dotfiles', status: 'idle' },
  { sessionId: 'f6d2b8a7-be5c-4194-93fa-8a5e2b1c4d05', name: 'craftly-seo-audit', dir: 'craftly', status: 'busy' },
  { sessionId: 'a7e3c9b8-cf6d-42a5-a40b-9b6f3c2d5e06', name: null, dir: 'blog', status: 'idle' },
  {
    sessionId: 'b8f4dac9-d07e-43b6-b51c-ac704d3e6f07',
    name: 'brick-invoices-export',
    dir: 'brickwise',
    status: 'idle',
  },
  { sessionId: 'c905ebda-e18f-44c7-862d-bd815e4f7a08', name: 'scratch', dir: 'scratch', status: 'idle' },
];

export function projectDir(app: string): string {
  return join(homedir(), 'Dev', app);
}

const claim = (by: string): Step => ({ do: 'claim', by });
const status = (value: TicketStatus, note?: string): Step => ({ do: 'status', status: value, note });
const comment = (title: string, body?: string): Step => ({ do: 'log', kind: 'comment', title, body });
const wait = (reason: string): Step => ({ do: 'wait', reason });
const conclude = (content: ConclusionContent): Step => ({ do: 'conclude', content });

export const DEMO_TICKETS: DemoTicket[] = [
  {
    app: 'storm',
    title: 'The mood chart flickers when switching tabs on iPhone',
    type: 'bug',
    priority: 'high',
    tags: ['ios', 'charts'],
    body: 'On the Mood screen, switching from Week to Month makes the chart flicker: it doubles for a fraction of a second. Mostly visible on iPhone 13 and later (120 Hz).\n\n**Done when**: the tab switch is clean, with no flash, on iOS and Android.',
    ageHours: 52,
    lastMinutesAgo: 95,
    steps: [
      claim('storm-chart'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-chart',
        title: 'Reproduced on iPhone 13 in a Release build',
        files: [['storm-chart-before.png', 'Before: the chart doubles during the transition']],
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'storm-chart',
        title: 'The tab transition replays the entry animation on every re-render',
        body: 'The `TabView` remounts `MoodChart` on each tab switch, and Reanimated restarts `withTiming` from 0.',
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'storm-chart',
        title: 'No entry animation once the chart has been shown',
        body: 'Simpler than remembering where the animation was. It still plays the first time the screen shows.',
      },
      {
        do: 'log',
        kind: 'solution',
        by: 'storm-chart',
        title: 'The chart keeps its points from one tab to the next',
        body: '`useMemo` on the points and an `isFirstMount` ref. 14 lines changed.',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-chart',
        title: 'Checked on iPhone 13, iPhone SE (3rd gen.) and Pixel 7',
        files: [
          ['chart-fix.mp4', 'Week to Month, after the fix'],
          ['chart-fix.gif', 'The same as a gif'],
        ],
      },
      { do: 'pr', url: 'https://github.com/storm-app/storm/pull/214', by: 'storm-chart' },
      {
        do: 'log',
        kind: 'summary',
        by: 'storm-chart',
        title: 'The mood chart no longer flickers when switching tabs',
        body: '**What changes**: the entry animation only plays the first time, tab switches are instant.\n\n**Verified**:\n- iPhone 13 and iPhone SE in a Release build\n- Pixel 7 on Android 15\n- component tests: 12/12\n\n**Risk**: low, `MoodChart` is only used on the Mood screen.',
        files: [
          ['storm-chart-after.png', 'After: a single line, no flash'],
          ['storm-chart-before.png', 'Before, to compare'],
        ],
        links: [['https://github.com/storm-app/storm/pull/214', 'PR #214']],
      },
      {
        do: 'aside',
        question: 'Did you check it with Reduce Motion turned on?',
        answer:
          'Not on a device. From the code, that path cannot flicker: `MoodChart` reads `useReducedMotion()` before it starts `withTiming`, and skips the entry animation altogether when it is on.\n\nThe 12 component tests run with it off. Checking it on the iPhone 13 takes a few minutes: tell the agent on the ticket if you want it done.',
      },
    ],
  },
  {
    app: 'storm',
    title: 'Export the journal to PDF',
    type: 'feature',
    priority: 'normal',
    tags: ['export'],
    body: 'Export the whole journal (or a period) to PDF from Settings, to print it or archive it.',
    ageHours: 30,
    lastMinutesAgo: 38,
    steps: [
      claim('storm-export'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-export',
        title: 'PDF generated with expo-print: 412 entries in 6 s on iPhone 13',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'storm-export',
        title: 'With full size photos, the PDF weighs 80 MB',
        body: 'Mail refuses attachments over 20 MB, and the iOS preview takes 40 s to open.',
      },
      {
        do: 'log',
        kind: 'question',
        by: 'storm-export',
        title: 'Should the PDF export include the photos?',
        body: 'Three options:\n1. thumbnails (about 8 MB for a year)\n2. no photos at all\n3. a choice on the export screen, thumbnails by default\n\nI would go with 3.',
        files: [['storm-export.png', 'The export screen with option 3']],
      },
    ],
  },
  {
    app: 'storm',
    title: 'Crash at launch on Android 15 after the 2.4.0 update',
    type: 'bug',
    priority: 'urgent',
    tags: ['android', 'crash'],
    body: 'Crashlytics: 312 crashes in 24 h, all on Android 15. `java.lang.NoSuchMethodError` at startup.',
    ageHours: 5,
    lastMinutesAgo: 4,
    steps: [
      claim('storm-android'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-android',
        title: 'Crash reproduced on a Pixel 8 emulator running Android 15',
      },
      {
        do: 'denied',
        by: 'storm-android',
        command:
          'TOKEN=$(gcloud auth print-access-token) && ' +
          'curl -fsS -H "Authorization: Bearer $TOKEN" "https://firebasecrashlytics.googleapis.com/v1beta1/projects/storm-prod/apps/android/issues?filter=os_version:15" | ' +
          "jq '.issues[:20]' > /tmp/crashes-android-15.json",
        reason: '[Production Reads]',
        explanation: {
          summary: 'Fetches the first 20 Android 15 crashes from Crashlytics, in production',
          purpose: 'Read the full traces of the Android 15 crashes, to confirm they all come from expo-notifications.',
          risk: 'Uses the Google account of this Mac to read production data from Crashlytics. Nothing is changed there.',
          steps: [
            {
              code: 'TOKEN=$(gcloud auth print-access-token)',
              does: 'Asks the Google account logged in on this Mac for a token',
            },
            {
              code: 'curl -fsS -H "Authorization: Bearer $TOKEN" "https://firebasecrashlytics.googleapis.com/v1beta1/projects/storm-prod/apps/android/issues?filter=os_version:15"',
              does: 'Reads the Android 15 crashes of the production project',
            },
            {
              code: "jq '.issues[:20]' > /tmp/crashes-android-15.json",
              does: 'Keeps the first 20 in a temporary file',
            },
          ],
        },
      },
      { do: 'handle', verdict: 'allowed' },
      {
        do: 'log',
        kind: 'problem',
        by: 'storm-android',
        title: 'expo-notifications 0.29 calls an API removed in Android 15',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-android',
        title: 'Moved to expo-notifications 0.31, testing the permission flow',
      },
      comment('As soon as it is fixed, send a preview build to QA: they are waiting to validate 2.4.1 before tonight.'),
      {
        do: 'denied',
        by: 'storm-android',
        command: [
          'set -euo pipefail',
          'eas build --profile preview --platform android \\',
          '  --non-interactive \\',
          '  --no-wait',
          'eas update --branch preview \\',
          '  --message "expo-notifications 0.31"',
          "cat > qa.json <<'EOF'",
          '{',
          '  "build": "preview",',
          '  "ticket": "notifications",',
          '  "checks": [',
          '    "permission prompt on first launch",',
          '    "permission denied, then granted in settings",',
          '    "notification received app closed"',
          '  ]',
          '}',
          'EOF',
          'curl -fsS -X POST https://hooks.storm.app/qa \\',
          '  -H "content-type: application/json" \\',
          '  -d @qa.json',
        ].join('\n'),
        reason: '[Real-World Transactions]',
        explanation: {
          summary: 'Starts an Android preview build on EAS, publishes the update and tells QA',
          purpose: 'Check on a real phone that the notification permission flow works with expo-notifications 0.31.',
          risk: 'Uses one build of the EAS quota. The update goes out to every tester of the preview branch, and the webhook sends a message to QA.',
          steps: [
            {
              code: 'eas build --profile preview --platform android --non-interactive --no-wait',
              does: "Starts an Android build on Expo's servers, without waiting for it to finish",
            },
            {
              code: 'eas update --branch preview --message "expo-notifications 0.31"',
              does: 'Publishes the current JavaScript to the testers of the preview branch',
            },
            {
              code: 'curl -fsS -X POST https://hooks.storm.app/qa -d @qa.json',
              does: 'Calls the QA webhook to announce the build',
            },
          ],
        },
      },
    ],
  },
  {
    app: 'storm',
    title: 'Evening reminder based on the usual writing time',
    type: 'idea',
    priority: 'low',
    status: 'backlog',
    body: 'Rather than a fixed time, offer the reminder 30 min before the time the user usually writes.',
    ageHours: 240,
    lastMinutesAgo: 240 * 60,
    steps: [],
  },
  {
    app: 'storm',
    title: 'Upgrade to Expo SDK 54',
    type: 'chore',
    priority: 'normal',
    ageHours: 170,
    lastMinutesAgo: 120 * 60,
    steps: [
      claim('storm-sdk'),
      { do: 'log', kind: 'progress', by: 'storm-sdk', title: 'SDK 54 installed, 3 native dependencies updated' },
      { do: 'log', kind: 'problem', by: 'storm-sdk', title: 'react-native-svg 15 breaks the profile gradients' },
      { do: 'log', kind: 'solution', by: 'storm-sdk', title: "Gradients go through Expo's `LinearGradient`" },
      { do: 'pr', url: 'https://github.com/storm-app/storm/pull/209', by: 'storm-sdk' },
      {
        do: 'log',
        kind: 'summary',
        by: 'storm-sdk',
        title: 'Expo SDK 54 in place, iOS and Android builds green',
        body: 'Tested on the 4 main screens. Bundle size: -6%.',
      },
      status('done'),
      conclude({
        outcome: 'STORM runs on Expo SDK 54, with iOS and Android builds green and a bundle 6% lighter',
        changes: [
          'Expo SDK 54 installed, with 3 native dependencies updated {summary}',
          "Profile gradients drawn by Expo's `LinearGradient`, since `react-native-svg` 15 broke them",
          'The 4 main screens tested on both platforms {summary}',
        ],
        effects: [
          { state: 'done', text: '#209 merged' },
          { state: 'done', text: 'iOS and Android builds green on the merged commit {summary}' },
          { state: 'not_done', text: 'Nothing tells a build went to TestFlight or to the Play internal track' },
        ],
        left: ['Send a build to the testers before the next release: no device beyond the simulators ran it'],
      }),
    ],
  },
  {
    app: 'storm',
    title: 'Streaks: show the longest streak on the profile screen',
    type: 'feature',
    priority: 'high',
    tags: ['profile'],
    body: 'Next to the current streak, show the longest one ever, with its dates.',
    ageHours: 20,
    lastMinutesAgo: 18 * 60,
    steps: [comment('Use the same card style as the current streak, not a new component.')],
  },
  {
    app: 'storm',
    title: "iOS widget: the quote of the day is still yesterday's",
    type: 'bug',
    priority: 'normal',
    tags: ['ios', 'widget'],
    body: "The home screen widget still shows yesterday's quote in the morning, until the app is opened.",
    ageHours: 3,
    lastMinutesAgo: 41,
    steps: [
      claim('storm-widget'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-widget',
        title: 'Reproduced: the widget timeline plans no entry after midnight',
      },
    ],
  },
  {
    app: 'brickwise',
    title: 'Energy dashboard: monthly consumption per building with anomaly detection',
    type: 'feature',
    priority: 'high',
    tags: ['energy', 'dashboard'],
    body: 'Property managers want one page that shows, for the selected month, the consumption and estimated cost of each building, and flags the buildings that consume abnormally.\n\nData comes from the three meter providers already imported every night.',
    ageHours: 150,
    lastMinutesAgo: 70,
    steps: [
      claim('brick-energy-1'),
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'Mapped the meter readings: one table per provider, 3 providers',
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'brick-energy-1',
        title: 'Normalise readings in a daily_consumption view instead of copying data',
        body: 'No new nightly job to maintain, and the view stays in sync with the imports.',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'daily_consumption returns 10 220 building-days in 180 ms',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'brick-energy-1',
        title: 'Provider B sends cumulative index values, not daily deltas',
      },
      {
        do: 'log',
        kind: 'solution',
        by: 'brick-energy-1',
        title: 'Indexes become deltas with a window function, meter resets detected when the index drops',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'First draft: totals, cost estimate and one bar per building',
        files: [['brick-dashboard.png', 'First draft of the dashboard']],
      },
      {
        do: 'log',
        kind: 'question',
        by: 'brick-energy-1',
        title: 'Should the cost use the contract price or the regulated tariff?',
        body: 'Contract prices exist for 12 of the 14 buildings.',
      },
      comment(
        'The contract price, it is in the contracts table.',
        'The regulated tariff is only for the two buildings without a contract.',
      ),
      status('todo'),
      claim('brick-energy-1'),
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'Cost uses the contract price, regulated tariff as fallback',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'brick-energy-1',
        title: 'Two buildings showed a cost of 0 € (no contract row)',
      },
      {
        do: 'log',
        kind: 'solution',
        by: 'brick-energy-1',
        title: 'Fallback to the regulated tariff, flagged in the tooltip',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'Compared three anomaly detection methods on two years of data',
        body: 'Full comparison in the report.',
        files: [['anomaly-report.html', 'Anomaly detection: three methods compared']],
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'brick-energy-1',
        title: 'Rolling 28 day z-score, threshold 3.5',
        body: '- catches 87 % of the annotated anomalies\n- explainable to managers: "4 times the usual spread"\n- runs in the existing SQL, no Python dependency',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'Anomaly band drawn on the building chart',
        files: [['brick-anomaly.png', 'Rue Pasteur 12, the boiler stayed in winter mode']],
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'brick-energy-1',
        title: 'The z-score flags every Monday for office buildings',
      },
      {
        do: 'log',
        kind: 'solution',
        by: 'brick-energy-1',
        title: 'Each day is compared with the same weekday of the previous 4 weeks',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-1',
        title: 'False positives down from 6.2 to 1.4 per month on the annotated set',
      },
      comment('Great. Add a CSV export of the displayed month, the managers ask for it.'),
      { do: 'log', kind: 'progress', by: 'brick-energy-1', title: 'CSV export of the displayed month' },
      { do: 'log', kind: 'problem', by: 'brick-energy-1', title: 'Accents are broken when Excel opens the CSV' },
      {
        do: 'log',
        kind: 'solution',
        by: 'brick-energy-1',
        title: 'The CSV starts with a UTF-8 BOM, Excel shows « Résidence Iris » correctly',
      },
      claim('brick-energy-2'),
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-2',
        title: 'Read the timeline and the branch, resuming with the end-to-end tests',
      },
      { do: 'log', kind: 'progress', by: 'brick-energy-2', title: 'End-to-end tests: 14 scenarios, all green' },
      {
        do: 'log',
        kind: 'problem',
        by: 'brick-energy-2',
        title: 'The chart takes 2.4 s to render for a 14 building portfolio',
      },
      {
        do: 'log',
        kind: 'solution',
        by: 'brick-energy-2',
        title: 'Monthly aggregation on the server: payload from 1.8 MB to 46 KB, render in 220 ms',
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'brick-energy-2',
        title: 'Kept Chart.js rather than moving to ECharts',
        body: 'ECharts rendered 40 ms faster, not worth a second chart library.',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-energy-2',
        title: 'Checked dark mode and the 1280 px layout of the office laptops',
      },
      { do: 'pr', url: 'https://github.com/brickwise/app/pull/1187', by: 'brick-energy-2' },
      { do: 'pr', url: 'https://github.com/brickwise/app/pull/1191', by: 'brick-energy-2' },
      {
        do: 'log',
        kind: 'summary',
        by: 'brick-energy-2',
        title: 'Energy dashboard ready: consumption, cost and anomalies per building',
        body: '**For managers**: one page per month with the consumption and cost of each building, anomalies highlighted, CSV export.\n\n**Verified**: 14 end-to-end scenarios, 2 years of real data, dark mode, 1280 px.\n\n**Left out**: slow drifts over several weeks are not detected (see the report), a trend indicator could cover them later.',
        files: [
          ['brick-dashboard.png', 'Dashboard, October 2026'],
          ['brick-anomaly.png', 'Anomaly detail'],
        ],
        links: [['https://github.com/brickwise/app/pull/1187', 'PR #1187']],
      },
    ],
  },
  {
    app: 'brickwise',
    title: 'Tenants receive duplicate maintenance notifications by email',
    type: 'bug',
    priority: 'high',
    tags: ['email'],
    ageHours: 26,
    lastMinutesAgo: 12,
    steps: [
      claim('brick-mail'),
      { do: 'log', kind: 'progress', by: 'brick-mail', title: 'Found 312 duplicates in the mail log over 30 days' },
      {
        do: 'log',
        kind: 'problem',
        by: 'brick-mail',
        title: 'The queue worker retries on timeout even when the SMTP server accepted the mail',
      },
      {
        do: 'log',
        kind: 'question',
        by: 'brick-mail',
        title: 'Dedupe on the server, or fix the retry logic in the worker?',
        body: 'An idempotency key per notification is safer (covers every cause) and takes half a day. Fixing the retry only covers this cause but is a one line change.',
      },
    ],
  },
  {
    app: 'brickwise',
    title: 'Migrate the tenants table to UUID primary keys',
    type: 'chore',
    priority: 'normal',
    tags: ['database'],
    ageHours: 8,
    lastMinutesAgo: 22,
    steps: [
      claim('brick-uuid'),
      {
        do: 'log',
        kind: 'progress',
        by: 'brick-uuid',
        title: 'Migration script written, dry run on a copy of production: 38 s',
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'brick-uuid',
        title: 'The old integer ids stay in a legacy_id column for 3 months',
        body: 'Two partner integrations still send integer ids.',
      },
      {
        do: 'log',
        kind: 'request',
        by: 'brick-uuid',
        title: 'Read access to the staging database, to time the migration on real volumes',
        body: 'My sandbox has no route to `staging-db`. The dry run on the anonymised copy goes on meanwhile.',
      },
      { do: 'handle', by: 'brick-uuid', note: 'Allowed in the session: the migration takes 41 s on staging.' },
    ],
  },
  {
    app: 'brickwise',
    title: 'Bulk import of tenants from a CSV',
    type: 'feature',
    priority: 'normal',
    tags: ['import', 'tenants'],
    ageHours: 60,
    lastMinutesAgo: 50 * 60,
    body: [
      'Managers enter tenants one by one today. They want to import the file exported from their previous software.',
      '',
      '## Expected format',
      '',
      '| Column | Required | Example |',
      '| --- | --- | --- |',
      '| `unit` | yes | B-204 |',
      '| `name` | yes | Martin |',
      '| `email` | no | c.martin@example.com |',
      '| `move_in` | yes | 2024-09-01 |',
      '',
      '## Example',
      '',
      '```csv',
      'unit;name;email;move_in',
      'B-204;Martin;c.martin@example.com;2024-09-01',
      'B-205;Nguyen;;2023-03-15',
      '```',
      '',
      '## What is expected',
      '',
      '- [x] Detect the separator (`;` or `,`) automatically',
      '- [ ] Preview the first 20 rows before importing',
      '- [ ] Error report row by row, without blocking the valid rows',
      '- [ ] Idempotent import: running the same file again creates no duplicates',
      '',
      '> Careful: some exports hold dates written `01/09/2024`.',
      '',
      'See also the [documentation of the previous software](https://example.com/docs/export).',
    ].join('\n'),
    steps: [comment('The sample file of the property manager is in the drive, Imports folder.')],
  },
  {
    app: 'brickwise',
    title: 'Lease end dates shift by one day for tenants in overseas territories',
    type: 'bug',
    priority: 'low',
    ageHours: 300,
    lastMinutesAgo: 200 * 60,
    steps: [
      claim('brick-dates'),
      {
        do: 'log',
        kind: 'problem',
        by: 'brick-dates',
        title: 'Dates are stored at midnight UTC, displayed in Europe/Paris',
      },
      { do: 'log', kind: 'solution', by: 'brick-dates', title: 'Lease dates become plain dates (no time, no zone)' },
      { do: 'pr', url: 'https://github.com/brickwise/app/pull/1175', by: 'brick-dates' },
      { do: 'log', kind: 'summary', by: 'brick-dates', title: 'Lease dates no longer shift, whatever the time zone' },
      status('done'),
    ],
  },
  {
    app: 'luck',
    title: 'Draw dates shown one day early after midnight',
    type: 'bug',
    priority: 'normal',
    tags: ['dates'],
    body: 'Opened after midnight, the page of a draw shows the date of the day before.',
    ageHours: 290,
    lastMinutesAgo: 250 * 60,
    steps: [
      claim('luck-dates'),
      {
        do: 'log',
        kind: 'problem',
        by: 'luck-dates',
        title: 'Draw dates are parsed as UTC, then shown in the time zone of the browser',
      },
      { do: 'log', kind: 'solution', by: 'luck-dates', title: 'Draw dates are plain dates, formatted without a zone' },
      {
        do: 'log',
        kind: 'summary',
        by: 'luck-dates',
        title: 'Draw dates read the same at any hour, in any time zone',
        body: 'Checked at 00:30 in Paris and in Honolulu. Deployed to production, the 2 400 draw pages regenerated.',
      },
      status('done'),
    ],
  },
  {
    app: 'luck',
    title: 'Statistics page: how often each number came out since 2019',
    type: 'feature',
    priority: 'normal',
    tags: ['stats', 'seo'],
    body: 'A grid of the 49 numbers, colored by how often they came out, with the detail on hover.',
    ageHours: 6,
    lastMinutesAgo: 9,
    steps: [
      claim('luck-stats'),
      { do: 'log', kind: 'progress', by: 'luck-stats', title: 'Imported the 1,012 draws since 2019' },
      {
        do: 'log',
        kind: 'progress',
        by: 'luck-stats',
        title: 'Frequency grid displayed, the detail on hover is left',
        files: [['luck-stats.png', 'Grid of the 49 numbers']],
      },
      {
        do: 'log',
        kind: 'summary',
        by: 'luck-stats',
        title: 'The statistics page shows how often each of the 49 numbers came out since 2019',
        body: 'The grid goes from pale to dark with the frequency, and the detail on hover gives the count and the share of the draws.\n\n**Verified**: counts checked against the official archive for 2019 and 2024.',
      },
      comment(
        'Nice, the colors read well. Two things before I approve: on my phone the grid overflows the screen, and I would like the detail to say when each number last came out.',
      ),
      status('doing'),
      claim('luck-stats'),
      { do: 'log', kind: 'progress', by: 'luck-stats', title: 'The grid wraps to 7 columns on a narrow screen' },
    ],
  },
  {
    app: 'luck',
    title: 'Saturday results show up a day late',
    type: 'bug',
    priority: 'high',
    tags: ['dates'],
    body: 'Reported by 3 users: the Saturday evening draw shows up dated Sunday. Probably the time zone of the server (UTC).',
    ageHours: 14,
    lastMinutesAgo: 14 * 60,
    steps: [],
  },
  {
    app: 'luck',
    title: 'Simulator: "what if I had played the same numbers for 10 years?"',
    type: 'idea',
    priority: 'normal',
    status: 'backlog',
    createdBy: 'scout',
    ageHours: 90,
    lastMinutesAgo: 90 * 60,
    steps: [],
  },
  {
    app: 'luck',
    title: 'Replace Moment.js with date-fns',
    type: 'chore',
    priority: 'low',
    ageHours: 400,
    lastMinutesAgo: 310 * 60,
    steps: [
      comment('No longer needed: we move to Temporal with the redesign.'),
      status('dropped', 'Replaced by the migration to Temporal'),
    ],
  },
  {
    app: 'deckbook',
    title: 'Scanner misreads holo cards under warm light',
    type: 'bug',
    priority: 'urgent',
    tags: ['scanner', 'ocr'],
    body: 'Several users report wrong prices for holo cards. All photos were taken indoors in the evening.',
    ageHours: 20,
    lastMinutesAgo: 26,
    steps: [
      claim('deck-scan'),
      {
        do: 'log',
        kind: 'progress',
        by: 'deck-scan',
        title: 'Reproduced with 6 holo cards under a 2700 K lamp: 4 misreads',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'deck-scan',
        title: 'Glare on the holo foil hides the card number, OCR falls back to the artwork match',
        files: [['card-scanner.png', 'Charizard ex read as Charmander, confidence 41 %']],
      },
      {
        do: 'log',
        kind: 'question',
        by: 'deck-scan',
        title: 'Can we ask the user to tilt the card when confidence is below 60 %?',
        body: 'It adds a step for about 1 scan in 10, and avoids wrong prices. The alternative is a software glare filter: 2 to 3 days of work, uncertain result.',
      },
    ],
  },
  {
    app: 'deckbook',
    title:
      'Price history chart: show the 30, 90 and 365 day trends with the lowest and highest sale, and let the user switch the currency between EUR, USD and GBP without reloading the collection',
    type: 'feature',
    priority: 'normal',
    tags: ['prices', 'charts', 'currency'],
    ageHours: 120,
    lastMinutesAgo: 100 * 60,
    steps: [
      claim('card-prices'),
      {
        do: 'log',
        kind: 'progress',
        by: 'card-prices',
        title: 'Daily lowest and highest sale stored per card, backfilled over 365 days',
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'card-prices',
        title: 'Currencies convert on the device from one EUR series, with the rate of each day',
        body: 'Three series per card would triple the sync. The rates of a year weigh 9 kB.',
      },
      {
        do: 'log',
        kind: 'summary',
        by: 'card-prices',
        title: 'Price history shows 30, 90 and 365 days, and switches currency without a reload',
        body: 'The lowest and highest sale are marked on the curve. Switching between EUR, USD and GBP redraws in 40 ms.',
      },
      wait('A review of the pull request by the mobile team'),
    ],
  },
  {
    app: 'deckbook',
    title: 'Collection export to CSV and JSON',
    type: 'feature',
    priority: 'high',
    tags: ['export'],
    ageHours: 40,
    lastMinutesAgo: 160,
    steps: [
      claim('deck-export'),
      {
        do: 'log',
        kind: 'progress',
        by: 'deck-export',
        title: 'Export endpoint streams the collection, 5 000 cards in 0.8 s',
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'deck-export',
        title: 'Prices are exported in EUR with 2 decimals, whatever the display currency',
      },
      { do: 'pr', url: 'https://github.com/deckbook/app/pull/88', by: 'deck-export' },
      {
        do: 'log',
        kind: 'summary',
        by: 'deck-export',
        title: 'Collections export to CSV and JSON from the settings screen',
        body: 'Sample export attached. Columns follow the import format, so an export can be re-imported.',
        files: [['export.csv', 'Sample export, 4 cards']],
      },
      comment(
        'It works, but in Excel in French the prices come with a dot instead of a comma, so it reads them as text and they cannot be summed.',
        'Use the separator that goes with the language of the phone. And while you are at it, add the purchase date of each card: collectors ask for it all the time to follow the value of their collection. Just the date, not the time.',
      ),
      status('doing'),
      claim('deck-export'),
      { do: 'news', title: 'PR #88: conflict with its base branch', url: 'https://github.com/deckbook/app/pull/88' },
      {
        do: 'log',
        kind: 'comment',
        by: 'deck-scan',
        title: 'Heads-up from the holo glare fix: each card now has a `scan_confidence` (0 to 1).',
        body: 'Worth exporting: collectors could spot the prices read from a doubtful scan.',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'deck-export',
        title: 'Rebased on main, the conflict in the card columns solved',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'deck-export',
        title: 'The CSV follows the phone language: semicolons and decimal commas in French',
      },
      {
        do: 'log',
        kind: 'summary',
        by: 'deck-export',
        title: 'The CSV opens right in Excel in every language, with purchase date and scan confidence',
        body: '- **Separators**: semicolon and decimal comma when the phone is in French or German, comma and dot otherwise.\n- **New columns**: `purchased_on` (date only) and `scan_confidence`.\n\n**Verified**: opened in Excel FR and EN, sums work. Re-import of an export still passes.',
        files: [['export.csv', 'Sample export, 4 cards']],
      },
    ],
  },
  {
    app: 'deckbook',
    title: 'Scan a whole binder page at once',
    type: 'idea',
    priority: 'low',
    status: 'backlog',
    ageHours: 500,
    lastMinutesAgo: 500 * 60,
    steps: [],
  },
  {
    app: 'craftly',
    title: 'Checkout: the shipping cost disappears when the address changes',
    type: 'bug',
    priority: 'normal',
    tags: ['checkout'],
    ageHours: 28,
    lastMinutesAgo: 190,
    steps: [
      claim('craft-checkout'),
      {
        do: 'log',
        kind: 'progress',
        by: 'craft-checkout',
        title: 'Reproduced: changing the postcode clears the shipping line',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'craft-checkout',
        title: "The shipping quote request is cancelled by the address form's debounce",
        files: [['craft-checkout.png', 'Shipping line empty after editing the postcode']],
      },
      { do: 'pr', url: 'https://github.com/craftly/web/pull/92', by: 'craft-checkout' },
    ],
  },
  {
    app: 'craftly',
    title: 'Artisan profile: gallery of past work with drag and drop reordering',
    type: 'feature',
    priority: 'normal',
    tags: ['profile'],
    body: 'Artisans want to show their past work on their profile: up to 30 photos, in the order they choose.',
    ageHours: 190,
    lastMinutesAgo: 125 * 60,
    steps: [
      claim('art-gallery'),
      {
        do: 'log',
        kind: 'progress',
        by: 'art-gallery',
        title: 'Gallery grid on the profile, photos resized to 1600 px on upload',
      },
      {
        do: 'log',
        kind: 'question',
        by: 'art-gallery',
        title: 'Reorder by drag and drop only, or with arrows too for keyboards?',
        body: 'Drag and drop alone takes a day less, and leaves out keyboard and screen reader users.',
      },
      comment('Both: arrows first, they are the ones that must work. Drag and drop on top if it is cheap.'),
      status('todo'),
      claim('art-gallery'),
      {
        do: 'log',
        kind: 'progress',
        by: 'art-gallery',
        title: 'Arrows reorder the photos, the new order is announced to screen readers',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'art-gallery',
        title: 'Drag and drop fights the page scroll on Android Chrome',
        body: 'A long press starts both the drag and the context menu of the image.',
      },
      {
        do: 'log',
        kind: 'question',
        by: 'art-gallery',
        title: 'Ship with arrows only on phones, or add a drag handle on each photo?',
        body: 'A handle fixes Android and costs a column of 44 px on every photo. Arrows only: nothing more to build, and the grid stays clean.',
      },
      wait('Three artisans try both on their phones this week'),
    ],
  },
  {
    app: 'craftly',
    title: 'Upgrade the API to Laravel 12',
    type: 'chore',
    priority: 'normal',
    ageHours: 220,
    lastMinutesAgo: 190 * 60,
    steps: [
      claim('craft-deps'),
      { do: 'log', kind: 'progress', by: 'craft-deps', title: 'Laravel 12 installed, 2 deprecated helpers replaced' },
      { do: 'pr', url: 'https://github.com/craftly/api/pull/88', by: 'craft-deps' },
      { do: 'log', kind: 'summary', by: 'craft-deps', title: 'API on Laravel 12, test suite green (418 tests)' },
      status('done'),
    ],
  },
  {
    app: 'stripbay',
    title: 'Keyboard shortcuts cheat sheet in the UI',
    type: 'feature',
    priority: 'normal',
    ageHours: 10,
    lastMinutesAgo: 10 * 60,
    steps: [],
  },
  {
    app: 'stripbay',
    title: 'Notify on macOS when a ticket gets blocked',
    type: 'idea',
    priority: 'normal',
    status: 'backlog',
    ageHours: 33,
    lastMinutesAgo: 33 * 60,
    steps: [],
  },
  {
    app: 'stripbay',
    title: '`stripbay list` misaligns columns when an app prefix is long',
    type: 'bug',
    priority: 'low',
    ageHours: 4,
    lastMinutesAgo: 4 * 60,
    steps: [],
  },
];
