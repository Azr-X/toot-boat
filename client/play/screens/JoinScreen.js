import { h, setText } from '../../common/dom.js';
import { LIMITS } from '../../../shared/protocol.js';

export class JoinScreen {
  constructor({ onJoin, onCreate }) {
    this.codeInput = h('input', {
      class: 'code',
      id: 'code',
      maxlength: String(LIMITS.codeLength),
      autocomplete: 'off',
      autocapitalize: 'characters',
      spellcheck: 'false',
      inputmode: 'text',
      placeholder: 'ABCD',
    });
    this.nameInput = h('input', {
      id: 'name',
      maxlength: String(LIMITS.nameMax),
      autocomplete: 'nickname',
      enterkeyhint: 'go',
      placeholder: 'Your name',
    });
    this.error = h('div', { class: 'error' });
    this.joinBtn = h('button', { class: 'btn primary', type: 'submit' }, 'JOIN 💨');
    this.createBtn = h(
      'button',
      { class: 'btn create', type: 'button', onclick: () => onCreate({ name: this.nameInput.value.trim() }) },
      'No TV? Create a room 📱',
    );

    const form = h(
      'form',
      {
        class: 'card',
        onsubmit: (e) => {
          e.preventDefault();
          onJoin({ code: this.codeInput.value.trim().toUpperCase(), name: this.nameInput.value.trim() });
        },
      },
      h('div', { class: 'field' }, h('label', { for: 'code' }, 'Room code'), this.codeInput),
      h('div', { class: 'field' }, h('label', { for: 'name' }, 'Name'), this.nameInput),
      this.joinBtn,
      this.error,
      h('div', { class: 'or' }, 'or'),
      this.createBtn,
    );
    this.codeInput.addEventListener('input', () => {
      this.codeInput.value = this.codeInput.value.toUpperCase().replace(/[^A-Z]/g, '');
    });

    this.el = h(
      'div',
      { class: 'screen join' },
      h('div', { class: 'mini-logo' }, [...'TOOT BOAT'].map((c) => h('span', {}, c))),
      form,
      h('div', { class: 'hint' }, 'The room code is on the TV, or on a friend’s phone.'),
    );
  }

  prefill({ code = '', name = '' }) {
    this.codeInput.value = code;
    this.nameInput.value = name;
  }

  onShow() {
    // Focus whichever field is still empty (opens the keyboard on most phones).
    setTimeout(() => (this.codeInput.value ? this.nameInput : this.codeInput).focus(), 50);
  }

  setBusy(busy) {
    this.joinBtn.disabled = busy;
    this.createBtn.disabled = busy;
    setText(this.joinBtn, busy ? 'Joining…' : 'JOIN 💨');
  }

  setError(text) {
    setText(this.error, text || '');
  }
}
