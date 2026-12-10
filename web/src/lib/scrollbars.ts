// With a mouse plugged in, macOS keeps the scrollbars on screen, in room taken from the page: it shifts from an app
// whose list scrolls to one whose list does not, and the rows stutter as they move. Those are hidden (base.css), the
// wheel and the keys scroll all the same. The scrollbars of a trackpad only show while scrolling, over the page: they
// stay. macOS switches from one kind to the other as a mouse comes and goes, which resizes a scroll box kept out of
// sight: its own scrollbar is never hidden, to keep telling.
export function hideClassicScrollbars(): void {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position: fixed; top: -100px; width: 50px; height: 50px; overflow: scroll; scrollbar-width: auto; visibility: hidden; pointer-events: none';
  probe.setAttribute('aria-hidden', 'true');
  document.body.append(probe);
  new ResizeObserver(() => {
    document.documentElement.toggleAttribute('data-classic-scrollbars', probe.offsetWidth > probe.clientWidth);
  }).observe(probe);
}
