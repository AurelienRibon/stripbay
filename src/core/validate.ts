import { DocketError } from './errors';

export function parseEnum<T extends string>(value: string, allowed: readonly T[], label: string): T {
  const normalized = value.trim().toLowerCase();
  const found = allowed.find((candidate) => candidate === normalized);
  if (found === undefined) {
    throw new DocketError('invalid', `Invalid ${label} "${value}", expected one of: ${allowed.join(', ')}`);
  }
  return found;
}

export function requireText(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new DocketError('invalid', `${label} must not be empty`);
  return trimmed;
}

export function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === 'http:' || protocol === 'https:';
}

export function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseStringList(json: string): string[] {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
