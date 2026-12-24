// The terminal of the film `agents` in the page of the desk, driven by agents-terminal.ts. It takes its time from
// requestAnimationFrame and Web Animations, on the clock of the film.

(() => {
  const SCROLL_MS = 110; // for most of the way to the last line, each time
  const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

  const terminal = document.createElement('div');
  terminal.id = 'terminal';
  terminal.innerHTML = '<div class="bar"></div><div class="screen"><div class="lines"></div></div>';
  const screen = terminal.querySelector('.screen');
  const lines = terminal.querySelector('.lines');
  let scrolled = 0;
  let before = performance.now();
  let typing = null; // { element, text, start, ms, cursor }

  window.__terminal = {
    enter(title, ms) {
      terminal.querySelector('.bar').textContent = title;
      document.getElementById('pointer').before(terminal);
      const from = { opacity: 0, transform: 'translateY(70px) scale(0.96)' };
      terminal.animate([from, { opacity: 1, transform: 'none' }], { duration: ms, easing: EASE });
    },

    leave(ms) {
      const to = { opacity: 0, transform: 'translateY(50px) scale(0.97)' };
      const timing = { duration: ms, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' };
      terminal.animate([{ opacity: 1, transform: 'none' }, to], timing).finished.then(() => terminal.remove());
    },

    // An empty prompt, with its cursor.
    prompt() {
      const prompt = block('prompt');
      write(prompt, '> ', 2, true);
    },

    // The owner types in it.
    type(text, ms) {
      typing = {
        element: lines.lastElementChild,
        text: `> ${text}`,
        from: 2,
        start: performance.now(),
        ms,
        cursor: true,
      };
    },

    send() {
      const prompt = lines.lastElementChild;
      prompt.classList.add('sent');
      prompt.querySelector('.cursor').remove();
    },

    // The agent runs a command: it shows as it is written.
    call(tool, input, ms) {
      const call = block('call');
      const name = document.createElement('b');
      name.textContent = tool;
      const element = document.createElement('span');
      call.append(name, element);
      typing = { element, text: `(${input})`, from: 0, start: performance.now(), ms, cursor: false };
      write(element, typing.text, 0, false);
      call.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
    },

    // What the command printed.
    answer(text, ms) {
      const call = lines.lastElementChild;
      const answer = document.createElement('div');
      answer.className = 'answer';
      answer.textContent = text;
      call.append(answer);
      call.classList.add('done');
      answer.animate(
        [
          { opacity: 0, transform: 'translateY(-4px)' },
          { opacity: 1, transform: 'none' },
        ],
        {
          duration: ms,
          easing: 'ease-out',
        },
      );
    },
  };

  function block(kind) {
    const element = document.createElement('div');
    element.className = kind;
    lines.append(element);
    return element;
  }

  // The text up to `shown`, the rest holding its place, so that no word moves to the next line as it is typed.
  function write(element, text, shown, withCursor) {
    const cursor = document.createElement('i');
    cursor.className = 'cursor';
    const toCome = document.createElement('span');
    toCome.className = 'to-come';
    toCome.textContent = text.slice(shown);
    element.replaceChildren(text.slice(0, shown), ...(withCursor ? [cursor] : []), toCome);
  }

  function tick(now) {
    if (typing) {
      const { element, text, from, start, ms, cursor } = typing;
      const done = Math.min(1, (now - start) / ms);
      write(element, text, from + Math.round((text.length - from) * done), cursor);
      if (done === 1) typing = null;
    }
    const last = Math.max(0, lines.offsetHeight - screen.clientHeight);
    scrolled += (last - scrolled) * (1 - Math.exp((before - now) / SCROLL_MS));
    lines.style.transform = `translateY(${-scrolled}px)`;
    before = now;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
