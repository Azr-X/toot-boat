// Level registry. Each level is a JSON file in /levels (see levels/README.md
// for the format). Used by the server (physics, hazards, race rules) and the
// clients (scenery, obstacles, camera).

import level1 from '../../levels/level1.json' with { type: 'json' };
import level2 from '../../levels/level2.json' with { type: 'json' };
import level3 from '../../levels/level3.json' with { type: 'json' };
import practice from '../../levels/practice.json' with { type: 'json' };

export const LEVEL_LIST = [level1, level2, level3, practice];
const BY_ID = Object.fromEntries(LEVEL_LIST.map((l) => [l.id, l]));

/** What the lobby shows: { id, name, difficulty, freeplay }. */
export const LEVELS = LEVEL_LIST.map((l) => ({ id: l.id, name: l.name, difficulty: l.difficulty, freeplay: Boolean(l.freeplay) }));

export function levelById(id) {
  return BY_ID[id] || LEVEL_LIST[0];
}
