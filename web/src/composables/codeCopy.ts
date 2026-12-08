import { h, onBeforeUnmount, onMounted, render, watch, type Ref, type WatchSource } from 'vue';
import CopyButton from '../components/CopyButton.vue';
import { blockCode } from '../lib/code-blocks';

// A copy button at the top right of each code block rendered under `root` (lib/code-blocks.ts). The blocks come
// from v-html, out of reach of a template: each button is mounted into its block by hand, and a new `content`
// unmounts them with the blocks it replaces.
export function useCodeCopy(root: Readonly<Ref<HTMLElement | undefined>>, content: WatchSource): void {
  let blocks: HTMLElement[] = [];

  onMounted(mountButtons);
  watch(content, remountButtons, { flush: 'post' });
  onBeforeUnmount(unmountButtons);

  function mountButtons(): void {
    blocks = [...(root.value?.querySelectorAll<HTMLElement>('.code-block') ?? [])];
    for (const block of blocks) {
      const code = blockCode(block.querySelector('pre')?.textContent ?? '');
      render(h(CopyButton, { text: code, class: 'code-copy' }), block);
    }
  }

  function unmountButtons(): void {
    for (const block of blocks) render(null, block);
    blocks = [];
  }

  function remountButtons(): void {
    unmountButtons();
    mountButtons();
  }
}
