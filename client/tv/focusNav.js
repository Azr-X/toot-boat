// TV-remote navigation: arrow keys move focus to the nearest control in that
// direction; OK/Enter clicks it. Works alongside mouse and keyboard.
//
// Controls opt in with the "focusable" class or by being a .btn. Screens call
// nav.setScope(el) so only the visible screen's controls are reachable.

const KEY_DIR = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Up: 'up',
  Down: 'down',
  Left: 'left',
  Right: 'right',
};
const OK_KEYS = new Set(['Enter', ' ', 'Select', 'Accept']);
const OK_KEYCODES = new Set([13, 23, 66]); // Enter, Android DPAD_CENTER, Android ENTER

export function createFocusNav() {
  let scope = document.body;
  let current = null;

  const candidates = () =>
    [...scope.querySelectorAll('.btn, .focusable')].filter((el) => !el.disabled && el.offsetParent !== null && !el.closest('[inert]'));

  function focus(el) {
    if (!el) return;
    if (current && current !== el) current.classList.remove('is-focused');
    current = el;
    el.classList.add('is-focused');
    el.focus({ preventScroll: true });
  }

  function center(r) {
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function move(dir) {
    const list = candidates();
    if (!list.length) return;
    if (!current || !list.includes(current)) return focus(list[0]);
    const from = center(current.getBoundingClientRect());
    let best = null;
    let bestScore = Infinity;
    for (const el of list) {
      if (el === current) continue;
      const to = center(el.getBoundingClientRect());
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
      if (along <= 4) continue; // must be in that direction
      if (across > along * 1.3 + 12) continue; // ...and roughly in line, not far off diagonally
      const score = along + across * 2.2; // prefer straight lines
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (best) focus(best);
  }

  window.addEventListener('keydown', (e) => {
    const dir = KEY_DIR[e.key];
    if (dir) {
      e.preventDefault();
      move(dir);
      return;
    }
    if ((OK_KEYS.has(e.key) || OK_KEYCODES.has(e.keyCode)) && current && document.contains(current)) {
      // Native buttons already click on Enter/Space; handle the rest (keyCode 23 etc.).
      if (e.target === current && (e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault();
      current.click();
    }
  });

  // Mouse users: keep the highlight in sync with what they touch.
  window.addEventListener('pointerdown', () => {
    current?.classList.remove('is-focused');
    current = null;
  });

  return {
    setScope(el, initial) {
      scope = el || document.body;
      current?.classList.remove('is-focused');
      current = null;
      if (initial) focus(initial);
    },
    focus,
    /** Re-focus something sensible if the focused control disappeared. */
    ensure(fallback) {
      if (current && document.contains(current) && !current.disabled) return;
      if (fallback && !fallback.disabled) focus(fallback);
      else focus(candidates()[0]);
    },
    get current() {
      return current;
    },
  };
}
