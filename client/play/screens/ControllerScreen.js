// In-game controller: one giant TOOT button in the player's color, hugged
// by two curved hold-to-walk buttons for moving around the raft's rim.
// Laptop testing: Space = toot, ← / → = scoot.

import { h, clear, setText, setStyle } from '../../common/dom.js';
import { MODES } from '../../../shared/protocol.js';
import { colorById, characterById, TEAMS } from '../../../shared/palette.js';
import { FartButton } from '../FartButton.js';
import { scootRing } from '../ScootRing.js';
import { miniRaft, teamVars } from '../ui.js';

export class ControllerScreen {
  constructor({ actions }) {
    this.actions = actions;
    this.angles = {}; // live seat angles from the TV: { playerId: radians }
    // Two ways to move around the rim:
    //  - slide while holding TOOT: walk toward where your thumb points
    //    (the TV works out which way round that is for your seat);
    //  - hold ↺ / ↻: walk counter-clockwise (-1) / clockwise (+1).
    // If both happen at once, the slide wins (decided on the TV).
    this.button = new FartButton({
      onChange: (down) => actions.input(down),
      onSwipe: (stick) => actions.stick(stick),
    });
    const ring = scootRing((dir) => actions.move(dir));
    this.ccw = ring.ccw;
    this.cw = ring.cw;
    this.button.el.appendChild(ring.el);

    this.who = h('div', { class: 'who' });
    this.teamChip = h('span', { class: 'chip team-chip' });
    this.raftSlot = h('div', {});
    this.gasFill = h('div', { class: 'fill' });
    this.gas = h('div', { class: 'gas', 'aria-label': 'Gas left' }, this.gasFill);
    this.hint = h('div', { class: 'hint' }, 'Toot pushes the raft away from you. Slide while tooting to walk that way, or hold ↺ ↻.');

    this.el = h(
      'div',
      { class: 'screen controller' },
      h('div', { class: 'topbar' }, this.who, this.teamChip, h('div', { class: 'spacer' }), this.raftSlot),
      this.gas,
      h('div', { class: 'stage' }, this.button.el),
      this.hint,
    );

    this.onKey = (e) => {
      if (e.repeat) return;
      const down = e.type === 'keydown';
      if (e.key === ' ') this.button.set(down);
      else if (e.key === 'ArrowLeft') this.ccw.set(down);
      else if (e.key === 'ArrowRight') this.cw.set(down);
      else return;
      e.preventDefault();
    };
  }

  onShow() {
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
  }

  release() {
    this.button.forceRelease();
    this.ccw.release();
    this.cw.release();
  }

  onHide() {
    this.release();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    document.body.style.removeProperty('--bg');
    this.angles = {};
  }

  update(room, me) {
    this.room = room;
    this.me = me;
    const color = colorById(me.color);
    const character = characterById(me.character);
    this.button.setPlayer({ color: color.hex, emoji: character.emoji });
    setText(this.who, me.name);

    const roster = room.roster;
    const multi = roster && MODES[roster.mode].rafts > 1;
    const raft = roster?.rafts.find((r) => r.players.some((p) => p.id === me.id));

    if (multi && raft) {
      const team = TEAMS[raft.team];
      this.teamChip.style.display = '';
      setStyle(this.teamChip, teamVars(team.id));
      setText(this.teamChip, `Team ${team.name}`);
      document.body.style.setProperty('--bg', `linear-gradient(180deg, ${team.hex}55 0%, ${team.hex}99 100%), #fff3df`);
    } else {
      this.teamChip.style.display = 'none';
      document.body.style.setProperty('--bg', `linear-gradient(180deg, #fff3df 0%, ${color.hex}66 100%), #fff3df`);
    }
    this.drawRaft();
  }

  /** Live seat positions from the TV (sent while anyone scoots). */
  setCrew(angles) {
    Object.assign(this.angles, angles);
    this.drawRaft();
  }

  drawRaft() {
    const raft = this.room?.roster?.rafts.find((r) => r.players.some((p) => p.id === this.me?.id));
    if (!raft) return clear(this.raftSlot);
    const players = raft.players.map((p) => ({ ...p, angle: this.angles[p.id] }));
    clear(this.raftSlot).appendChild(miniRaft({ players, meId: this.me.id, seatCount: raft.seatCount, size: 78 }));
  }

  /** Gas level from the TV (0..1). The meter only appears once the game sends it. */
  setGas(level, empty) {
    this.gas.classList.add('live');
    this.gas.classList.toggle('empty', Boolean(empty));
    this.gasFill.style.transform = `scaleX(${Math.max(0, Math.min(1, level))})`;
  }
}
