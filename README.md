# Toot Boat 💨🛟

A local party game in the browser. The TV shows a round raft on a water
obstacle course; everyone joins on their phone and uses it as a controller.
The only way to move is farting: each toot pushes the raft away from that
player's seat, so the crew has to coordinate to steer.

Everything runs on your laptop. Nothing goes to the internet.

## Run it

You need Node.js 22 or newer, and the laptop, TV and phones on the same Wi-Fi.

```bash
npm install
npm start          # build once and serve
# or, while changing code:
npm run dev        # rebuilds on save and reloads open pages
```

The terminal prints the addresses to use:

```
  💨  TOOT BOAT is running

  TV      http://192.168.0.148:3000/tv
  Phones  scan the QR code on the TV, or open http://192.168.0.148:3000/play
  Laptop  http://localhost:3000/tv  (HDMI: open this and press F11)
```

Use a different port with `PORT=3001 npm start`.

### On Windows

Same steps in PowerShell or cmd. Install Node.js 22 LTS from nodejs.org,
then `npm install` and `npm start` in this folder. When Windows Firewall
asks, allow Node.js on **Private networks**, or the phones cannot connect.
Never copy `node_modules` from another computer: run `npm install` fresh.
Setting a variable differs by shell:

```powershell
$env:PORT=3001; npm start           # PowerShell
set PORT=3001 && npm start          # cmd
```

## Two ways to play

- **TV mode** (default): the game shows on the TV, phones are controllers.
  Open the TV page, scan the QR code with each phone.
- **Phone Only** (no TV): every phone shows the game and is the controller.
  On one phone open the `Phones` address from the terminal (or the laptop's
  `/play` page), type a name and tap **No TV? Create a room**. Friends scan
  the QR code on that phone, or type its room code. The VIP picks the mode
  and taps START. Hold the phone upright: the river runs up the screen so
  you see what's coming. On Android it goes full screen.

The laptop still runs the server in both modes, on the same Wi-Fi. The VIP
can switch a room between the two with the **Screen: TV / Phones** buttons
(the TV has the same switch in its lobby).

## Play from anywhere (no shared Wi-Fi)

Run a temporary Cloudflare tunnel next to the server (no account needed):

```bash
cf tunnels quick-start http://localhost:3000      # or: cloudflared tunnel --url http://localhost:3000
```

It prints an address like `https://something.trycloudflare.com`. Open
`/tv` or `/play` on that address from any network. Rooms made through it put
that address in their QR code, so friends can join from anywhere. Steering
lags a little more than on the same Wi-Fi. The address changes every time,
and anyone with it can open the game. Stop the tunnel (Ctrl+C) when done.
`PUBLIC_URL=https://... npm start` forces the QR address.

## Put it on the TV

Pick one.

**A. HDMI cable (best picture, no lag).** Plug the laptop into the TV, open
`http://localhost:3000/tv` in Chrome and press `F11` for full screen. If the
TV is a second screen, drag the window onto it first.

**B. The TV's own browser (no cable).** On the TCL Android TV, open a browser
app (if it has none, install one from the Play Store, such as TV Bro) and type
the `TV` address from the terminal, for example
`http://192.168.0.148:3000/tv`. The page scales itself to any screen size.

**C. Cast a Chrome tab.** Works, but casting adds roughly half a second of
lag between a phone press and the TV, which makes steering harder.

The TV page remembers its room, so reloading it or restarting the server
keeps the same room code and the phones reconnect on their own.

### TV remote

- Arrow keys move the yellow highlight, OK presses the button.
- In Team Race, highlight a player card and press OK to move them to the
  other team.
- The first phone to join is the VIP 👑. The VIP can change mode and level
  and press START from their phone, so nobody needs the remote.
- Sound needs one key press or click on the TV page first (browser rule).
  OK on the remote counts.

### Laptop keys on the TV page

- `T` opens the tuning panel: thrust, drag, gas, walk speed, camera. Changes
  apply live (the game-feel values are sent to the server, which runs the
  physics) and are saved in that browser.
- `R` puts the rafts back at the start.
- `D` shows the input log, plus the frame rate, the screen's refresh rate,
  the resolution the game draws at and the TV's graphics chip. The laptop
  can read the same report at `http://localhost:3000/debug/perf`.
- Add `?quality=low` (or `medium`, `potato`) to the TV address to force
  lower graphics on a slow TV, or `?aa=0` to turn off edge smoothing.

### Picture quality on a big TV

The game draws at up to 1080p with smoothed edges. If the TV can't keep up,
it lowers the resolution a step at a time, judged against the TV's real
refresh rate (50 Hz TVs and browsers capped at 30 fps are fine). For the
sharpest picture use the HDMI cable (option A): a laptop GPU draws full
1080p easily, while a TV's own browser has a weak chip.

In Team Race the TV shows one view that pulls back to fit both rafts. When
they stay far apart it splits: Team Red on the left, Team Blue on the right.
The split glides in from the shared view (no jump), each half gets its
team's colored frame and a tag with its place and the gap in meters
(`RED · 1st · +24 m`), and it stays split for a few seconds at least before
merging back when the rafts come together.

## Levels and racing

Pick a level in the lobby (TV or the VIP's phone):

| Level | | |
| --- | --- | --- |
| Lazy Lagoon | ● | Meadow river, about 2 minutes. Learn to steer, then meet each kind of spike once. |
| Rumble Rapids | ●● | Jungle rapids, about 3 minutes: spiked chutes, a mine field, spinning spiky crosses, mace alley. |
| Doom Gorge | ●●● | Narrow spiked canyon, about 5 minutes: crusher gauntlet, mace narrows, fast chute. |
| Practice Pond | | No timer: mess around and bump beach balls. |

- After a 3-2-1 countdown, get your raft to the 🏁 finish arch.
- Rocks, walls, plain spinners and gaps just bump you. Anything with
  **white spikes** sends you back to your last checkpoint (the yellow flags):
  spiked banks, spiked logs, spiky mines, spiky spinners and swinging
  maces. So do **crushers**.
- A crusher's shadow grows on the water before it slams.
- Fast water (rapids) carries you along; calm pools let you regroup.
- Co-op: beat your best time. Team Race: first raft across wins; the other
  team gets 15 seconds to finish.
- Hitting a mine or crusher: the raft sinks in slow motion while the crew
  flails, then pops back at the checkpoint (blinking for 2 seconds).
- At the end the game replays the **worst fart**: the toot that steered the
  crew into a mine or crusher (or else the longest one), in slow motion.
  Press OK on the remote (or Skip on the phone) to skip it.
- The results show times, how often each crew got sent back, the worst fart
  and the gassiest player. **Play again** (TV remote or the VIP's phone)
  restarts the same level.

Make your own level: copy a file in `levels/`, edit it (format in
[levels/README.md](levels/README.md)), add it to `shared/levels/index.js`,
and check it with `node scripts/level-map.mjs levels/yours.json`, which
prints any problems and draws a top-down map.

## Join on a phone

Scan the QR code on the TV with the phone camera, type a name and press JOIN.
Use the arrows to change your animal and color. If the phone locks or drops
off the Wi-Fi, opening the page again puts you back in your seat.

In the game:

- **Hold TOOT** to fart. It pushes the raft straight away from where you sit.
- **Slide your thumb while holding TOOT** to walk around the rim toward
  where you point: slide right and your character heads for the right side
  of the raft on the TV, slide up and it heads for the top. Bring your thumb
  back to stop.
- **Or hold the curved ↺ / ↻ buttons** around TOOT to walk
  counter-clockwise / clockwise.
- You can't climb past the players next to you, so move into the gap
  between them to aim your push.
- The little raft at the top shows where everyone sits and which way your
  toot pushes.

Phone Only: zoom out to see more river with the − / + buttons on the left,
or pinch with two fingers. On the TV page, `-` and `=` do the same.

Testing on a laptop instead of a phone: Space toots, ← and → scoot.

Android phones vibrate on every toot. iPhones don't allow web pages to
vibrate, so they skip that part.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Phone can't open the page | Make sure it's on the same Wi-Fi, not mobile data or a guest network. Guest networks usually block devices from seeing each other. |
| QR code points to the wrong address | The server guesses the Wi-Fi address and lists the others it found. Restart with `HOST_IP=<address> npm start`. |
| Still can't connect | A firewall may be blocking port 3000. On Ubuntu: `sudo ufw allow 3000/tcp`. |
| Want to check the controls work | Press `D` on the TV page (or open `/tv?debug`) to see each press and release arrive, with the phones' ping. |

## How it works

```
phones (/play)  --toot, walk----->  server (Socket.io)  --snapshots 30/s-->  TV (/tv)
                <--vibrate, gas,--  runs the game:                           draws it
                   seat positions   physics 60/s
```

- The **server** keeps rooms, players, teams and the game phase
  (lobby → playing → results), and runs the game itself: cannon-es physics
  at 60 steps a second, sending a compact snapshot of every raft, crew
  member and beach ball 30 times a second.
- The **TV page** only draws: Three.js renders the snapshots, blending
  between them for smooth motion, and plays the effects (smoke, splashes,
  sounds) the server's events call for. Graphics scale down on their own
  if the TV can't keep 60 fps.
- The **phone page** sends button presses and lobby choices, and shows
  the gas meter and seat sketch the server sends back.
- A page that reconnects to a server running newer code reloads itself,
  so no phone is left running an old controller.

```
server/          Express + Socket.io, rooms, game loop (Match.js), LAN address, bundling
shared/          constants used by everything: events, modes, colors, cast, seats
shared/sim/      the game simulation (runs on the server): rafts, crew, gas, physics
shared/levels/   river geometry, obstacle library, level checks (server + clients)
levels/          the level files (JSON) + format guide
scripts/         level-map.mjs: check a level and draw its map
client/game/     the 3D renderer + race HUD: draws snapshots (TV and Phone Only phones)
client/common/   socket + DOM helpers, shared CSS
client/tv/       TV page: lobby, game screen, remote navigation, tuning panel
client/play/     phone page: join, lobby, controller
test/            npm test: room logic + real-socket end-to-end tests
```

Game modes live in `shared/protocol.js` as data (`MODES`). Each mode says how
many rafts it spawns; seats are worked out per raft from the team list, so
nothing in the code assumes one or two rafts.

## Tests

```bash
npm test
```

## Build plan

1. ✅ Server, lobby, phones joining (phone → TV events verified)
2. ✅ One raft on water moving from fart presses (practice pond)
3. 🧪 Track, obstacles, checkpoints, timer, finish line
4. 🧪 JSON level loader, obstacle library, 3 levels
5. 🧪 Team Race with 2 rafts (works on every level; polish later)
6. 🧪 Look and feel polish: scared/happy crews, slow-mo crashes, confetti,
   camera moods, awards, worst-fart replay
7. 🧪 Bigger maps: spiked banks, spiked logs, spiky spinners, maces; levels
   2–3× longer. Clearer split screen, sharper TV picture
