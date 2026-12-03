// Owns all rooms: creates codes, resumes rooms after a TV reload or a
// server restart, and cleans up abandoned rooms.

import { Room } from './Room.js';
import { randomRoomCode, isValidRoomCode, normalizeRoomCode, randomToken } from './ids.js';

// A room with no TV and no connected phones is deleted after this long.
export const ABANDONED_ROOM_MS = 15 * 60_000;

export class RoomManager {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.rooms = new Map(); // code -> Room
  }

  get(code) {
    return this.rooms.get(normalizeRoomCode(code)) || null;
  }

  create({ code, hostToken } = {}) {
    let finalCode = code;
    if (!finalCode || this.rooms.has(finalCode)) {
      do finalCode = randomRoomCode();
      while (this.rooms.has(finalCode));
    }
    const room = new Room({ code: finalCode, hostToken: hostToken || randomToken(), now: this.now });
    this.rooms.set(finalCode, room);
    return room;
  }

  /**
   * A TV coming back with the code + hostToken it saved.
   * - room exists, token matches -> same room
   * - room unknown (server restarted) and code is free -> recreate it with
   *   the same code, so the QR code on screen and phones' saved codes still work
   * - otherwise -> a fresh room
   */
  resumeForTv(code, hostToken, settings) {
    const c = normalizeRoomCode(code);
    const existing = this.rooms.get(c);
    if (existing) return existing.hostToken === hostToken ? existing : this.create();
    if (isValidRoomCode(c) && typeof hostToken === 'string' && hostToken.length >= 8) {
      const room = this.create({ code: c, hostToken });
      if (settings) room.updateSettings(settings); // keep mode/level the TV still shows
      return room;
    }
    return this.create();
  }

  /** Remove stale lobby players and abandoned rooms. Returns rooms whose state changed. */
  sweep() {
    const changed = [];
    const cutoff = this.now() - ABANDONED_ROOM_MS;
    for (const [code, room] of this.rooms) {
      const anyoneHere = room.tvSocketId !== null || [...room.players.values()].some((p) => p.connected);
      if (!anyoneHere && Math.max(room.tvLastSeen, room.lastActive || 0) <= cutoff) {
        this.rooms.delete(code);
        continue;
      }
      if (room.sweep().length) changed.push(room);
    }
    return changed;
  }
}
