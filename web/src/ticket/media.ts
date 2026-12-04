import type { Artifact, TicketEvent } from '../../../src/core/types';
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
  caption: string;
  step: string | null; // the journal step it belongs to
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

export function viewerItem({ artifact, event }: MediaItem): ViewerItem {
  return {
    id: String(artifact.id),
    url: artifact.url,
    name: artifact.name,
    video: artifact.kind === 'video',
    caption: artifact.caption,
    step: `${KIND_META[event.kind].label}: ${event.title}`,
  };
}
