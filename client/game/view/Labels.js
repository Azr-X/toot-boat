// Player name tags floating over the characters, as plain HTML on top of
// the 3D canvas (crisp text, no texture work).

import * as THREE from 'three';
import { h, clear } from '../../common/dom.js';

export class Labels {
  /** @param {{ width: number, height: number }} o size of the layer in CSS px */
  constructor({ width, height }) {
    this.width = width;
    this.height = height;
    this.el = h('div', { class: 'labels' });
    this.tags = new Map();
    this.v = new THREE.Vector3();
  }

  /** @param {{ id, name, color, ink }[]} players */
  set(players) {
    clear(this.el);
    this.tags.clear();
    for (const p of players) {
      const tag = h('div', { class: 'tag', style: { '--pc': p.color, '--pi': p.ink } }, p.name);
      this.el.appendChild(tag);
      this.tags.set(p.id, tag);
    }
  }

  setOffline(id, offline) {
    this.tags.get(id)?.classList.toggle('offline', offline);
  }

  /**
   * @param {(id: string) => { camera, x: number, w: number }} viewOf which
   *   viewport shows this player (x, w = fractions of the screen width)
   * @param {(id: string, out: THREE.Vector3) => THREE.Vector3} headOf
   */
  update(viewOf, headOf) {
    for (const [id, tag] of this.tags) {
      const view = viewOf(id);
      const v = headOf(id, this.v).project(view.camera);
      if (v.z > 1 || v.z < -1 || v.x < -1.05 || v.x > 1.05) {
        tag.style.visibility = 'hidden';
        continue;
      }
      tag.style.visibility = '';
      const x = (view.x + ((v.x + 1) / 2) * view.w) * this.width;
      const y = ((1 - v.y) / 2) * this.height;
      tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
}
