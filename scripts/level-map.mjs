#!/usr/bin/env node
// Top-down map of a level, for designing levels without starting the game.
//
//   node scripts/level-map.mjs levels/level1.json [out.svg] [--png out.png]
//
// Prints the level check (errors, warnings, stats) and writes an SVG map:
// downstream is UP, the start is at the bottom, right is right (as on the TV).
// --png needs playwright-core; set PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core
// and CHROME=/path/to/chrome if they're not found on their own.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Track, START_S } from '../shared/levels/track.js';
import { placeObstacle, gapPieces, axes, logEnds, BUOY_R, SPINNER_POST_R, SPIKE_TIP } from '../shared/levels/obstacles.js';
import { validateLevel } from '../shared/levels/validate.js';

const args = process.argv.slice(2);
const pngAt = args.indexOf('--png');
const png = pngAt >= 0 ? args.splice(pngAt, 2)[1] : null;
const [input, outArg] = args;
if (!input) {
  console.error('usage: node scripts/level-map.mjs levels/level1.json [out.svg] [--png out.png]');
  process.exit(1);
}
const level = JSON.parse(readFileSync(input, 'utf8'));
const report = validateLevel(level);
console.log(`${level.name} (${level.id})`);
console.log('stats:', JSON.stringify(report.stats));
for (const w of report.warnings) console.log('warning:', w);
for (const e of report.errors) console.log('ERROR:', e);
if (!report.errors.length) console.log('OK: no errors');

const track = new Track(level);
const P = track.pts;
const S = 4; // px per meter
const left = P.map((p) => [p.x - Math.cos(p.h + Math.PI / 2) * (p.w / 2), p.z - Math.sin(p.h + Math.PI / 2) * (p.w / 2)]);
const right = P.map((p) => [p.x + Math.cos(p.h + Math.PI / 2) * (p.w / 2), p.z + Math.sin(p.h + Math.PI / 2) * (p.w / 2)]);
const all = [...left, ...right];
const pad = 14;
const minX = Math.min(...all.map((a) => a[0])) - pad;
const maxX = Math.max(...all.map((a) => a[0])) + pad;
const minZ = Math.min(...all.map((a) => a[1])) - pad;
const maxZ = Math.max(...all.map((a) => a[1])) + pad;
const W = Math.round((maxX - minX) * S) + 260;
const H = Math.round((maxZ - minZ) * S) + 70;
const X = (x) => ((x - minX) * S + 250).toFixed(1);
const Z = (z) => ((z - minZ) * S + 60).toFixed(1);
const pts = (arr) => arr.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ');
const across = (s, lat0, lat1) => {
  const a = track.point(s, lat0);
  const b = track.point(s, lat1);
  return [a, b];
};
const out = [];
const add = (s) => out.push(s);
add(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif">`);
add(`<rect width="100%" height="100%" fill="#8fd16a"/>`);
add(`<polygon points="${pts([...left, ...right.reverse()])}" fill="#3fbfe0" stroke="#7a5230" stroke-width="3"/>`);
right.reverse();
// Current: darker water where the river runs fast.
for (let i = 0; i < P.length - 1; i += 1) {
  const f = P[i].flow;
  if (f < 0.9) continue;
  add(`<line x1="${X(P[i].x)}" y1="${Z(P[i].z)}" x2="${X(P[i + 1].x)}" y2="${Z(P[i + 1].z)}" stroke="#1d7fae" stroke-width="${(P[i].w * S * 0.5).toFixed(0)}" stroke-opacity="${Math.min(0.6, (f - 0.6) * 0.35).toFixed(2)}"/>`);
}
add(`<polyline points="${pts(P.map((p) => [p.x, p.z]))}" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-dasharray="6 6"/>`);
for (let s = 0; s <= track.length; s += 25) {
  const p = track.point(s, -track.point(s).w / 2 - 3);
  add(`<text x="${X(p.x)}" y="${Z(p.z)}" font-size="13" fill="#24402a" text-anchor="end">s=${s}</text>`);
}
const line = (s, color, width, label, dash = '') => {
  const w = track.point(s).w;
  const [a, b] = across(s, -w / 2, w / 2);
  add(`<line x1="${X(a.x)}" y1="${Z(a.z)}" x2="${X(b.x)}" y2="${Z(b.z)}" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`);
  if (label) add(`<text x="${(Number(X(b.x)) + 6).toFixed(0)}" y="${Z(b.z)}" font-size="15" font-weight="bold" fill="${color}">${label}</text>`);
};
line(START_S, '#ffffff', 2, 'START', '4 4');
track.checkpoints.forEach((c, i) => line(c, '#ffd23f', 4, `CP${i + 1} s=${c}`));
if (track.finish != null) line(track.finish, '#111', 6, `FINISH s=${Math.round(track.finish)}`, '8 8');

// Spiked banks: a red zig-zag along that bank.
for (const k of level.spikes || []) {
  for (const side of k.side === 'both' ? [-1, 1] : [k.side === 'left' ? -1 : 1]) {
    const zig = [];
    for (let s = k.from, i = 0; s <= Math.min(k.to, track.length); s += 1.5, i++) {
      const w = track.point(s).w;
      const p = track.point(s, side * (w / 2 - (i % 2 ? 0 : 1)));
      zig.push([p.x, p.z]);
    }
    add(`<polyline points="${pts(zig)}" fill="none" stroke="#e0102a" stroke-width="3"/>`);
  }
}

const poly = (cx, cz, o, halfAcross, halfAlong, fill, extra = '') => {
  const { fx, fz, rx, rz } = axes(o);
  const c = [
    [-halfAcross, -halfAlong],
    [halfAcross, -halfAlong],
    [halfAcross, halfAlong],
    [-halfAcross, halfAlong],
  ].map(([a, b]) => [cx + rx * a + fx * b, cz + rz * a + fz * b]);
  add(`<polygon points="${pts(c)}" fill="${fill}" ${extra}/>`);
};
const circle = (x, z, r, fill, extra = '') => add(`<circle cx="${X(x)}" cy="${Z(z)}" r="${(r * S).toFixed(1)}" fill="${fill}" ${extra}/>`);
const label = (x, z, text, color = '#222') => add(`<text x="${X(x)}" y="${Z(z)}" font-size="11" fill="${color}" text-anchor="middle" dy="4">${text}</text>`);

for (const raw of level.obstacles || []) {
  const o = placeObstacle(raw, track);
  const { fx, fz, rx, rz } = axes(o);
  if (o.type === 'rock') circle(o.wx, o.wz, o.r, '#9b8f84', 'stroke="#5c534b" stroke-width="2"');
  else if (o.type === 'gate') {
    for (const k of [-1, 1]) circle(o.wx + rx * k * (o.w / 2), o.wz + rz * k * (o.w / 2), BUOY_R, '#ff4d5e');
  } else if (o.type === 'gap') {
    for (const g of gapPieces(o)) poly(g.cx, g.cz, o, g.halfAcross, g.halfAlong, '#7a5230');
  } else if (o.type === 'spinner') {
    const color = o.spikes ? '#e0102a' : '#c46f1b';
    circle(o.wx, o.wz, o.length / 2, 'none', `stroke="${color}" stroke-width="2" stroke-dasharray="5 4"`);
    for (let i = 0; i < (o.arms === 2 ? 2 : 1); i++) {
      const a = o.h + o.phase + (i * Math.PI) / 2;
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      add(`<line x1="${X(o.wx - ux * o.length / 2)}" y1="${Z(o.wz - uz * o.length / 2)}" x2="${X(o.wx + ux * o.length / 2)}" y2="${Z(o.wz + uz * o.length / 2)}" stroke="${color}" stroke-width="${(0.8 * S).toFixed(0)}"/>`);
    }
    circle(o.wx, o.wz, SPINNER_POST_R, '#ffd23f', 'stroke="#222"');
    label(o.wx, o.wz - o.length / 2 - 1.5, `${o.spikes ? 'SPIKY ' : ''}spinner ${o.speed}`);
  } else if (o.type === 'spikelog') {
    const e = logEnds(o);
    add(`<line x1="${X(e.ax)}" y1="${Z(e.az)}" x2="${X(e.bx)}" y2="${Z(e.bz)}" stroke="#e0102a" stroke-opacity="0.35" stroke-width="${(SPIKE_TIP * 2 * S).toFixed(0)}"/>`);
    add(`<line x1="${X(e.ax)}" y1="${Z(e.az)}" x2="${X(e.bx)}" y2="${Z(e.bz)}" stroke="#6e4524" stroke-width="${(0.9 * S).toFixed(0)}"/>`);
  } else if (o.type === 'mace') {
    poly(o.wx, o.wz, o, o.travel / 2 + o.r, o.r, '#e0102a', 'fill-opacity="0.18"');
    for (const k of [-1, 0, 1]) circle(o.wx + rx * k * (o.travel / 2), o.wz + rz * k * (o.travel / 2), o.r, k ? 'none' : '#5b2a86', 'stroke="#e0102a" stroke-width="2"');
    label(o.wx, o.wz + o.r + 2, `MACE ±${o.travel / 2} / ${o.period}s`, '#7a0010');
  } else if (o.type === 'wall') {
    poly(o.wx, o.wz, o, o.travel / 2 + o.length / 2, o.thickness / 2, '#c98a4b', 'fill-opacity="0.3"');
    poly(o.wx, o.wz, o, o.length / 2, o.thickness / 2, '#a8652a');
    label(o.wx, o.wz + 2.2, `wall ±${o.travel / 2} / ${o.period}s`);
  } else if (o.type === 'crusher') {
    poly(o.wx, o.wz, o, o.size / 2, o.size / 2, '#d2283c', 'fill-opacity="0.55" stroke="#7a0010" stroke-width="2"');
    label(o.wx, o.wz, `CRUSH ${o.period}s`, '#fff');
  } else if (o.type === 'mine') {
    if (o.orbit) circle(o.wx, o.wz, o.orbit, 'none', 'stroke="#5b2a86" stroke-dasharray="3 3"');
    circle(o.wx, o.wz, o.r, '#5b2a86', 'stroke="#ff4d5e" stroke-width="2"');
  }
  void fx, void fz;
}
for (const b of level.balls || []) {
  const p = track.point(b.s, b.x);
  circle(p.x, p.z, 0.8, b.color || '#fff', 'stroke="#fff"');
}
for (let i = 0; i < 2; i++) {
  const p = track.point(START_S, (i - 0.5) * 6.5);
  circle(p.x, p.z, 2.55, 'none', `stroke="${i ? '#3d8bff' : '#ff4d5e'}" stroke-width="2"`);
}
// Legend + report.
const legend = [
  `${level.name} (${level.id})  diff ${level.difficulty}`,
  `length ${report.stats.length ?? '?'} m · finish ${report.stats.finish ?? '-'} · ~${report.stats.estimatedSeconds ?? '-'} s`,
  'downstream = up',
  'grey rock · red dots gate · brown gap/wall',
  'orange spinner (red = spiky) · RED crusher · purple mine',
  'red zig-zag = spiked bank · red-glow log = spikelog · MACE swing',
  'yellow = checkpoint · dark water = fast current',
  ...report.errors.map((e) => `ERROR: ${e}`),
];
legend.forEach((t, i) => add(`<text x="10" y="${24 + i * 18}" font-size="${i ? 12 : 16}" ${t.startsWith('ERROR') ? 'fill="#b00010"' : 'fill="#14301c"'} font-weight="${i ? 'normal' : 'bold'}">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`));
add('</svg>');
const svg = out.join('\n');
const svgPath = outArg || input.replace(/\.json$/, '.map.svg');
writeFileSync(svgPath, svg);
console.log('map:', resolve(svgPath));

if (png) {
  const modPath = process.env.PLAYWRIGHT_CORE || 'playwright-core';
  const { chromium } = await import(isAbsolute(modPath) ? pathToFileURL(join(modPath, 'index.mjs')).href : modPath);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: Math.min(W, 4000), height: Math.min(H, 4000) } });
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({ path: png, fullPage: true });
  await browser.close();
  console.log('png:', resolve(png));
}
process.exit(report.errors.length ? 2 : 0);
