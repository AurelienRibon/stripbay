import type { Artifact, TicketEvent } from '../../../src/core/types';

// An artifact with the journal step it belongs to.
export interface MediaItem {
  artifact: Artifact;
  event: TicketEvent;
}

export function artifactsOf(events: TicketEvent[]): MediaItem[] {
  return events.flatMap((event) => event.artifacts.map((artifact) => ({ artifact, event })));
}

export function isMedia(artifact: Artifact): boolean {
  return artifact.kind === 'image' || artifact.kind === 'video';
}
