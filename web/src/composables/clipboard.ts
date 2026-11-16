import { showToast } from './toast';

// Copies `text`, resolving to whether it worked: a refusal from the browser becomes an error toast.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    showToast('Could not copy: the browser refused clipboard access.', 'error');
    return false;
  }
}
