import { homedir } from 'node:os';
import { join } from 'node:path';
import type {
  AgentLaunch,
  CallExplanation,
  EventKind,
  Priority,
  RequestVerdict,
  TicketStatus,
  TicketType,
} from '../../src/core/types';
import type { AssetName } from './assets';

// The demo content: six apps, their agent sessions and 26 tickets told as a sequence of steps.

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
  | {
      do: 'log';
      kind: Exclude<EventKind, 'system'>;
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
  'brick-mail': { name: 'brick-duplicate-mails', app: 'brickwise', branch: 'fix/duplicate-notifications' },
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
  'luck-stats': {
    name: 'luck-stats',
    app: 'luck',
    branch: 'feat/frequences',
    live: 'busy',
    setup: { model: 'claude-haiku-5-5', effort: 'low' },
    woken: true,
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

export const DEMO_TICKETS: DemoTicket[] = [
  {
    app: 'storm',
    title: "Le graphique d'humeur clignote au changement d'onglet sur iPhone",
    type: 'bug',
    priority: 'high',
    tags: ['ios', 'charts'],
    body: "Sur l'écran Humeur, passer de « Semaine » à « Mois » fait clignoter le graphique : il se dédouble une fraction de seconde. Visible surtout sur iPhone 13 et plus récents (120 Hz).\n\n**Fini quand** : le changement d'onglet est net, sans flash, sur iOS et Android.",
    ageHours: 52,
    lastMinutesAgo: 95,
    steps: [
      claim('storm-chart'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-chart',
        title: 'Reproduit sur iPhone 13 en build Release',
        files: [['storm-chart-before.png', 'Avant : le graphique se dédouble pendant la transition']],
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'storm-chart',
        title: "La transition d'onglet rejoue l'animation d'entrée à chaque re-render",
        body: "Le `TabView` remonte `MoodChart` à chaque changement d'onglet, et Reanimated relance `withTiming` depuis 0.",
      },
      {
        do: 'log',
        kind: 'decision',
        by: 'storm-chart',
        title: "Plus d'animation d'entrée quand le graphique a déjà été affiché",
        body: "Plus simple que de mémoriser la position de l'animation. L'animation reste au premier affichage de l'écran.",
      },
      {
        do: 'log',
        kind: 'solution',
        by: 'storm-chart',
        title: 'Le graphique garde ses points entre deux onglets',
        body: '`useMemo` sur les points et un `isFirstMount` en ref. 14 lignes changées.',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-chart',
        title: 'Vérifié sur iPhone 13, iPhone SE (3e gén.) et Pixel 7',
        files: [
          ['chart-fix.mp4', 'Passage Semaine vers Mois, après le correctif'],
          ['chart-fix.gif', 'La même chose en gif'],
        ],
      },
      { do: 'pr', url: 'https://github.com/storm-app/storm/pull/214', by: 'storm-chart' },
      {
        do: 'log',
        kind: 'summary',
        by: 'storm-chart',
        title: "Le graphique d'humeur ne clignote plus au changement d'onglet",
        body: "**Ce qui change** : l'animation d'entrée ne joue qu'au premier affichage, les changements d'onglet sont instantanés.\n\n**Vérifié** :\n- iPhone 13 et iPhone SE en build Release\n- Pixel 7 sous Android 15\n- tests du composant : 12/12\n\n**Risque** : faible, `MoodChart` n'est utilisé que sur l'écran Humeur.",
        files: [
          ['storm-chart-after.png', 'Après : un seul tracé, pas de flash'],
          ['storm-chart-before.png', 'Avant, pour comparer'],
        ],
        links: [['https://github.com/storm-app/storm/pull/214', 'PR #214']],
      },
    ],
  },
  {
    app: 'storm',
    title: 'Export du journal en PDF',
    type: 'feature',
    priority: 'normal',
    tags: ['export'],
    body: "Pouvoir exporter tout le journal (ou une période) en PDF depuis Réglages, pour l'imprimer ou l'archiver.",
    ageHours: 30,
    lastMinutesAgo: 38,
    steps: [
      claim('storm-export'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-export',
        title: 'Génération du PDF avec expo-print : 412 entrées en 6 s sur iPhone 13',
      },
      {
        do: 'log',
        kind: 'problem',
        by: 'storm-export',
        title: 'Avec les photos en pleine taille, le PDF fait 80 Mo',
        body: "Mail refuse la pièce jointe au-delà de 20 Mo, et l'aperçu iOS met 40 s à s'ouvrir.",
      },
      {
        do: 'log',
        kind: 'question',
        by: 'storm-export',
        title: "Faut-il inclure les photos dans l'export PDF ?",
        body: "Trois options :\n1. miniatures (environ 8 Mo pour un an)\n2. pas de photos du tout\n3. au choix dans l'écran d'export, miniatures par défaut\n\nJe pencherais pour la 3.",
        files: [['storm-export.png', "L'écran d'export avec l'option 3"]],
      },
    ],
  },
  {
    app: 'storm',
    title: 'Crash au lancement sur Android 15 après la mise à jour 2.4.0',
    type: 'bug',
    priority: 'urgent',
    tags: ['android', 'crash'],
    body: 'Crashlytics : 312 crashs en 24 h, tous sur Android 15. `java.lang.NoSuchMethodError` au démarrage.',
    ageHours: 5,
    lastMinutesAgo: 4,
    steps: [
      claim('storm-android'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-android',
        title: 'Crash reproduit sur un émulateur Pixel 8 sous Android 15',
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
          summary: 'Récupère les 20 premiers crashs Android 15 de Crashlytics, en production',
          purpose:
            "Lire les traces complètes des crashs Android 15, pour confirmer qu'ils viennent tous d'expo-notifications.",
          risk: "Utilise le compte Google du poste pour lire les données de production de Crashlytics. Rien n'y est modifié.",
          steps: [
            {
              code: 'TOKEN=$(gcloud auth print-access-token)',
              does: 'Demande un jeton au compte Google connecté sur le poste',
            },
            {
              code: 'curl -fsS -H "Authorization: Bearer $TOKEN" "https://firebasecrashlytics.googleapis.com/v1beta1/projects/storm-prod/apps/android/issues?filter=os_version:15"',
              does: "Lit les crashs d'Android 15 du projet de production",
            },
            {
              code: "jq '.issues[:20]' > /tmp/crashes-android-15.json",
              does: 'Garde les 20 premiers dans un fichier temporaire',
            },
          ],
        },
      },
      { do: 'handle', verdict: 'allowed' },
      {
        do: 'log',
        kind: 'problem',
        by: 'storm-android',
        title: 'expo-notifications 0.29 appelle une API retirée dans Android 15',
      },
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-android',
        title: "Passage à expo-notifications 0.31, test du parcours d'autorisation en cours",
      },
      comment(
        "Dès que c'est corrigé, envoie un build de préversion à la QA : ils attendent pour valider la 2.4.1 avant ce soir.",
      ),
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
          summary: 'Lance un build Android de préversion sur EAS, publie la mise à jour et prévient la QA',
          purpose:
            "Vérifier sur un vrai téléphone que le parcours d'autorisation des notifications passe avec expo-notifications 0.31.",
          risk: 'Consomme un build du quota EAS. La mise à jour part chez tous les testeurs de la branche preview, et le webhook envoie un message à la QA.',
          steps: [
            {
              code: 'eas build --profile preview --platform android --non-interactive --no-wait',
              does: "Démarre un build Android sur les serveurs d'Expo, sans attendre sa fin",
            },
            {
              code: 'eas update --branch preview --message "expo-notifications 0.31"',
              does: 'Publie le JavaScript actuel aux testeurs de la branche preview',
            },
            {
              code: 'curl -fsS -X POST https://hooks.storm.app/qa -d @qa.json',
              does: 'Appelle le webhook de la QA pour annoncer le build',
            },
          ],
        },
      },
    ],
  },
  {
    app: 'storm',
    title: "Rappel du soir basé sur l'heure habituelle d'écriture",
    type: 'idea',
    priority: 'low',
    status: 'backlog',
    body: "Plutôt qu'une heure fixe, proposer le rappel 30 min avant l'heure à laquelle l'utilisateur écrit d'habitude.",
    ageHours: 240,
    lastMinutesAgo: 240 * 60,
    steps: [],
  },
  {
    app: 'storm',
    title: 'Mettre à jour Expo SDK 54',
    type: 'chore',
    priority: 'normal',
    ageHours: 170,
    lastMinutesAgo: 120 * 60,
    steps: [
      claim('storm-sdk'),
      { do: 'log', kind: 'progress', by: 'storm-sdk', title: 'SDK 54 installé, 3 dépendances natives mises à jour' },
      { do: 'log', kind: 'problem', by: 'storm-sdk', title: 'react-native-svg 15 casse les dégradés du profil' },
      { do: 'log', kind: 'solution', by: 'storm-sdk', title: "Les dégradés passent par `LinearGradient` d'Expo" },
      { do: 'pr', url: 'https://github.com/storm-app/storm/pull/209', by: 'storm-sdk' },
      {
        do: 'log',
        kind: 'summary',
        by: 'storm-sdk',
        title: 'Expo SDK 54 en place, builds iOS et Android verts',
        body: 'Testé sur les 4 écrans principaux. Taille du bundle : -6 %.',
      },
      status('done'),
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
    title: 'Widget iOS : la citation du jour reste celle de la veille',
    type: 'bug',
    priority: 'normal',
    tags: ['ios', 'widget'],
    body: "Le widget de l'écran d'accueil affiche encore la citation d'hier le matin, jusqu'à ce qu'on ouvre l'app.",
    ageHours: 3,
    lastMinutesAgo: 41,
    steps: [
      claim('storm-widget'),
      {
        do: 'log',
        kind: 'progress',
        by: 'storm-widget',
        title: 'Reproduit : la timeline du widget ne prévoit aucune entrée après minuit',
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
        'Prix du contrat, il est dans la table contracts.',
        "Le tarif réglementé ne sert qu'aux deux résidences sans contrat.",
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
        files: [['anomaly-report.html', "Détection d'anomalies : trois méthodes comparées"]],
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
      comment('Super. Ajoute un export CSV du mois affiché, les gestionnaires le demandent.'),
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
    title: 'Import en masse des locataires depuis un CSV',
    type: 'feature',
    priority: 'normal',
    tags: ['import', 'tenants'],
    ageHours: 60,
    lastMinutesAgo: 50 * 60,
    body: [
      "Les gestionnaires saisissent aujourd'hui les locataires un par un. Ils veulent importer le fichier exporté de leur ancien logiciel.",
      '',
      '## Format attendu',
      '',
      '| Colonne | Obligatoire | Exemple |',
      '| --- | --- | --- |',
      '| `lot` | oui | B-204 |',
      '| `nom` | oui | Martin |',
      '| `email` | non | c.martin@example.fr |',
      '| `entree` | oui | 2024-09-01 |',
      '',
      '## Exemple',
      '',
      '```csv',
      'lot;nom;email;entree',
      'B-204;Martin;c.martin@example.fr;2024-09-01',
      'B-205;Nguyen;;2023-03-15',
      '```',
      '',
      '## Ce qui est attendu',
      '',
      '- [x] Détecter le séparateur (`;` ou `,`) automatiquement',
      '- [ ] Prévisualiser les 20 premières lignes avant import',
      "- [ ] Rapport d'erreurs ligne par ligne, sans bloquer les lignes valides",
      '- [ ] Import idempotent : relancer le même fichier ne crée pas de doublons',
      '',
      '> Attention : certains exports contiennent des dates au format `01/09/2024`.',
      '',
      "Voir aussi la [documentation de l'ancien logiciel](https://example.com/docs/export).",
    ].join('\n'),
    steps: [comment("Le fichier d'exemple du syndic Foncia est dans le drive, dossier Imports.")],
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
    title: 'Page statistiques : fréquence de sortie de chaque numéro depuis 2019',
    type: 'feature',
    priority: 'normal',
    tags: ['stats', 'seo'],
    body: 'Une grille des 49 numéros, colorée selon leur fréquence de sortie, avec le détail au survol.',
    ageHours: 6,
    lastMinutesAgo: 9,
    steps: [
      claim('luck-stats'),
      { do: 'log', kind: 'progress', by: 'luck-stats', title: 'Import des 1 012 tirages depuis 2019 terminé' },
      {
        do: 'log',
        kind: 'progress',
        by: 'luck-stats',
        title: 'Grille de fréquence affichée, reste le détail au survol',
        files: [['luck-stats.png', 'Grille des 49 numéros']],
      },
    ],
  },
  {
    app: 'luck',
    title: 'Les résultats du samedi s’affichent avec un jour de décalage',
    type: 'bug',
    priority: 'high',
    tags: ['dates'],
    body: 'Signalé par 3 utilisateurs : le tirage du samedi soir apparaît daté du dimanche. Probablement le fuseau horaire du serveur (UTC).',
    ageHours: 14,
    lastMinutesAgo: 14 * 60,
    steps: [],
  },
  {
    app: 'luck',
    title: 'Simulateur : « et si j’avais joué les mêmes numéros depuis 10 ans ? »',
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
    title: 'Remplacer Moment.js par date-fns',
    type: 'chore',
    priority: 'low',
    ageHours: 400,
    lastMinutesAgo: 310 * 60,
    steps: [
      comment('Plus nécessaire : on passe à Temporal avec la refonte.'),
      status('dropped', 'Remplacé par la migration vers Temporal'),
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
        "Ça marche, mais dans Excel en français les prix arrivent avec un point au lieu d'une virgule, donc il les lit comme du texte et on ne peut pas faire de somme.",
        "Mets le séparateur qui va avec la langue du téléphone. Et tant que tu y es, ajoute la date d'achat de chaque carte : les collectionneurs la demandent tout le temps pour suivre la valeur de leur collection. Juste la date, pas l'heure.",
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
