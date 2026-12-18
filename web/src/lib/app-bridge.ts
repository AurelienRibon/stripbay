import type { Router } from 'vue-router';

// What Stripbay.app's window lets its pages ask of the app (window.swift, AppBridge): what a page cannot do itself.
// Null in a browser, and in the window of an app older than the bridge.
export interface AppBridge {
  postMessage(message: 'checkForUpdates'): void;
}

declare global {
  interface Window {
    webkit?: { messageHandlers?: { stripbay?: AppBridge } };
    stripbayOpen?: (url: string) => boolean;
  }
}

export function appBridge(): AppBridge | null {
  return window.webkit?.messageHandlers?.stripbay ?? null;
}

// What the window asks of its page: `stripbayOpen(<url of the server>)` opens that page as a link of the page does (a
// click on a notification, `stripbay open`). The page stays loaded, a ticket comes in with its motion, Back and
// Escape return where the owner was. True: the page takes it, the window loads the URL otherwise.
export function answerTheApp(router: Router): void {
  window.stripbayOpen = (url) => {
    const { pathname, search, hash } = new URL(url);
    void inSight().then(() => router.push(pathname + search + hash));
    return true;
  };
}

const SIGHT_WAIT_MS = 1000;

// The window comes to the front as it asks: a page still hidden would cut to the next one, which would then build
// itself under the owner's eyes, below the picture of the previous one. A window that stays out of sight gets the
// cut, nobody sees it.
function inSight(): Promise<void> {
  if (!document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const shown = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', shown);
      resolve();
    };
    document.addEventListener('visibilitychange', shown);
    setTimeout(() => {
      document.removeEventListener('visibilitychange', shown);
      resolve();
    }, SIGHT_WAIT_MS);
  });
}
