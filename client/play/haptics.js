// Phone vibration. Android browsers support it; iPhones ignore it silently.

const can = typeof navigator !== 'undefined' && 'vibrate' in navigator;
const vibrate = (pattern) => {
  if (!can) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* blocked until the first user tap */
  }
};

let streamTimer = null;

export const haptics = {
  supported: can,
  tap(ms = 30) {
    vibrate(ms);
  },
  pattern(p) {
    vibrate(p);
  },
  /** A rumbling buzz while the fart button is held. */
  startStream() {
    vibrate(45);
    clearInterval(streamTimer);
    streamTimer = setInterval(() => vibrate(30), 110);
  },
  stopStream() {
    clearInterval(streamTimer);
    streamTimer = null;
    vibrate(0);
  },
};
