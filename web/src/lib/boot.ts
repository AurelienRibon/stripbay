import { DEFAULT_PAGE_BOOT, type PageBoot } from '../../../src/core/ui-settings-rules';

// What the server says of the owner's settings before the page draws: /api/boot.js, the script in the head of
// index.html, leaves it on the window. The defaults when that script did not run.
export const boot: PageBoot = window.stripbayBoot ?? DEFAULT_PAGE_BOOT;

declare global {
  interface Window {
    stripbayBoot?: PageBoot;
  }
}
