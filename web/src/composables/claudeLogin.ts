import { computed } from 'vue';
import { fetchClaudeLogin } from '../lib/api';
import { useResource } from './resource';

// Whether Claude Code is logged in, as the server follows it. Logged out, the banner at the top says so, and every
// control that hands something to Claude is greyed: the server would refuse it.
const login = useResource(fetchClaudeLogin);

export const loggedOut = computed(() => login.data.value === 'out');

// Why such a control cannot run, null when it can.
export const claudeBlocker = computed(() => (loggedOut.value ? LOGGED_OUT : null));

export const LOGGED_OUT = 'Claude Code is logged out: log in first.';
