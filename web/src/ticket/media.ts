import type { Artifact, Pin, TicketEvent } from '../../../src/core/types';
import type { StoredFile } from '../lib/api';
import { KIND_META } from '../lib/meta';

// An artifact with the journal step it belongs to.
export interface MediaItem {
  artifact: Artifact;
  event: TicketEvent;
}

// What the lightbox shows of an image or a video: an artifact of the ticket, or a file about to be sent.
export interface ViewerItem {
  id: string;
  url: string;
  name: string;
  video: boolean;
  loops: boolean; // a video that plays as a GIF does: again and again, without sound
  caption: string;
  step: string | null; // the journal step it belongs to
  file: StoredFile | null; // the copy Stripbay keeps, none for a file about to be sent
}

export function artifactsOf(events: TicketEvent[]): MediaItem[] {
  return events.flatMap((event) => event.artifacts.map((artifact) => ({ artifact, event })));
}

export function artifactNames(events: TicketEvent[]): string[] {
  return events.flatMap((event) => event.artifacts.map((artifact) => artifact.name));
}

export function isMedia(artifact: Pick<Artifact, 'kind'>): boolean {
  return artifact.kind === 'image' || artifact.kind === 'video';
}

// What the thumbnail of an image loads: a GIF the size of a thumbnail (server/thumbnails.ts), which WebKit plays
// without decoding each frame of the original. The viewer shows the original.
export function thumbnailUrl(image: Pick<Artifact, 'url' | 'mime'>): string {
  return image.mime === 'image/gif' ? `${image.url}?thumbnail` : image.url;
}

// The file Stripbay keeps of an artifact or a pin: a link has none.
export function artifactFile(artifact: Pick<Artifact, 'id' | 'kind'>): StoredFile | null {
  return artifact.kind === 'link' ? null : { artifact: artifact.id };
}

export function pinFile(pin: Pick<Pin, 'id' | 'kind'>): StoredFile | null {
  return pin.kind === 'link' ? null : { pin: pin.id };
}

export function viewerItem({ artifact, event }: MediaItem): ViewerItem {
  return {
    id: String(artifact.id),
    url: artifact.url,
    name: artifact.name,
    video: artifact.kind === 'video',
    loops: artifact.loop !== null,
    caption: artifact.caption,
    step: `${KIND_META[event.kind].label}: ${event.title}`,
    file: artifactFile(artifact),
  };
}
