import { computed, onBeforeUnmount, ref, watchEffect } from 'vue';
import { needsYouCount } from './apps';
import { visibleApps } from './privacy';

const page = ref('');

// The tab title: what needs the owner, then the page, so a background tab still tells him.
export const documentTitle = computed(() => {
  const waiting = visibleApps.value.reduce((sum, app) => sum + needsYouCount(app), 0);
  return [waiting ? `(${waiting})` : '', page.value, page.value ? '| Stripbay' : 'Stripbay'].filter(Boolean).join(' ');
});

export function usePageTitle(source: () => string): void {
  let mine = '';
  watchEffect(() => (page.value = mine = source()));
  onBeforeUnmount(() => {
    if (page.value === mine) page.value = '';
  });
}
