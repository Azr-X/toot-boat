// Game-feel numbers the simulation uses. The server owns the live values
// for each room; the TV's tuning panel (T key) sends changes to it.

export const SIM_TUNING_SPEC = [
  { key: 'thrust', label: 'Toot thrust', min: 20, max: 400, step: 5, def: 120 },
  { key: 'burst', label: 'Press burst', min: 0, max: 150, step: 2, def: 36 },
  { key: 'drag', label: 'Water drag', min: 0.05, max: 0.9, step: 0.01, def: 0.42 },
  { key: 'spinDrag', label: 'Spin drag', min: 0.05, max: 0.98, step: 0.01, def: 0.6 },
  { key: 'bounce', label: 'Bounciness', min: 0, max: 1, step: 0.05, def: 0.55 },
  { key: 'gasDrain', label: 'Gas drain /s', min: 0.05, max: 1.5, step: 0.05, def: 0.3 },
  { key: 'gasRefill', label: 'Gas refill /s', min: 0.1, max: 2, step: 0.05, def: 0.5 },
  { key: 'walkSpeed', label: 'Walk speed', min: 0.5, max: 5, step: 0.1, def: 2.2 },
];

export const SIM_TUNING_DEFAULTS = Object.fromEntries(SIM_TUNING_SPEC.map((s) => [s.key, s.def]));

/** Keep only known keys, clamped to their range. */
export function sanitizeSimTuning(values) {
  const out = {};
  for (const s of SIM_TUNING_SPEC) {
    const v = Number(values?.[s.key]);
    if (Number.isFinite(v)) out[s.key] = Math.min(s.max, Math.max(s.min, v));
  }
  return out;
}
