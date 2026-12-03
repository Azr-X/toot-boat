import { randomBytes, randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, LIMITS } from '../shared/protocol.js';

// Codes that read as words we don't want on a family TV.
const BLOCKED_CODES = new Set(['ANUS', 'ARSE', 'CUNT', 'DAMN', 'DICK', 'FUCK', 'HELL', 'JERK', 'NAZI', 'PISS', 'POOP', 'SHAT', 'SHIT', 'SLUT', 'TWAT', 'WANK']);

export function randomToken() {
  return randomBytes(12).toString('base64url');
}

export function randomPlayerId() {
  return 'p_' + randomBytes(5).toString('base64url');
}

export function randomRoomCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < LIMITS.codeLength; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  } while (BLOCKED_CODES.has(code));
  return code;
}

export function isValidRoomCode(code) {
  return typeof code === 'string' && code.length === LIMITS.codeLength && [...code].every((ch) => ROOM_CODE_ALPHABET.includes(ch));
}

export function normalizeRoomCode(code) {
  return String(code || '').trim().toUpperCase();
}
