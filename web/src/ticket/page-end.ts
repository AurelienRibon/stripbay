// Takes the owner down to where the ticket ends: its latest entries and the comment box.
export function scrollToPageEnd(): void {
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
}
