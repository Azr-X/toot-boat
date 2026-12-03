// Small phone UI helpers shared by the lobby and controller screens.

import { colorById, TEAMS } from '../../shared/palette.js';
import { seatAngle } from '../../shared/seats.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

/**
 * Top-down sketch of the raft with everyone on it; you are big and outlined,
 * with a line showing which way your toot pushes the raft.
 * Each player may carry a live `angle` (from the TV); otherwise their
 * starting seat is used.
 */
export function miniRaft({ players, meId, seatCount, size = 64 }) {
  const angleOf = (p) => (typeof p.angle === 'number' ? p.angle : seatAngle(p.seat, seatCount));
  const root = svg('svg', { viewBox: '-50 -50 100 100', width: size, height: size, class: 'mini-raft' });
  root.appendChild(svg('circle', { r: 40, fill: '#ffcf7a', stroke: '#241a4a', 'stroke-width': 5 }));
  root.appendChild(svg('circle', { r: 24, fill: 'none', stroke: '#e79a3c', 'stroke-width': 5 }));
  const me = players.find((p) => p.id === meId);
  if (me) {
    const a = angleOf(me) + Math.PI;
    const x = Math.cos(a) * 22;
    const y = Math.sin(a) * 22;
    root.appendChild(svg('line', { x1: 0, y1: 0, x2: x, y2: y, stroke: '#241a4a', 'stroke-width': 6, 'stroke-linecap': 'round' }));
    root.appendChild(svg('circle', { cx: x, cy: y, r: 6, fill: '#241a4a' }));
  }
  // Draw yourself last so you sit on top.
  for (const p of [...players].sort((a, b) => (a.id === meId) - (b.id === meId))) {
    const a = angleOf(p);
    const mine = p.id === meId;
    root.appendChild(
      svg('circle', {
        cx: Math.cos(a) * 38,
        cy: Math.sin(a) * 38,
        r: mine ? 13 : 8,
        fill: colorById(p.color).hex,
        stroke: '#241a4a',
        'stroke-width': mine ? 5 : 3,
      }),
    );
  }
  return root;
}

export function teamVars(teamId) {
  const t = TEAMS[teamId];
  return { '--team': t.hex, '--team-ink': t.ink };
}
