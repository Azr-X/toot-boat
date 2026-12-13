# PROJECT BRIEF — "Toot Boat"

GOAL
A local party game in the browser, like Jackbox. The TV shows the
game; friends join on their phones and use them as controllers.
Players share a round raft on a water obstacle course. The only way
to move is farting: each fart pushes the raft AWAY from that player's
seat, so the team must coordinate to steer. Funny, chaotic, simple.
It must look and feel much better than LanPlay's "Puff River"
(which uses plain boxes and flat visuals).

TECH
- Node.js + Express + Socket.io, runs locally on my laptop (same Wi-Fi)
- /tv page: Three.js + cannon-es; all physics runs here only
- /play page: phone controller, plain HTML/CSS/JS
- TV is a TCL Android TV: the /tv page must run well in a TV browser
  or via Chrome tab casting. Keep performance light (target 60fps,
  low-poly models, no heavy post-processing)
- Number of rafts must NOT be hardcoded (needed for team mode)

LOBBY
- /tv creates a room with a 4-letter code and a QR code linking to
  http://<local-IP>:<port>/play?room=CODE (print local IP on start)
- Players enter a name, get a color, character and seat
- TV shows joined players, mode select, level select, START button
- Players can rejoin if their phone disconnects

PHONE CONTROLLER
- Full screen, mobile-first, one giant FART button in player's
  color (hold for a stream, short cooldown)
- Shows team color, vibrates + 💨 animation on press
- Only sends input events, no game logic

GAMEPLAY
- Each fart = force applied at the player's seat, pushing the raft
  away from that seat
- Spikes/crushers = reset to last checkpoint; walls/rocks just bump
- Timer at top, finish line, results screen with times

GAME MODES
- Co-op: all players on one raft (2–4 players)
- Team Race: 2 rafts (red vs blue), up to 4 players each, same river.
  Rafts can collide and push each other. First across wins.
  Pick team in lobby + auto-balance button.
  Camera: follow both rafts, or split-screen (setting)

LEVELS (data-driven)
- Each level is a JSON file in /levels: track segments + obstacles
- Reusable obstacle library: spinner, crusher, moving wall, narrow
  gap, spiked mines
- 3 levels of increasing difficulty

LOOK & FEEL (high priority)
- Bright cartoon style, soft lighting, toon shading, warm colors
- Chunky original animal characters with big eyes, idle wobble,
  squash & stretch on each fart, scared/happy expressions
- Every fart: colored puff particles, raft bounce, light camera
  shake, random fart sound (vary per player)
- Water with foam trail, splashes on impact, gentle waves
- Juicy UI: bouncy buttons, big readable names, confetti at finish
- Funny extras later: slow-mo when falling in, "worst fart" replay

BUILD ORDER — stop and let me test after each step
1. Server + lobby + phones joining (verify phone → TV events)
2. One raft on water moving from fart presses; tune physics to feel fun
3. Track, obstacles, checkpoints, timer, finish line
4. JSON level loader + obstacle library + 3 levels
5. Team Race mode with 2 rafts
6. Look & feel polish pass: characters, effects, sounds, UI

Keep the code clean and modular. Add a README explaining how to
run it and how to open it on the TV.

# DEV NOTES
- Laptop has several interfaces (wlp0s20f3 Wi-Fi, tailscale0, docker0).
  The server must pick the Wi-Fi LAN IP for the QR code, not
  tailscale/docker, and print all candidates on start.
- Node 22 available.
- Remote testing (user off the home Wi-Fi, 2026-12-02): Cloudflare quick
  tunnel via the cf CLI: `cf tunnels quick-start http://localhost:3000`
  (prints a https://*.trycloudflare.com URL; dies with the process).
  The QR / invite link follows the hostname a page was opened at
  (server/handlers.js publicOrigin: x-forwarded-host/host, not localhost or
  a bare IP), so a room made through the tunnel invites through it.
  PUBLIC_URL env forces the link.
- Zoom (user asked 2026-12-02): Phone Only game has − / + buttons on the
  left edge and two-finger pinch on the river; 0.75x..2.2x, saved in
  localStorage 'tb.zoom'. GameView.setZoom -> ChaseCam.userZoom (height,
  distance, look-ahead) + fog/far plane pushed back. TV: - / = keys.

# DECISIONS (agreed with user, 2026-12-02)
- TV display: HDMI from laptop OR the TV's own browser over local
  Wi-Fi. So the /tv page must survive a weak TV GPU and an older
  browser: esbuild bundles to ES2019, quality scales down
  automatically when FPS drops, and every lobby control works with a
  TV remote (D-pad arrows + OK). The first player to join (VIP 👑)
  can also pick mode/level and press START from their phone.
- Steering (revised 2026-12-02): players SCOOT around the raft rim
  with hold-to-move ↺ / ↻ buttons on the phone, under the FART button,
  OR by sliding the thumb while holding FART. A slide means "walk to
  the spot on the rim my thumb points at" in SCREEN space (right = to
  the right side of the raft as seen on TV), the shorter way round,
  stopping within ~11°. NOT left=↺/right=↻: that felt reversed for
  some seats (user reported it). Phone sends 'st' {x,y} (16 directions,
  trailing anchor, 22px deadzone); TV maps it with Crew.stickDir(id,
  stick, viewRotation). In 3D, viewRotation = raft yaw vs camera.
  Slide beats buttons.
  They can never pass a neighbour: each moves only within the gap to
  the players either side (min gap ~34°). Seating order never changes.
  A fart pushes straight away from the seat through the center: NO
  spin from farts (the raft still spins from collisions). Aiming =
  moving. Logic: client/tv/game/Crew.js (tested in test/crew.test.js).
  Levels may add optional current zones (calm pools, rapids) in JSON.
- Fart button: gas meter. Hold = continuous stream while the meter
  drains; release refills. Empty tank = ~1s "out of gas" cooldown.
  Gas logic runs on the TV (phones only send press/release); the TV
  sends the gas level back to the phone for display.
- Sounds: synthesized with Web Audio in code (no audio files);
  pitch/texture varies per player. TV only; phones vibrate.
- Camera (planned for step 2): third-person chase cam behind and
  above the raft, looking downstream. Default high angle (~45° pitch,
  whole crew + course ahead visible); low dramatic angle for start,
  finish and near crushers. Follows the RIVER direction, not the raft's
  spin, so the raft turns under it. Soft lag, small shake on farts,
  pulls back in rapids. Fog limits draw distance (TV perf). Smoke near
  the camera fades so it never blocks the view. Race: wide framing of
  both rafts, or one chase cam per raft in split screen. Same kind of
  view as the reference clips the user shared, but our own art: own
  animals, raft and obstacle designs.
- Fart visuals: soft colored gas/smoke clouds in the player's color
  (no hard outlines, grow as they fade), billowing from BEHIND the
  character. Not bubbles. In 3D: soft billboard sprite particles.

- Phone Only mode + server physics (requested 2026-12-02), in 3 phases,
  stop after each for user test on real phones:
  1. Physics on the server (DONE, waiting for test). 2. Phone Only mode:
  a phone creates the room, every phone renders the 3D game following its
  own raft, light graphics preset. 3. Landscape layout: full-screen game,
  semi-transparent FART bottom-right, small HUD, "rotate your phone"
  overlay, Fullscreen + orientation lock (Android), PWA manifest.
  Server runs on the laptop only for now (no online hosting). PWA install
  needs HTTPS: plan an optional Cloudflare tunnel in phase 3.
- TV race camera: one view that pulls back to fit both rafts; splits into
  side-by-side halves (Team Red left) when rafts are > 26 m apart, merges
  under 18 m. Replaces the old Follow/Split lobby setting.
  Split was "a little confusing" (user, 2026-12-03): now no hard cut (each
  half starts as its crop of the shared view via setViewOffset and glides
  to its own chase cam in 0.7 s, merge = same backwards; CameraRig.views),
  split only after 0.5 s apart and lasts >= 3 s (no flicker), and each half
  has a team-colored frame + tag "RED · 1st · +24 m" (GameScreen halves).
- Walk buttons: two curved arcs hugging the TOOT button (↺ left, ↻ right),
  SVG, only the arcs take touches (client/play/ScootRing.js).
- Phone Only screen: PORTRAIT (recommended to user 2026-12-02 after they
  asked "portrait to see ahead, or landscape to see both teams?"; built
  that way, user to confirm). River runs up the screen, camera higher and
  wider FOV on tall screens, TOOT + arcs bottom-right, no rotate overlay,
  fullscreen + portrait lock on Android. Race strip at the top shows every
  raft's progress (instead of landscape for "seeing both teams").
- Race rules (step 3, 2026-12-02): 4 s countdown (1 s get-ready so slow TVs
  catch up, then 3-2-1-TOOT!), crews can walk but not toot before GO.
  Hazards (crusher, mine) send the raft back to its last checkpoint with
  2 s of blinking immunity; rocks/walls/spinners/gaps only bump. River
  current pushes downstream (level/segment `current`). Banks are not
  physics bodies: the sim pushes rafts back inside the river (Track
  projection), no snagging in bends. Co-op: results 2.5 s after the finish.
  Race: first across wins, others get 15 s, then results. 12 min cap (was 8; longer maps 2026-12-03).
  Results card on TV (remote: Play again / Lobby) and phones (VIP buttons);
  the match keeps running under the results. Play again = GAME_START from
  the results phase. roster.round changes every start (screens rebuild).
- Step 6 juice (2026-12-02, user: "go step 6 while i test"; built in a
  scratch copy and merged in one go so the user's live test didn't reload
  on every save): hazard hit = raft sinks on the spot (0.7 game s, crew
  flailing) while (co-op only; races skip it since 2026-12-12 so the other team
  plays on) the WHOLE game drops to 0.3x for 0.9 s real (server
  timeScale; snapshots carry real clock `t` for interpolation and game
  clock `o` for obstacles), letterbox bars + whoosh, then respawn + ghost.
  Crews look scared near mines / active crushers, cheer at checkpoints and
  the finish (confetti + crowd). Camera mood: low angle near the finish,
  crushers, in slow-mo and replays; backs off in rapids. Awards in results:
  Worst fart = the crew's last toot <= 3 s before a hazard hit (else the
  longest toot >= 1 s), Gassiest = most seconds of gas. Results flow: the
  worst fart replays first (clients keep 100 s of raw snapshots; 0.75x,
  deeper fart pitch, REPLAY banner, Skip = OK on the remote), then the
  results card + paper confetti. Phones in TV mode get a brag line.

- Maps overhaul (2026-12-03, user after playing Lazy Lagoon: "too short,
  very less obstacles, no edge spikes ... we need much better maps"; shared a
  trailer of a similar raft game for genre ideas, NOT to copy). New deadly
  things, all with the same white spikes + red bands: spiked banks (level
  `spikes: [{from, to, side}]`, rim within 0.75 m = reset), `spikelog`
  (spiked log across part of the river, may poke 3 m into a bank),
  `spinner` with `spikes: true` / `arms: 2` (spiky cross), `mace` (spiked
  ball swinging across under a gantry). Levels rebuilt 2-3x longer and
  denser (designed by parallel agents with scripts/level-map.mjs).
- TV picture (2026-12-03, user: 65" TCL + TV Bro looked soft): TVs now get
  antialiasing (?aa=0 off), render up to 1080p device pixels (old cap of
  1.5 DPR gave 1440x810 on a 960-wide 2x TV browser), and auto quality
  judges fps against the measured refresh rate (50 Hz / 30 fps capped
  browsers used to sink to half resolution forever). TV sends 'tv:perf'
  every 5 s; laptop reads GET /debug/perf (local only), D panel shows it.

# ARCHITECTURE
- Plain JavaScript, ES modules everywhere ("type": "module").
- server/: Express + Socket.io. In-memory rooms. Server owns the room
  and game-phase state machine (lobby → playing → results → lobby) AND
  runs the game simulation while playing (server/Match.js): fixed 60 Hz
  steps, snapshots at 30 Hz to the room's `CODE:view` channel (the TV),
  gas/crew/vibrate feedback straight to phones. Inputs ('in', 'mv',
  'st') go into the match and are still relayed to the TV (lobby smoke,
  debug log). Single source of truth.
- shared/sim/: the simulation, pure JS + cannon-es, no DOM: Simulation.js
  (one match: world, level, rafts, events), RaftSim.js (crew + gas tanks +
  body per raft), Crew.js, Gas.js, physics.js (flat world: linearFactor
  1,0,1, angularFactor 0,1,0), level.js (obstacle bodies + beach balls;
  kinematic spinner arms / walls, crusher solid only while down),
  snapshot.js (compact encode/decode, event list), tuning.js (game-feel
  spec; room.tuning holds live values, TV's T panel sends 'tv:tuning').
- levels/*.json: the levels (format in levels/README.md). Registered in
  shared/levels/index.js (LEVEL_LIST; protocol LEVELS re-exports it).
  shared/levels/track.js: Track = river centerline sampled every 1 m from
  straight/curve segments (s = meters downstream, x = meters right);
  point(s, x), project(x, z, hint) -> s/lateral/heading/width/flow,
  vh = smoothed heading for cameras + viewRotation. obstacles.js: the
  obstacle library as pure math (defaults, placement, spinner/wall/crusher/
  mine/mace motion as functions of match time t, spikeGap = raft rim to
  the deadly part, bankSpikes), shared by server physics, client models
  and the crews' fear. validate.js: level rules (used by npm test and
  scripts/level-map.mjs, which also draws a top-down SVG/PNG map).
- client/game/: the 3D renderer, reusable by TV and (phase 2) phones.
  GameView.js draws snapshots (no physics): SnapshotBuffer interpolates
  50 ms in the past (?interp=ms to change), extrapolates briefly if late;
  events trigger sounds, squash, splashes, shake right away. Keeps 100 s
  of raw snapshots: playReplay({from, to, raft}) replays a stretch through
  its own SnapshotBuffer (sampleAt) with a virtual clock. Effects run at
  game speed (snapshot time scale x replay speed); camera at real speed. view/: Water
  (shader + JS waveHeight), Particles (point-sprite smoke/foam), Critter
  (merged low-poly animals), RaftView, River (water ribbon, banks, trees,
  checkpoint flags, finish arch, balls), Obstacles (models posed from the
  shared obstacle math + interpolated match clock), themes (meadow/jungle/
  canyon), ChaseCam (follows the river's smoothed heading; portrait =
  higher + wider), CameraRig (merged/split), Labels, Quality (auto render
  scale). RaceHud.js + hud.css (timer, progress strip, countdown, toasts,
  results card, slow-mo letterbox, worst-fart replay banner, awards,
  confetti: present(results, game, opts)). Sound.js (Web Audio farts + race
  sounds, slow-mo whoosh, crowd, rewind), tuning.js (sim + camera values, localStorage). Viewport3D.js
  (renderer + sizing + auto quality, shared by TV and phones).
- shared/: also constants (protocol events, modes, teams, colors, seats).
- client/tv, client/play: page code, bundled by esbuild into
  public/build/ (ES2019). client/common: socket + DOM helpers.
- Modes are data: MODES[mode].rafts gives the raft count; seats are
  computed per raft from team membership. Never hardcode 1 or 2 rafts.
- Identity: server issues playerId + token; phone keeps them in
  localStorage and rejoins with them. TV keeps code + hostToken in
  localStorage. If the server restarted, it recreates the room and
  players from those, so a dev restart does not break a session.
- Build id: server sends 'hello' {build} on every connect; a page that
  reconnects to a different build reloads itself (phones that slept
  through an update otherwise kept old controller code — user hit this).
- Sockets prefer the websocket transport for low lag.
- `npm run dev` = server with --watch + esbuild watch + browser
  live reload. `npm start` = build once and serve.
- Tests: `npm test` (node:test) covers room logic, crew logic, a socket
  test (TV + phones join, server sim moves the raft, rejoin), level checks
  for every level file, track math and race rules (countdown, checkpoint,
  hazard reset, finish, results) on a fixture level.
- Debug: /tv?debug exposes window.__game (the GameView).

# STATUS
- Step 1 done (2026-12-02): server, lobby, phones joining, rejoin,
  team pick + auto-balance, VIP start, D-pad nav, debug log (D key).
- Seat geometry lives in shared/seats.js (seat 0 on the left, then
  clockwise); the sim uses it so the phone sketch stays correct.
- Phone feedback: server sends FX { type: 'gas' | 'vibrate' | 'crew' }.
  'crew' angles are sent already view-rotated (seat angle +
  raft.viewRotation) so the phone sketch matches the screen.
- Step 2 built (2026-12-02): 3D practice pond. User has played it
  (race mode too); feel tuning still open. T = tuning panel, R = respawn.
- Phase 1 (server physics + TV split-screen) built 2026-12-02.
- Phase 2 (Phone Only) built 2026-12-02, merged with phase 3's landscape
  layout to go faster (user asked to expedite). settings.display =
  'tv' | 'phones' (lobby toggle on TV and VIP phone). Phone "No TV? Create
  a room" -> 'p:create'. Join replies carry invite { joinUrl, qrSvg }; the
  phone lobby shows code + QR + Share in phones rooms. In phones rooms the
  server also emits snapshots to CODE:phones; client/play/screens/
  PhoneGameScreen.js draws GameView({ follow: own raft, preset: 'phone' })
  via client/game/Viewport3D.js (shared with the TV), TOOT + arcs
  bottom-right, HUD top, rotate overlay in portrait, fullscreen +
  orientation lock on START/tap (client/play/landscape.js). Phones play
  fart sounds too. A Phone Only room lost in a server restart is recreated
  by the first phone that rejoins (join payload phones: true).
  Still to do from phase 3: PWA manifest + icons (needs HTTPS tunnel).
- Steps 3 + 4 built together (2026-12-02, user: "go step 3", asked for maps
  in parallel): river tracks, obstacle library, checkpoints, timer, finish,
  results, 3 levels (Lazy Lagoon / Rumble Rapids / Doom Gorge, designed by
  parallel agents with scripts/level-map.mjs) + Practice Pond (free play).
  Phone Only switched to portrait. Waiting for user test.
- Step 6 built (2026-12-02): moods, sinking + slow-mo, confetti, camera
  moods, awards, worst-fart replay. Waiting for user test.
- Maps overhaul + TV picture + split-screen clarity built 2026-12-03
  (scratch copy, merged in one go). Levels: Lazy Lagoon 468 m / 43
  obstacles, Rumble Rapids 660 m / 64, Doom Gorge 705 m / 65 (a planning
  bot needs ~4.5-5 min on it). Crusher presses hide while the camera is
  inside one (Obstacles.unblock). Waiting for user test; then read
  /debug/perf from the TCL TV to tune quality.
- 2026-12-12 (6 players, TCL + TV Bro, choppy at start then eased):
  Quality now saves its level ('tb.quality') and starts there, drops
  faster when far too slow; GameView.warm precompiles shaders at start.

# BACKLOG (do NOT build yet)
- "Fart Sumo" arena mode (requested 2026-12-02). User: "Build it only
  after we are at a good point with initial goal" (original brief steps
  3–6 + Phone Only phases). Spec:
  - New level type in JSON: `arena` instead of `track`.
  - 2 rafts (team vs team) in a pool with drop-off edges; falling off
    loses the round; best of 5.
  - Obstacles to hide behind or block rams: rocks, pillars, bumper walls
    that bounce rafts back.
  - Arena edge shrinks after 60 seconds to force action.
  - Pickups (toggle in settings): Super Fart (one strong burst), Anchor
    (heavier, harder to push, 10 s).
  - 2–3 arena maps with different obstacle layouts.
  - Works in TV mode and Phone Only mode.
  Design notes for when we get there: rounds/score live in the server sim
  (shared/sim), level data in shared/levels with a `type` field; the
  existing camera rig already frames 2 rafts.
