import { computed, onBeforeUnmount, ref } from 'vue';
import { nameScreenshots } from '../lib/screenshots';

// Files waiting to be sent with what is being written: pasted, dropped or picked. Images get a preview.
// Pasted images are numbered after the screenshots of the ticket, named by `taken`.
export interface PendingFile {
  id: number;
  file: File;
  preview: string | null; // object URL for images
}

let nextId = 0;

export function useAttachments(taken: () => readonly string[] = () => []) {
  const pending = ref<PendingFile[]>([]);
  const dragging = ref(false);
  const files = computed(() => pending.value.map((item) => item.file));

  function add(list: Iterable<File> | null | undefined): void {
    const added = [...(list ?? [])].map((file) => ({
      id: nextId++,
      file,
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }));
    pending.value = [...pending.value, ...added];
  }

  function remove(item: PendingFile): void {
    revoke(item);
    pending.value = pending.value.filter((candidate) => candidate !== item);
  }

  function clear(): void {
    pending.value.forEach(revoke);
    pending.value = [];
  }

  // A paste that carries files (a screenshot) adds them; a paste of text goes to the field as usual.
  function onPaste(event: ClipboardEvent): void {
    const pasted = event.clipboardData?.files;
    if (!pasted?.length) return;
    event.preventDefault();
    add(nameScreenshots([...pasted], [...taken(), ...files.value.map((file) => file.name)]));
  }

  function onDrop(event: DragEvent): void {
    dragging.value = false;
    add(event.dataTransfer?.files);
  }

  onBeforeUnmount(clear);

  return { pending, files, dragging, add, remove, clear, onPaste, onDrop };
}

function revoke(item: PendingFile): void {
  if (item.preview) URL.revokeObjectURL(item.preview);
}
