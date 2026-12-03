import { io } from 'socket.io-client';
import { EV } from '../../shared/protocol.js';

/** Connect to the server that served this page. WebSocket first for low lag. */
export function connect() {
  const socket = io({
    transports: ['websocket', 'polling'],
    reconnectionDelay: 400,
    reconnectionDelayMax: 2500,
  });
  // eslint-disable-next-line no-undef
  if (__DEV__) socket.on(EV.DEV_RELOAD, () => location.reload());
  // Reconnected to a server running newer code than this page: reload, so a
  // phone that slept through an update doesn't keep running the old script.
  let build = null;
  socket.on(EV.HELLO, (msg) => {
    if (build && msg?.build && msg.build !== build) location.reload();
    build = msg?.build || build;
  });
  return socket;
}

/** emit + wait for the server's ack. Rejects after `timeout` ms. */
export function request(socket, event, payload, timeout = 5000) {
  return socket.timeout(timeout).emitWithAck(event, payload);
}

/** Measure round-trip time to the server every `everyMs`; calls onRtt(ms). */
export function startPingLoop(socket, onRtt, everyMs = 2000) {
  const tick = () => {
    if (!socket.connected) return;
    const t0 = performance.now();
    socket.timeout(everyMs).emit(EV.PING, null, (err) => {
      if (!err) onRtt(performance.now() - t0);
    });
  };
  tick();
  return setInterval(tick, everyMs);
}
