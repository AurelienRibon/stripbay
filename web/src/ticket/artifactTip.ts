import { Download, ExternalLink, Maximize2, Pin as PinIcon, PinOff } from 'lucide-vue-next';
import { h, type Component } from 'vue';
import { opensInTab } from '../../../src/core/artifact-rules';
import { parsePrUrl } from '../../../src/core/pr-rules';
import type { Artifact, Pin } from '../../../src/core/types';
import FinderIcon from '../components/FinderIcon.vue';
import { appOfTicketId } from '../composables/apps';
import { attempt } from '../composables/toast';
import type { TooltipContent } from '../composables/tooltip';
import { revealFile, type StoredFile } from '../lib/api';
import { askUnpin, pinToApp } from '../pins/pinning';
import ArtifactTip from './ArtifactTip.vue';
import { artifactFile, isMedia, pinFile } from './media';

// The tooltip of an artifact or a pin, for `v-tooltip.interactive`: what it is, then what can be done with it. Open
// it in Stripbay (an image, a video, a report) or in a new tab, download a file no tab shows, show its file in the
// Finder, then pin or unpin it, last: the bubble sits above the artifact, its last action is the nearest to the
// pointer. Built as it shows: an artifact pinned meanwhile offers to unpin.

export interface TipAction {
  icon: Component;
  label: string;
  run?: () => unknown; // a button, the bubble goes once it is done
  href?: string; // a link, opened in a new tab
  download?: string; // the link downloads, under this name
}

// `open` shows it in Stripbay, for what Stripbay shows: other files and links open from the tooltip itself.
export function artifactTip(artifact: Artifact, open?: () => void): TooltipContent {
  return () => [
    h(ArtifactTip, {
      title: artifact.caption || artifact.name,
      prUrl: prUrlOf(artifact),
      actions: [...openings(artifact, open), ...finder(artifactFile(artifact)), pinning(artifact)],
    }),
  ];
}

// A pin is on the page of its app already: it only unpins, which the page confirms.
export function pinTip(pin: Pin, open: () => void, unpin: () => void): TooltipContent {
  return () => [
    h(ArtifactTip, {
      title: pin.caption || pin.name,
      prUrl: prUrlOf(pin),
      actions: [...openings(pin, open), ...finder(pinFile(pin)), { icon: PinOff, label: 'Unpin', run: unpin }],
    }),
  ];
}

function openings(item: Artifact | Pin, open?: () => void): TipAction[] {
  const inTab: TipAction = { icon: ExternalLink, label: 'Open in new tab', href: item.url };
  if (open && (isMedia(item) || item.kind === 'html')) return [{ icon: Maximize2, label: 'Open', run: open }, inTab];
  if (item.kind === 'file' && !opensInTab(item.mime)) {
    return [{ icon: Download, label: 'Download', href: item.url, download: item.name }];
  }
  return [inTab];
}

function pinning(artifact: Artifact): TipAction {
  const appName = appOfTicketId(artifact.ticketId)?.name ?? 'its app';
  return artifact.pinId === null
    ? { icon: PinIcon, label: `Pin to ${appName}`, run: () => pinToApp(artifact, appName) }
    : { icon: PinOff, label: `Unpin from ${appName}`, run: () => askUnpin(artifact, appName) };
}

function finder(file: StoredFile | null): TipAction[] {
  return file ? [{ icon: FinderIcon, label: 'Show in Finder', run: () => attempt(() => revealFile(file)) }] : [];
}

// A link to a pull request says what GitHub says of it, as its tooltip always did.
function prUrlOf(item: Artifact | Pin): string | undefined {
  return item.kind === 'link' ? parsePrUrl(item.url)?.url : undefined;
}
