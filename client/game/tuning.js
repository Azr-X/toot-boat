// Tuning values on this screen: the game-feel ones (sent to the server,
// which runs the physics) plus camera ones (used only here). Saved in this
// browser (localStorage) so a good feel survives reloads.

import { SIM_TUNING_SPEC } from '../../shared/sim/tuning.js';

const KEY = 'tootboat.tuning';

export const VIEW_TUNING_SPEC = [
  { key: 'camHeight', label: 'Camera height', min: 3, max: 30, step: 0.5, def: 12 },
  { key: 'camDist', label: 'Camera distance', min: 2, max: 30, step: 0.5, def: 11 },
];

export const TUNING_SPEC = [...SIM_TUNING_SPEC, ...VIEW_TUNING_SPEC];
export const TUNING_DEFAULTS = Object.fromEntries(TUNING_SPEC.map((s) => [s.key, s.def]));

/** The live values; cameras read them every frame. */
export const tuning = { ...TUNING_DEFAULTS, ...load() };

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    return Object.fromEntries(Object.entries(saved).filter(([k, v]) => k in TUNING_DEFAULTS && Number.isFinite(v)));
  } catch {
    return {};
  }
}

export function saveTuning() {
  localStorage.setItem(KEY, JSON.stringify(tuning));
}

export function resetTuning() {
  Object.assign(tuning, TUNING_DEFAULTS);
  localStorage.removeItem(KEY);
}

/** Just the values the server's simulation uses. */
export function simTuning() {
  return Object.fromEntries(SIM_TUNING_SPEC.map((s) => [s.key, tuning[s.key]]));
}
