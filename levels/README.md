# Levels

Each level is one JSON file here, listed in `shared/levels/index.js`. The
server builds the physics from it and the TV/phones build the scenery, so a
level is pure data.

Check a level and draw a top-down map (downstream is UP, right is right):

```bash
node scripts/level-map.mjs levels/level1.json /tmp/level1.svg
```

`npm test` runs the same check on every level.

## Coordinates

- The river starts at the top (s = 0) and rafts start at **s = 7**.
- **s** = meters down the river along its centerline.
- **x** = meters to the right of the centerline, looking downstream
  (negative = left). The river is `width` meters wide, so `x` runs from
  `-width/2` to `width/2`.
- A raft is a circle **5.1 m** across. Any opening needs at least **6.3 m**.
- Rafts go about 3 m/s with good teamwork; the current adds to that.

## Fields

```jsonc
{
  "id": "level1",            // file name without .json
  "name": "Lazy Lagoon",
  "difficulty": 1,           // 1..3 (dots in the lobby); 0 = practice
  "theme": "meadow",         // meadow | jungle | canyon (colors + scenery)
  "width": 18,               // starting river width, 12..36 m (16+ so two rafts fit side by side at the start)
  "current": 0.5,            // default current (m/s² downstream). 0 calm, 0.5 lazy, 1.5–2.5 rapids
  "track": [ ...segments ],
  "checkpoints": [80, 170],  // s values; a raft that hits a hazard restarts at its last one
  "finish": 250,             // optional; default = river length - 12
  "obstacles": [ ...obstacles ],
  "spikes": [{ "from": 60, "to": 110, "side": "left" }],  // optional spiked banks (see below)
  "balls": [{ "s": 20, "x": 3, "color": "#ffd23f" }],  // optional beach balls to knock around
  "freeplay": false          // true = no timer/finish (the practice pond)
}
```

### Segments

```jsonc
{ "type": "straight", "length": 40 }
{ "type": "curve", "angle": 35, "radius": 45 }   // angle in degrees: + turns right, - turns left
```

Both take optional `"width"` (the river eases to that width over the
segment) and `"current"` (current inside this segment; overrides the level
default).

Rules (the check enforces them): curve radius at least 22 m and at least
1.4 × the river width; the river may never turn more than 120° away from its
starting direction (no U-turns); the river must not pass near itself.

### Obstacles

Every obstacle has `type`, `s`, `x`. Moving obstacles run on the match clock,
so `phase` shifts when they move (use it to stagger neighbours).

| type | extra fields (defaults) | what it does |
| --- | --- | --- |
| `rock` | `r` (1.5) | Boulder. Bump. |
| `gate` | `w` (7) | Two buoys `w` apart at x ± w/2. Bump. |
| `gap` | `gap` (8), `thickness` (1.5) | Walls from both banks leaving an opening `gap` wide, centered on `x`. Bump. |
| `spinner` | `length` (8), `speed` (1 rad/s, sign = direction, max 2.5), `phase` (radians), `arms` (1; 2 = a cross), `spikes` (false) | Paddle arm turning around a post. Knocks rafts around. **With `"spikes": true`, touching an arm = back to checkpoint.** |
| `wall` | `length` (6), `travel` (6), `period` (4 s), `phase` (0..1), `thickness` (1) | Floating barrier sliding across the river, `travel` meters end to end. Bump. |
| `crusher` | `size` (5), `period` (4.5 s), `hold` (1 s), `phase` (0..1) | Square press that hovers, warns (shadow grows for 1.2 s), slams down, holds, rises. **Caught under it = back to checkpoint.** Solid while down. |
| `mine` | `r` (0.9), `orbit` (0), `speed` (1), `phase` | Spiky float; with `orbit` it circles that radius. **Touch = back to checkpoint.** |
| `spikelog` | `length` (6), `angle` (0°) | Spiked log lying across the river, centered on `x`. `angle` tilts it (+ = right end further downstream, max ±50). Its end may poke up to 3 m into a bank, so a log from a bank is `x` = ±(width/2 − length/2 + 1). Spikes reach 1 m from the log. **Touch = back to checkpoint.** |
| `mace` | `r` (1.1), `travel` (9), `period` (3.2 s), `phase` (0..1) | Spiked ball on a chain swinging across the river under a beam, `travel` meters end to end. **Touch = back to checkpoint.** |

### Spiked banks

`"spikes": [{ "from": 60, "to": 110, "side": "left" | "right" | "both" }]`
lines that stretch of bank with spikes: a raft whose rim gets within 0.75 m
of it goes back to the checkpoint, so the usable river is 0.75 m narrower on
each spiked side. Ordinary banks just bounce. Keep spikes off s = c-2 .. c+14
around every checkpoint (rafts respawn there) and off the first 25 m.

Hazards (crusher, mine, spikelog, mace, spiky spinner) may not sit within 14
m after a checkpoint or within 25 m of the start. Everything must stay inside the banks, and there
must always be an opening of at least 6.3 m past the static things.
