import { homedir } from 'node:os';
import { z } from 'zod';
import { StripbayError } from '../core/errors';
import type { ClaudeUsage, UsageWindow } from '../core/types';
import type { UsageReader } from '../core/usage';
import { claudeBinary, claudeEnv } from './binary';

// Reads the usage of the owner's plan from Claude Code itself: a print session on stream-json answers the
// `get_usage` control request with the limits of its login, without a turn of the model, and keeps its token
// fresh on its own. The session loads no settings, hook, MCP server, tool or command: it only answers.
export function claudeUsageReader(): UsageReader {
  return async () => usageOf(await askUsage());
}

const TIMEOUT_MS = 30_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const FIVE_HOURS_MS = 5 * HOUR_MS;
const WEEK_MS = 7 * 24 * HOUR_MS;

const ARGS = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--setting-sources',
  '',
  '--strict-mcp-config',
  '--tools',
  '',
  '--disable-slash-commands',
];
const REQUEST = {
  type: 'control_request',
  request_id: 'usage',
  request: { subtype: 'get_usage', skip_behaviors: true },
};

// The parts of the answer Stripbay shows. A limit the plan does not have is null.
const Window = z.object({ utilization: z.number().nullable(), resets_at: z.string().nullable() });
const Answer = z.object({
  subscription_type: z.string().nullable(),
  rate_limits: z
    .object({
      five_hour: Window.nullish(),
      seven_day: Window.nullish(),
      model_scoped: z.array(Window.extend({ display_name: z.string() })).optional(),
    })
    .nullable(),
});
type Answer = z.infer<typeof Answer>;
type Window = z.infer<typeof Window>;

const ControlResponse = z.discriminatedUnion('subtype', [
  z.object({ subtype: z.literal('success'), response: Answer }),
  z.object({ subtype: z.literal('error'), error: z.string() }),
]);

async function askUsage(): Promise<Answer> {
  const child = Bun.spawn([claudeBinary(), ...ARGS], {
    cwd: homedir(),
    stdin: new Blob([`${JSON.stringify(REQUEST)}\n`]),
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: claudeEnv(),
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const answer = stdout
    .split('\n')
    .map(controlResponse)
    .find((response) => response !== null);
  if (!answer) {
    const said = firstLine(stderr) || firstLine(stdout) || `claude failed with code ${code}`;
    throw new StripbayError('failed', `Claude Code did not tell its usage: ${said}`, `${stdout}\n${stderr}`.trim());
  }
  if (answer.subtype === 'error')
    throw new StripbayError('failed', `Claude Code did not tell its usage: ${answer.error}`);
  return answer.response;
}

// The answer to the request, on its line of the output.
function controlResponse(line: string): z.infer<typeof ControlResponse> | null {
  if (!line.includes('"control_response"')) return null;
  return ControlResponse.parse(JSON.parse(line).response);
}

// The limits the plan has, as `/usage` lists them: the 5-hour window and the week when Claude Code reports them, then
// the weekly limits of single models. A limit nothing is known of is left out.
function usageOf(answer: Answer): ClaudeUsage | null {
  const limits = answer.rate_limits;
  if (!limits) return null;
  const windows = [
    usageWindow('5-hour', limits.five_hour, FIVE_HOURS_MS),
    usageWindow('Week', limits.seven_day, WEEK_MS),
    ...(limits.model_scoped ?? []).map((model) => usageWindow(model.display_name, model, WEEK_MS)),
  ];
  return { plan: answer.subscription_type, windows: windows.filter((window) => window !== null) };
}

function usageWindow(name: string, window: Window | null | undefined, lengthMs: number): UsageWindow | null {
  if (window?.utilization == null) return null;
  // To the minute: Claude Code gives the same reset a few milliseconds apart from one reading to the next.
  const resetsAt = window.resets_at ? new Date(Math.round(Date.parse(window.resets_at) / MINUTE_MS) * MINUTE_MS) : null;
  return {
    name,
    usedPercent: Math.min(100, Math.max(0, window.utilization)),
    startsAt: resetsAt && new Date(resetsAt.getTime() - lengthMs).toISOString(),
    resetsAt: resetsAt && resetsAt.toISOString(),
  };
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
