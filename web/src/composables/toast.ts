import { ref } from 'vue';

export interface Toast {
  id: number;
  message: string;
  tone: 'error' | 'info';
  to?: string; // the page the toast opens when clicked
}

const TOAST_MS = 5000;

export const toasts = ref<Toast[]>([]);
let nextId = 1;

export function showToast(message: string, tone: Toast['tone'] = 'info', to?: string): void {
  const id = nextId++;
  toasts.value = [...toasts.value, { id, message, tone, to }];
  setTimeout(() => dismissToast(id), TOAST_MS);
}

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter((toast) => toast.id !== id);
}

// Runs a write; a failure becomes an error toast and resolves to null, so callers only handle success.
export async function attempt<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error), 'error');
    return null;
  }
}
