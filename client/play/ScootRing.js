// Two curved hold-buttons hugging the TOOT button: ↺ on the left walks
// counter-clockwise, ↻ on the right walks clockwise. Drawn in SVG so the
// arcs follow the round button and only the arc itself is touchable
// (taps in the middle still reach TOOT).

import { bindHold } from './hold.js';

const NS = 'http://www.w3.org/2000/svg';
// viewBox is -100..100; the TOOT button's radius is 70 of those units.
export const RING_SCALE = 200 / 140;
const RM = 86; // arc centerline radius
const W = 22; // arc thickness

function el(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

const rad = (deg) => (deg * Math.PI) / 180;
const pt = (deg, r) => `${(Math.cos(rad(deg)) * r).toFixed(2)} ${(Math.sin(rad(deg)) * r).toFixed(2)}`;

/** Arc from a1 to a2 degrees, clockwise on screen (y down). */
const arcPath = (a1, a2, r) => `M ${pt(a1, r)} A ${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${pt(a2, r)}`;

/** Arrowhead just past `end`, pointing along the rim in direction dir (-1 ccw, 1 cw). */
function arrowHead(end, dir) {
  const base = end + dir * 3;
  const tip = end + dir * 15;
  return el('polygon', { class: 'head', points: `${pt(base, RM - W * 0.85)} ${pt(tip, RM)} ${pt(base, RM + W * 0.85)}`.replace(/(\S+) (\S+)/g, '$1,$2') });
}

function arc({ cls, label, icon, from, to, travelEnd, dir }) {
  const g = el('g', { class: `arc ${cls}`, role: 'button', 'aria-label': label });
  const d = arcPath(from, to, RM);
  const mid = (from + to) / 2;
  const [ix, iy] = pt(mid, RM).split(' ');
  g.append(
    el('path', { d, class: 'shadow' }),
    el('path', { d, class: 'edge' }),
    el('path', { d, class: 'face' }),
    arrowHead(travelEnd, dir),
    el('text', { x: ix, y: iy, class: 'ico' }, icon),
  );
  return g;
}

/**
 * @param {(dir: -1 | 0 | 1) => void} onChange combined direction of both arcs
 */
export function scootRing(onChange) {
  const svg = el('svg', { viewBox: '-100 -100 200 200', class: 'scoot-ring', 'aria-hidden': 'false' });
  // Left arc 115°..245° walks ↺ (downward on the left); right arc -65°..65° walks ↻.
  const left = arc({ cls: 'ccw', label: 'Walk counter-clockwise', icon: '↺', from: 115, to: 245, travelEnd: 115, dir: -1 });
  const right = arc({ cls: 'cw', label: 'Walk clockwise', icon: '↻', from: -65, to: 65, travelEnd: 65, dir: 1 });
  svg.append(left, right);
  const fire = () => onChange((cw.down ? 1 : 0) - (ccw.down ? 1 : 0));
  const ccw = bindHold(left, fire);
  const cw = bindHold(right, fire);
  return { el: svg, ccw, cw };
}

export { W as RING_WIDTH };
