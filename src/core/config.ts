import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from './errors';

export const DEFAULT_PORT = 7878;

export function stripbayHome(): string {
  return process.env.STRIPBAY_HOME || defaultHome();
}

// The owner's own Stripbay home: another one is a demo, a preview or a test, which keeps to itself.
export function defaultHome(): string {
  return join(homedir(), '.stripbay');
}

// Where the server of this Stripbay answers: the CLI, the app and the server itself all ask here.
export function stripbayPort(): number {
  return askedPort() ?? homePort(stripbayHome());
}

// $STRIPBAY_PORT: the port a demo, a preview or a test asks for. Null when none is asked.
export function askedPort(): number | null {
  return validPort(process.env.STRIPBAY_PORT);
}

// The port of a home: 7878, or the one its server took at its last start because another program had 7878.
export function homePort(home: string): number {
  return movedPort(home) ?? DEFAULT_PORT;
}

// The port the server of a home took in the place of 7878, null on 7878.
export function movedPort(home: string): number | null {
  const file = portFile(home);
  return existsSync(file) ? validPort(readFileSync(file, 'utf8')) : null;
}

// Writes in the home where its server starts, for the CLI and the app to find it. On 7878, nothing is written.
export function setHomePort(home: string, port: number): void {
  if (port === DEFAULT_PORT) rmSync(portFile(home), { force: true });
  else writeFileSync(portFile(home), `${port}\n`);
}

export function portFile(home: string): string {
  return join(home, 'port');
}

// Where Claude Code keeps its live session files. CLAUDE_CONFIG_DIR is Claude Code's own override.
export function claudeSessionsDir(): string {
  return join(claudeConfigDir(), 'sessions');
}

// Where Claude Code keeps the transcripts of its sessions, one folder per working directory.
export function claudeProjectsDir(): string {
  return join(claudeConfigDir(), 'projects');
}

// Where Claude Code finds the skills of the owner: the stripbay skill tells agents how to work with Stripbay.
export function claudeSkillsDir(): string {
  return join(claudeConfigDir(), 'skills');
}

// Where Claude Code keeps what it knows of each folder, whether its owner trusts it included.
export function claudeStateFile(): string {
  return join(process.env.CLAUDE_CONFIG_DIR || homedir(), '.claude.json');
}

// Where Stripbay.app links the stripbay command agents call by name: where the installer of Claude Code puts claude.
export function commandLink(): string {
  return join(homedir(), '.local', 'bin', 'stripbay');
}

// The value of `NAME=value` in a .env file, without its quotes. Null when the file or the line is missing, or the
// value empty.
export function envFileValue(path: string, name: string): string | null {
  return envFileEntry(path, name) || null;
}

// Like envFileValue, but an empty value stays '': a line written `NAME=` says something its absence does not.
export function envFileEntry(path: string, name: string): string | null {
  if (!existsSync(path)) return null;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = ENV_LINE.exec(line);
    if (match?.[1] === name) return (match[2] ?? '').replace(/^(["'])(.*)\1$/, '$2');
  }
  return null;
}

// Sets `NAME=value` in a .env file, in place of its line, or removes the line for null. The other lines stay as
// they are. A new file is readable by its owner only: it holds keys.
export function setEnvFileValue(path: string, name: string, value: string | null): void {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n') : [];
  const kept = lines.filter((line) => envLineName(line) !== name);
  while (kept.length && kept.at(-1) === '') kept.pop();
  if (value !== null) kept.push(`${name}=${value}`);
  writeFileSync(path, kept.length ? `${kept.join('\n')}\n` : '', { mode: 0o600 });
}

// The last characters of an API key kept in .env, all the browser sees of it. Null without a key.
export function apiKeyHint(key: string | null): string | null {
  return key?.slice(-HINT_LENGTH) ?? null;
}

// An API key goes in the .env file as it is: one word, nothing a quote or a comment could break.
export function checkedApiKey(key: string, service: string): string {
  const trimmed = key.trim();
  if (!/^[\w.-]+$/.test(trimmed))
    throw new StripbayError('invalid', `This does not look like an API key from ${service}`);
  return trimmed;
}

const HINT_LENGTH = 4;
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

function validPort(text: string | undefined): number | null {
  const port = Number(text?.trim() || NaN);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
}

function envLineName(line: string): string | undefined {
  return ENV_LINE.exec(line)?.[1];
}

function claudeConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
}
