import type { Attachment, BytesAttachment } from '../core/artifacts';
import type { NewChatMessage } from '../core/chat';
import type { AgentCaller } from '../core/context';
import { StripbayError } from '../core/errors';
import { HELPER_EFFORTS } from '../core/helper-rules';
import type { NewEntry } from '../core/journal';
import type { LaunchCall } from '../core/launch';
import type { PeerWake } from '../core/resume';
import {
  AGENT_EFFORTS,
  AGENT_MODELS,
  CHAT_PAGES,
  EVENT_KINDS,
  PRIORITIES,
  TERMINAL_APPS,
  TICKET_STATUSES,
  TICKET_TYPES,
  VOICE_MODELS,
  VOICE_PROVIDERS,
  type AgentLaunch,
  type AppPatch,
  type ChatView,
  type LoginPatch,
  type NewApp,
  type NewAside,
  type NewTicket,
  type TagEdit,
  type TerminalPatch,
  type TicketMove,
  type TicketPatch,
  type TicketSchedule,
  type VoicePatch,
  type VoiceProvider,
  type WaitingInput,
} from '../core/types';
import { isTint, tintPreset, type Tint, type TintSettings } from '../core/tint-rules';
import { THEMES, type UiSettings } from '../core/ui-settings-rules';
import { isRecord, parseEnum, parseStringList } from '../core/validate';

// Validates request bodies into the core input shapes.

type Fields = Record<string, unknown>;
type Form = Awaited<ReturnType<Request['formData']>>;

export function parseNewApp(body: unknown): NewApp {
  const fields = asFields(body);
  return {
    key: text(fields, 'key'),
    name: text(fields, 'name'),
    prefix: text(fields, 'prefix'),
    color: optText(fields, 'color'),
    paths: optList(fields, 'paths'),
    private: optBoolean(fields, 'private'),
    manualMerge: optBoolean(fields, 'manualMerge'),
    tags: optList(fields, 'tags'),
    agentInstructions: optText(fields, 'agentInstructions'),
  };
}

export function parseAppPatch(body: unknown): AppPatch {
  const fields = asFields(body);
  return {
    key: optText(fields, 'key'),
    prefix: optText(fields, 'prefix'),
    name: optText(fields, 'name'),
    color: optText(fields, 'color'),
    paths: optList(fields, 'paths'),
    private: optBoolean(fields, 'private'),
    manualMerge: optBoolean(fields, 'manualMerge'),
    tags: optTagEdits(fields, 'tags'),
    agentInstructions: optText(fields, 'agentInstructions'),
  };
}

export function parseNewTicket(body: unknown): NewTicket {
  const fields = asFields(body);
  return {
    app: text(fields, 'app'),
    title: text(fields, 'title'),
    type: optEnum(fields, 'type', TICKET_TYPES),
    priority: optEnum(fields, 'priority', PRIORITIES),
    status: optEnum(fields, 'status', TICKET_STATUSES),
    body: optText(fields, 'body'),
    tags: optList(fields, 'tags'),
    agent: fields.agent === undefined ? undefined : parseAgentLaunch(fields.agent),
  };
}

export function parseTicketPatch(body: unknown): TicketPatch {
  const fields = asFields(body);
  return {
    title: optText(fields, 'title'),
    body: optText(fields, 'body'),
    type: optEnum(fields, 'type', TICKET_TYPES),
    priority: optEnum(fields, 'priority', PRIORITIES),
    status: optEnum(fields, 'status', TICKET_STATUSES),
    approve: optBoolean(fields, 'approve'),
    leavePrsOpen: optBoolean(fields, 'leavePrsOpen'),
    tags: optList(fields, 'tags'),
    branch: optNullableText(fields, 'branch'),
  };
}

export function parseTicketMove(body: unknown): TicketMove {
  return { app: text(asFields(body), 'app') };
}

export function parseAgentLaunch(body: unknown): AgentLaunch {
  const fields = asFields(body);
  return {
    model: parseEnum(text(fields, 'model'), AGENT_MODELS, 'model'),
    effort: parseEnum(text(fields, 'effort'), AGENT_EFFORTS, 'effort'),
  };
}

// The model and the effort of a helper: among the efforts a short answer is offered.
export function parseHelperSetup(body: unknown): AgentLaunch {
  const fields = asFields(body);
  return {
    model: parseEnum(text(fields, 'model'), AGENT_MODELS, 'model'),
    effort: parseEnum(text(fields, 'effort'), HELPER_EFFORTS, 'effort'),
  };
}

// The agent, with the session that asks for it as `stripbay` reads it (readCaller): none when the owner does.
export function parseLaunchCall(body: unknown): LaunchCall {
  const by = asFields(body).by;
  const agent = parseAgentLaunch(body);
  return by === undefined ? agent : { ...agent, by: parseAgentCaller(by) };
}

// The time comes from the browser as an instant: the owner picked it in his own zone.
export function parseTicketSchedule(body: unknown): TicketSchedule {
  const fields = asFields(body);
  const startAt = text(fields, 'startAt');
  if (Number.isNaN(Date.parse(startAt))) throw new StripbayError('invalid', `"${startAt}" is not a time`);
  return { startAt: new Date(startAt).toISOString(), agent: parseAgentLaunch(fields.agent) };
}

export function parseWaiting(body: unknown): WaitingInput {
  return { reason: text(asFields(body), 'reason') };
}

// `{ comment, by }`: the comment, and the session that wrote it as `stripbay` reads it (readCaller).
export function parsePeerWake(body: unknown): PeerWake {
  const fields = asFields(body);
  const comment = fields.comment;
  if (typeof comment !== 'number' || !Number.isInteger(comment))
    throw new StripbayError('invalid', 'Missing "comment"');
  return { comment, by: parseAgentCaller(fields.by) };
}

// `{ title }`: the name the owner gives a pin, empty or null to give it back its own.
export function parsePinTitle(body: unknown): string {
  const fields = asFields(body);
  return fields.title === null ? '' : text(fields, 'title');
}

export function parseAgentPresets(body: unknown): AgentLaunch[] {
  if (!Array.isArray(body)) throw new StripbayError('invalid', 'Expected a list of presets');
  return body.map(parseAgentLaunch);
}

export function parseVoicePatch(body: unknown): VoicePatch {
  const fields = asFields(body);
  return {
    model: optEnum(fields, 'model', VOICE_MODELS),
    apiKeys: optVoiceKeys(fields, 'apiKeys'),
    keywords: optList(fields, 'keywords'),
  };
}

export function parseTerminalPatch(body: unknown): TerminalPatch {
  return { chosen: parseEnum(text(asFields(body), 'chosen'), TERMINAL_APPS, 'chosen') };
}

// `{ preset, custom }`: the key of a preset or null for the custom tint, and that tint or null when there is none.
export function parseTintSettings(body: unknown): TintSettings {
  const fields = asFields(body);
  const custom = fields.custom === null ? null : parseTint(fields.custom);
  if (fields.preset === null) {
    if (!custom) throw new StripbayError('invalid', 'A custom tint is shown: expected one in "custom"');
    return { preset: null, custom };
  }
  const preset = tintPreset(text(fields, 'preset'));
  if (!preset) throw new StripbayError('invalid', `"${fields.preset}" is not a preset`);
  return { preset: preset.key, custom };
}

function parseTint(body: unknown): Tint {
  const { hue, lightness, chroma } = asFields(body);
  if (typeof hue !== 'number' || typeof lightness !== 'number' || typeof chroma !== 'number') {
    throw new StripbayError('invalid', 'A tint is { hue, lightness, chroma }, three numbers');
  }
  const tint = { hue, lightness, chroma };
  if (!isTint(tint)) throw new StripbayError('invalid', 'This tint is out of range');
  return tint;
}

// The settings of the pages to change: the others stay.
export function parseUiSettingsPatch(body: unknown): Partial<UiSettings> {
  const fields = asFields(body);
  return {
    theme: optEnum(fields, 'theme', THEMES),
    hidePrivate: optBoolean(fields, 'hidePrivate'),
    agent: fields.agent === undefined ? undefined : parseAgentLaunch(fields.agent),
  };
}

export function parseLoginPatch(body: unknown): LoginPatch {
  const on = optBoolean(asFields(body), 'on');
  if (on === undefined) throw new StripbayError('invalid', 'Expected "on": true or false');
  return { on };
}

// Multipart with the recording in an `audio` file.
export async function parseRecording(req: Request): Promise<File> {
  const audio = isMultipart(req) ? (await readForm(req)).get('audio') : null;
  if (!(audio instanceof File) || !audio.size) throw new StripbayError('invalid', 'Expected a recording in "audio"');
  return audio;
}

// JSON, or multipart with the same object in a `ticket` JSON field plus `files`.
export async function parseNewTicketRequest(req: Request): Promise<{ ticket: NewTicket; attachments: Attachment[] }> {
  if (!isMultipart(req)) return { ticket: parseNewTicket(await req.json()), attachments: [] };
  const form = await readForm(req);
  const ticket = parseNewTicket(parseJson(formText(form, 'ticket') ?? '', 'ticket'));
  return { ticket, attachments: await uploadedFiles(form) };
}

// JSON `{ kind, title, body? }`, or multipart with the same fields plus `files` and a `captions` JSON array.
export async function parseNewEntry(req: Request): Promise<NewEntry> {
  if (!isMultipart(req)) {
    const fields = asFields(await req.json());
    return {
      kind: parseEnum(text(fields, 'kind'), EVENT_KINDS, 'kind'),
      title: text(fields, 'title'),
      body: optText(fields, 'body'),
    };
  }
  const form = await readForm(req);
  return {
    kind: parseEnum(formText(form, 'kind') ?? '', EVENT_KINDS, 'kind'),
    title: formText(form, 'title') ?? '',
    body: formText(form, 'body'),
    attachments: await uploadedFiles(form),
  };
}

// `{ title, body? }`: a side question, written as a comment is.
export function parseNewAside(body: unknown): NewAside {
  const fields = asFields(body);
  return { title: text(fields, 'title'), body: optText(fields, 'body') };
}

// Multipart: `text`, `selection`, the `view` as JSON when the owner sends what he looks at, and `files`.
export async function parseChatMessage(req: Request): Promise<NewChatMessage> {
  const form = await readForm(req);
  const view = formText(form, 'view');
  return {
    sessionId: formText(form, 'sessionId') || null,
    text: formText(form, 'text') ?? '',
    view: view === undefined ? null : parseChatView(parseJson(view, 'view')),
    selection: formText(form, 'selection') ?? '',
    files: (await uploadedFiles(form)).map(({ name, data }) => ({ name, data })),
  };
}

// `{ sessionId }`: the conversation of the chat to pick up again.
export function parseChatResume(body: unknown): string {
  return text(asFields(body), 'sessionId');
}

function parseChatView(body: unknown): ChatView {
  const fields = asFields(body);
  const page = parseEnum(text(fields, 'page'), CHAT_PAGES, 'page');
  if (page === 'ticket') return { page, ticketId: text(fields, 'ticketId') };
  if (page === 'app') return { page, app: text(fields, 'app') };
  return { page };
}

function isMultipart(req: Request): boolean {
  return req.headers.get('content-type')?.startsWith('multipart/form-data') ?? false;
}

async function readForm(req: Request): Promise<Form> {
  return req.formData().catch((error: unknown) => {
    throw new StripbayError('invalid', `Invalid form data: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function formText(form: Form, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === 'string' ? value : undefined;
}

// The `files` of a form, each with the caption at its index in the `captions` JSON array.
async function uploadedFiles(form: Form): Promise<BytesAttachment[]> {
  const captions = parseStringList(formText(form, 'captions') ?? '[]');
  const files = form.getAll('files').flatMap((value) => (typeof value === 'string' ? [] : [value]));
  return Promise.all(
    files.map(async (file, index): Promise<BytesAttachment> => ({
      type: 'bytes',
      name: file.name || 'file',
      data: new Uint8Array(await file.arrayBuffer()),
      caption: captions[index] ?? '',
    })),
  );
}

function parseJson(source: string, field: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    throw new StripbayError('invalid', `"${field}" must be JSON`);
  }
}

function asFields(body: unknown): Fields {
  if (!isRecord(body)) throw new StripbayError('invalid', 'Expected a JSON object');
  return body;
}

function text(fields: Fields, key: string): string {
  const value = optText(fields, key);
  if (value === undefined) throw new StripbayError('invalid', `Missing "${key}"`);
  return value;
}

function optText(fields: Fields, key: string): string | undefined {
  const value = fields[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new StripbayError('invalid', `"${key}" must be a string`);
  return value;
}

function optNullableText(fields: Fields, key: string): string | null | undefined {
  return fields[key] === null ? null : optText(fields, key);
}

function optBoolean(fields: Fields, key: string): boolean | undefined {
  const value = fields[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new StripbayError('invalid', `"${key}" must be true or false`);
  return value;
}

function optEnum<T extends string>(fields: Fields, key: string, allowed: readonly T[]): T | undefined {
  const value = optText(fields, key);
  return value === undefined ? undefined : parseEnum(value, allowed, key);
}

// { mistral?, openai? }: a key to set, or null to remove it.
function optVoiceKeys(fields: Fields, key: string): Partial<Record<VoiceProvider, string | null>> | undefined {
  if (fields[key] === undefined) return undefined;
  const given = asFields(fields[key]);
  const keys: Partial<Record<VoiceProvider, string | null>> = {};
  for (const provider of Object.keys(given)) {
    keys[parseEnum(provider, VOICE_PROVIDERS, 'provider')] = optNullableText(given, provider);
  }
  return keys;
}

// [{ name, from? }]
function optTagEdits(fields: Fields, key: string): TagEdit[] | undefined {
  const value = fields[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new StripbayError('invalid', `"${key}" must be an array of { name, from? }`);
  return value.map((item) => {
    const edit = asFields(item);
    return { name: text(edit, 'name'), from: optText(edit, 'from') };
  });
}

function optList(fields: Fields, key: string): string[] | undefined {
  const value = fields[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) {
    throw new StripbayError('invalid', `"${key}" must be an array of strings`);
  }
  return value;
}

function parseAgentCaller(body: unknown): AgentCaller {
  const fields = asFields(body);
  return {
    author: 'agent',
    sessionId: text(fields, 'sessionId'),
    cwd: text(fields, 'cwd'),
    branch: optNullableText(fields, 'branch') ?? null,
    name: optNullableText(fields, 'name') ?? null,
  };
}
