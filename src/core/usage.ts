import type { ClaudeUsage } from './types';

// Reads how much of the owner's Claude plan is used. Null when the login has no plan limits (an API key), throws a
// StripbayError that says why it could not read them.
export type UsageReader = () => Promise<ClaudeUsage | null>;
