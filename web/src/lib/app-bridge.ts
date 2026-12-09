// What Stripbay.app's window lets its pages ask of the app (window.swift, AppBridge): what a page cannot do itself.
// Null in a browser, and in the window of an app older than the bridge.
export interface AppBridge {
  postMessage(message: 'checkForUpdates'): void;
}

declare global {
  interface Window {
    webkit?: { messageHandlers?: { stripbay?: AppBridge } };
  }
}

export function appBridge(): AppBridge | null {
  return window.webkit?.messageHandlers?.stripbay ?? null;
}
