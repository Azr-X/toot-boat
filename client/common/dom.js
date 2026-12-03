// Tiny DOM helpers so screens stay readable without a framework.

/**
 * h('div', { class: 'card', onclick: fn, style: { color: 'red' } }, 'text', child)
 * Props starting with "on" become listeners; `dataset`/`style` take objects.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'style' && typeof value === 'object') setStyle(el, value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'class') el.className = value;
    else if (key === 'html') el.innerHTML = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Assign styles; keys starting with "--" are CSS custom properties. */
export function setStyle(el, styles) {
  for (const [k, v] of Object.entries(styles)) {
    if (k.startsWith('--')) el.style.setProperty(k, v);
    else el.style[k] = v;
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

/** Escape user text (player names) before it goes anywhere near innerHTML. */
export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Set text only when it changed (avoids layout churn on frequent updates). */
export function setText(el, text) {
  const t = String(text);
  if (el.textContent !== t) el.textContent = t;
}

/** Restart a CSS animation class on an element. */
export function replayClass(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth; // force reflow so the animation restarts
  el.classList.add(cls);
}

/** Small floating emoji puffs, used by the TV cards and the phone button. */
/**
 * With `color`, the puff is a soft cloud of colored gas; without, an emoji.
 * `dir` is the average flight angle in radians (screen coords, -PI/2 = up).
 */
export function spawnPuff(container, { emoji = '💨', x = 0.5, y = 0.5, spread = 160, rise = 140, size = 1, color, dir = -Math.PI / 2, cone = 0.9 } = {}) {
  if (container.childElementCount > 40) return; // cap DOM churn on weak devices
  const angle = dir + (Math.random() - 0.5) * Math.PI * cone;
  const dist = spread * (0.6 + Math.random() * 0.6);
  const el = document.createElement('span');
  el.className = color ? 'puff smoke' : 'puff';
  if (!color) el.textContent = emoji;
  el.style.left = `${x * 100}%`;
  el.style.top = `${y * 100}%`;
  el.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
  el.style.setProperty('--dy', `${Math.sin(angle) * dist - rise * Math.random()}px`);
  el.style.setProperty('--rot', `${(Math.random() - 0.5) * 120}deg`);
  el.style.setProperty('--s', String(size * (0.8 + Math.random() * 0.6)));
  if (color) el.style.setProperty('--puff-color', color);
  el.addEventListener('animationend', () => el.remove());
  container.appendChild(el);
}
