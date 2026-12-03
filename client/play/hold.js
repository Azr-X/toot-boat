// Turn any element into a press-and-hold button that can't get stuck down:
// multi-touch safe, keeps tracking when the finger slides off (pointer
// capture), and releases on cancel. Calls onChange(true/false) on edges.

export function bindHold(el, onChange) {
  const pointers = new Set();
  let down = false;

  const set = (value) => {
    if (value === down) return;
    down = value;
    el.classList.toggle('down', down);
    onChange(down);
  };

  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* older browsers */
    }
    pointers.add(e.pointerId);
    set(true);
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) set(false);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    /** Press or release from code (keyboard testing). */
    set,
    /** Force release, e.g. when the page hides mid-press. */
    release() {
      pointers.clear();
      set(false);
    },
    get down() {
      return down;
    },
  };
}
