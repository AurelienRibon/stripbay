// Pick before the first paint. The selector and its URL handling are disposable.
(() => {
  const page = document.documentElement;
  const looks = ['strips', 'print', 'radar'];
  const fallback = page.dataset.look;
  const picker = document.createElement('div');
  picker.id = 'preview-picker';
  picker.setAttribute('role', 'group');
  picker.setAttribute('aria-label', 'Preview style');

  for (const look of looks) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.style = look;
    button.textContent = look[0].toUpperCase() + look.slice(1);
    button.addEventListener('click', () => {
      const url = new URL(location.href);
      url.searchParams.set('look', look);
      history.replaceState(history.state, '', url);
      select();
    });
    picker.append(button);
  }

  select();
  addEventListener('popstate', select);
  document.addEventListener('DOMContentLoaded', () => document.querySelector('.rail').append(picker));

  function select() {
    const look = new URL(location.href).searchParams.get('look');
    page.dataset.look = looks.includes(look) ? look : fallback;
    for (const button of picker.children) {
      button.setAttribute('aria-pressed', String(button.dataset.style === page.dataset.look));
    }
  }
})();
