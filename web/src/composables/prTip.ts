import { h } from 'vue';
import { parsePrUrl } from '../../../src/core/pr-rules';
import PrTip from '../components/PrTip.vue';
import type { TooltipContent } from './tooltip';

// The tooltip of a link that points to a pull request, for `v-tooltip`: what GitHub says of it, read as it shows.
// None for any other link.
export function prTipOf(href: string | null): TooltipContent | undefined {
  const url = href ? parsePrUrl(href)?.url : undefined;
  return url ? () => [h(PrTip, { url })] : undefined;
}
