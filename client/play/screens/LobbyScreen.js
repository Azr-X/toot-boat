// Phone lobby: your character, team, seat, a practice button, (for the
// VIP) mode/level/screen/START controls, and in Phone Only rooms an invite
// card with the code and QR so friends can join.

import { h, clear, setText } from '../../common/dom.js';
import { MODES, MODE_IDS, LEVELS, PHASE } from '../../../shared/protocol.js';
import { colorById, characterById, TEAMS } from '../../../shared/palette.js';
import { FartButton } from '../FartButton.js';
import { miniRaft, teamVars } from '../ui.js';

export class LobbyScreen {
  constructor({ actions }) {
    this.actions = actions;

    this.avatar = h('div', { class: 'avatar' });
    this.nameEl = h('div', { class: 'name' });
    this.seatEl = h('div', { class: 'seat' });
    this.raftSlot = h('div', {});
    this.charVal = h('span', { class: 'val' });
    this.colorVal = h('span', { class: 'val' });
    const stepper = (valEl, what) =>
      h(
        'div',
        { class: 'stepper' },
        h('button', { class: 'btn', 'aria-label': `Previous ${what}`, onclick: () => actions.cycle(what, -1) }, '◀'),
        valEl,
        h('button', { class: 'btn', 'aria-label': `Next ${what}`, onclick: () => actions.cycle(what, 1) }, '▶'),
      );

    const meCard = h(
      'div',
      { class: 'card' },
      h('div', { class: 'me' }, this.avatar, h('div', { class: 'who' }, this.nameEl, this.seatEl), h('div', { class: 'spacer', style: { flex: '1' } }), this.raftSlot),
      h('div', { class: 'steppers' }, stepper(this.charVal, 'character'), stepper(this.colorVal, 'color')),
    );

    // Team picker (multi-raft modes only)
    this.teamBtns = TEAMS.map((t) =>
      h('button', { class: 'btn', style: teamVars(t.id), onclick: () => actions.setTeam(t.id) }, `${t.name}`, h('span', { class: 'n' })),
    );
    this.teamCard = h('div', { class: 'card' }, h('h3', { class: 'section-title' }, 'Pick your team'), h('div', { class: 'teams' }, this.teamBtns));

    // Practice
    this.practiceBtn = new FartButton({ small: true, onChange: (down) => actions.input(down) });
    this.practiceCard = h(
      'div',
      { class: 'card practice' },
      this.practiceBtn.el,
      (this.practiceTxt = h('div', { class: 'txt' }, 'Hold to practice. Your card on the TV puffs when you toot.')),
    );

    // VIP controls
    this.modeBtns = MODE_IDS.map((id) => h('button', { class: 'btn', dataset: { mode: id }, onclick: () => actions.vipSettings({ mode: id }) }, MODES[id].name));
    this.levelVal = h('span', { class: 'val' });
    this.startBtn = h('button', { class: 'btn primary', onclick: () => actions.start() }, 'START!');
    this.startHint = h('div', { class: 'start-hint' });
    this.vipCard = h(
      'div',
      { class: 'card vip' },
      h('h3', { class: 'section-title' }, '👑 You are the VIP'),
      h('div', { class: 'row' }, this.modeBtns),
      h(
        'div',
        { class: 'stepper', style: { marginBottom: '12px' } },
        h('button', { class: 'btn', 'aria-label': 'Previous level', onclick: () => this.stepLevel(-1) }, '◀'),
        this.levelVal,
        h('button', { class: 'btn', 'aria-label': 'Next level', onclick: () => this.stepLevel(1) }, '▶'),
      ),
      this.startBtn,
      this.startHint,
    );
    this.displayBtns = [
      ['tv', '📺 TV'],
      ['phones', '📱 Phones'],
    ].map(([id, label]) => h('button', { class: 'btn', dataset: { display: id }, onclick: () => actions.vipSettings({ display: id }) }, label));
    this.vipCard.insertBefore(h('div', { class: 'row display-row' }, h('span', { class: 'lbl' }, 'Screen'), ...this.displayBtns), this.startBtn);

    // Invite (Phone Only): code + QR + share.
    this.inviteCode = h('div', { class: 'invite-code' });
    this.inviteQr = h('div', { class: 'invite-qr' });
    this.shareBtn = h('button', { class: 'btn', onclick: () => this.share() }, 'Share link');
    this.inviteCard = h(
      'div',
      { class: 'card invite' },
      h('h3', { class: 'section-title' }, '📱 No TV: everyone plays on their phone'),
      h('div', { class: 'invite-row' }, this.inviteQr, h('div', { class: 'col' }, h('span', { class: 'lbl' }, 'Room code'), this.inviteCode, this.shareBtn)),
    );
    this.waiting = h('div', { class: 'waiting' });
    this.noticeText = h('div', {});
    this.noticeBtns = h(
      'div',
      { class: 'row notice-btns' },
      h('button', { class: 'btn primary', onclick: () => actions.start() }, 'Play again'),
      h('button', { class: 'btn', onclick: () => actions.toLobby() }, 'Lobby'),
    );
    this.notice = h('div', { class: 'card notice' }, this.noticeText, this.noticeBtns);

    this.el = h('div', { class: 'screen lobby' }, this.notice, this.inviteCard, meCard, this.teamCard, this.practiceCard, this.vipCard, this.waiting);
  }

  release() {
    this.practiceBtn.forceRelease();
  }

  onHide() {
    this.release();
  }

  stepLevel(dir) {
    const i = LEVELS.findIndex((l) => l.id === this.room?.settings.levelId);
    this.actions.vipSettings({ levelId: LEVELS[(i + dir + LEVELS.length) % LEVELS.length].id });
  }

  async share() {
    const url = this.invite?.joinUrl;
    if (!url) return;
    try {
      if (navigator.share) await navigator.share({ title: 'Toot Boat', text: `Join my Toot Boat room ${this.room.code}`, url });
      else {
        await navigator.clipboard.writeText(url);
        setText(this.shareBtn, 'Link copied!');
        setTimeout(() => setText(this.shareBtn, 'Share link'), 1500);
      }
    } catch {
      /* cancelled */
    }
  }

  update(room, me, invite) {
    this.room = room;
    this.invite = invite;
    const phones = room.settings.display === 'phones';
    this.inviteCard.style.display = phones && room.phase === PHASE.LOBBY ? '' : 'none';
    setText(this.inviteCode, room.code);
    if (invite?.qrSvg && this.inviteQr.dataset.url !== invite.joinUrl) {
      this.inviteQr.innerHTML = invite.qrSvg; // server-made SVG
      this.inviteQr.dataset.url = invite.joinUrl;
    }
    this.displayBtns.forEach((b) => b.classList.toggle('on', b.dataset.display === room.settings.display));
    const mode = MODES[room.settings.mode];
    const color = colorById(me.color);
    const character = characterById(me.character);

    this.avatar.style.setProperty('--pc', color.hex);
    setText(this.avatar, character.emoji);
    setText(this.nameEl, me.name);
    setText(this.charVal, character.name);
    setText(this.colorVal, color.name);
    this.practiceBtn.setPlayer({ color: color.hex, emoji: character.emoji });

    // Seat + raft sketch (live preview of what START will give you).
    const raftmates = room.players.filter((p) => p.connected && p.raft === me.raft && p.seat != null);
    if (me.seat != null) {
      const where = mode.rafts > 1 ? ` · ${TEAMS[me.team].name}` : '';
      setText(this.seatEl, `Seat ${me.seat + 1} of ${me.seatCount}${where}`);
      clear(this.raftSlot).appendChild(miniRaft({ players: raftmates, meId: me.id, seatCount: me.seatCount, size: 70 }));
    } else {
      setText(this.seatEl, '');
      clear(this.raftSlot);
    }

    // Teams
    this.teamCard.style.display = mode.rafts > 1 ? '' : 'none';
    const sizes = TEAMS.map((t) => room.players.filter((p) => p.team === t.id).length);
    this.teamBtns.forEach((b, i) => {
      b.style.display = i < mode.rafts ? '' : 'none';
      b.classList.toggle('on', me.team === i);
      setText(b.querySelector('.n'), `${sizes[i]}/${mode.maxPerRaft}`);
    });

    // Phase notices
    const inGame = room.phase !== PHASE.LOBBY;
    this.notice.style.display = inGame ? '' : 'none';
    if (room.phase === PHASE.PLAYING) setText(this.noticeText, '🏁 A round is on! You will join the next one.');
    if (room.phase === PHASE.RESULTS) {
      const aw = room.results?.awards || {};
      const brag = aw.worstFart?.id === me.id ? ' 💨 You did the WORST FART!' : aw.gassiest?.id === me.id ? ' ⛽ You were the gassiest!' : '';
      setText(this.noticeText, (phones ? '🎉 Round over!' : '🎉 Round over! Check the TV.') + brag);
    }
    this.noticeBtns.style.display = room.phase === PHASE.RESULTS && room.vipId === me.id ? '' : 'none';
    setText(this.practiceTxt, phones ? 'Hold to practice your toot.' : 'Hold to practice. Your card on the TV puffs when you toot.');

    // VIP
    const isVip = room.vipId === me.id;
    this.vipCard.style.display = isVip && !inGame ? '' : 'none';
    this.modeBtns.forEach((b) => b.classList.toggle('on', b.dataset.mode === room.settings.mode));
    const level = LEVELS.find((l) => l.id === room.settings.levelId) || LEVELS[0];
    setText(this.levelVal, `${level.name} ${'●'.repeat(level.difficulty)}`);
    this.startBtn.disabled = Boolean(room.startError);
    setText(this.startHint, room.startError || 'Everyone in? Smash START.');

    const vip = room.players.find((p) => p.id === room.vipId);
    this.waiting.style.display = !isVip && !inGame ? '' : 'none';
    if (phones) setText(this.waiting, vip ? `Waiting for ${vip.name} 👑 to start…` : 'Waiting to start…');
    else setText(this.waiting, vip ? `Waiting for ${vip.name} 👑 or the TV to start…` : 'Waiting for the TV to start…');
  }
}
