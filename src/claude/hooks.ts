import { z } from 'zod';
import type { Denial, ToolCall } from '../core/denied';

// The hooks Stripbay gives the Claude Code sessions it launches, in auto mode: Claude Code posts to the server each
// tool call before it runs, and each call auto mode refused. The server makes a request of a refused call, and
// lets through the calls the owner allowed (core/denied.ts). A server that does not answer changes nothing: auto
// mode decides alone, as without hooks.

export const BEFORE_CALL_PATH = '/api/hooks/before-call';
export const DENIED_CALL_PATH = '/api/hooks/denied-call';

const TIMEOUT_S = 5;

// The hooks of a session, as settings of Claude Code: they reach the Stripbay server at `serverUrl`.
export function hookSettings(serverUrl: string): { hooks: Record<string, HookGroup[]> } {
  const post = (path: string): HookGroup[] => [
    { hooks: [{ type: 'http', url: `${serverUrl}${path}`, timeout: TIMEOUT_S }] },
  ];
  return { hooks: { PreToolUse: post(BEFORE_CALL_PATH), PermissionDenied: post(DENIED_CALL_PATH) } };
}

interface HookGroup {
  hooks: { type: 'http'; url: string; timeout: number }[];
}

// The answer to a PreToolUse hook that lets the call run, without auto mode judging it.
export function allowCall(): AllowedCall {
  const reason = 'Allowed by the owner in Stripbay';
  return {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: reason },
  };
}

export interface AllowedCall {
  hookSpecificOutput: { hookEventName: 'PreToolUse'; permissionDecision: 'allow'; permissionDecisionReason: string };
}

// What Claude Code posts to a PreToolUse hook. Null for anything else.
export function parseToolCall(body: unknown): ToolCall | null {
  const call = CallInput.safeParse(body);
  return call.success ? toolCall(call.data) : null;
}

// What Claude Code posts to a PermissionDenied hook. Null for anything else.
export function parseDenial(body: unknown): Denial | null {
  const denial = DenialInput.safeParse(body);
  return denial.success ? { ...toolCall(denial.data), reason: denial.data.reason ?? '' } : null;
}

const CallInput = z.object({
  session_id: z.string().min(1),
  tool_name: z.string().min(1),
  tool_input: z.record(z.string(), z.unknown()),
});
const DenialInput = CallInput.extend({ reason: z.string().optional() });

function toolCall(input: z.infer<typeof CallInput>): ToolCall {
  return { sessionId: input.session_id, tool: input.tool_name, input: input.tool_input };
}
