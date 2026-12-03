// Full screen for Phone Only games, locked upright where the phone allows
// it (Android Chrome). iPhones don't allow either for web pages, so this
// quietly does nothing there.

let entered = false;

/** Must be called from a tap (browsers only allow it after a user gesture). */
export function enterFullscreen() {
  const el = document.documentElement;
  const lock = () => screen.orientation?.lock?.('portrait').catch(() => {});
  if (document.fullscreenElement) return lock();
  if (!el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => {
      entered = true;
      lock();
    })
    .catch(() => {});
}

export function leaveFullscreen() {
  try {
    screen.orientation?.unlock?.();
  } catch {
    /* not supported */
  }
  if (entered && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  entered = false;
}
