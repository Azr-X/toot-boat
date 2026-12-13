// Toot Boat server: serves the TV and phone pages and runs Socket.io.
//   npm start      build the client once, then serve
//   npm run dev    rebuild on change and live-reload open pages

import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { EV } from '../shared/protocol.js';
import { RoomManager } from './RoomManager.js';
import { attachHandlers } from './handlers.js';
import { listAddresses, pickLanAddress } from './network.js';
import { BUILD_DIR, buildOnce, watch } from './build.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Start the HTTP + Socket.io server.
 * @param {{ port?: number, dev?: boolean, build?: boolean, quiet?: boolean }} opts
 */
export async function startServer({ port = 3000, dev = false, build = true, quiet = false } = {}) {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    pingInterval: 5000, // notice dead phones fast so seats show "reconnecting"
    pingTimeout: 5000,
    maxHttpBufferSize: 64 * 1024,
  });

  const noCache = (res) => res.set('Cache-Control', 'no-cache');
  const page = (file) => (_req, res) => {
    noCache(res);
    res.sendFile(path.join(root, 'client', file));
  };

  app.disable('x-powered-by');
  app.get('/', (_req, res) => res.redirect('/tv'));
  app.get('/tv', page('tv/index.html'));
  app.get('/play', page('play/index.html'));
  app.use('/build', express.static(BUILD_DIR, { setHeaders: noCache }));
  app.use('/fonts', express.static(path.join(root, 'node_modules/@fontsource/fredoka/files'), { maxAge: '7d' }));
  app.use(express.static(path.join(root, 'public')));
  // The TVs' last perf reports. Laptop only (a tunnel adds forwarding headers).
  app.get('/debug/perf', (req, res) => {
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!local || req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip']) return res.status(403).end();
    noCache(res);
    res.json([...rooms.rooms.values()].map((r) => ({ code: r.code, display: r.settings?.display, perf: r.perf || null })));
  });

  const rooms = new RoomManager();
  let actualPort = port;
  const lanIp = pickLanAddress();
  // QR / invite link. Opened through a public hostname (e.g. a Cloudflare
  // tunnel) -> that address, so players off the Wi-Fi can join; PUBLIC_URL
  // forces one; otherwise the laptop's Wi-Fi address.
  const joinUrlFor = (code, origin = null) => {
    const base = process.env.PUBLIC_URL?.replace(/\/$/, '') || origin || `http://${lanIp}:${actualPort}`;
    return `${base}/play?room=${code}`;
  };
  // Changes on every client rebuild (and every server start). Pages learn it
  // when they connect; a page that reconnects to a newer build reloads, so
  // a phone that slept through an update never runs old code.
  let buildId = Date.now().toString(36);
  const handlers = attachHandlers(io, rooms, { joinUrlFor, buildId: () => buildId });

  let watcher = null;
  if (build) {
    if (dev) {
      watcher = await watch({
        onRebuild: () => {
          buildId = Date.now().toString(36);
          io.emit(EV.DEV_RELOAD);
        },
      });
    } else {
      await buildOnce({ dev: false });
    }
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  });
  actualPort = server.address().port;

  if (!quiet) printBanner({ lanIp, port: actualPort, dev });

  return {
    port: actualPort,
    io,
    rooms,
    matches: handlers.matches,
    async close() {
      handlers.stop();
      await watcher?.dispose();
      io.close();
      await new Promise((r) => server.close(r));
    },
  };
}

function printBanner({ lanIp, port, dev }) {
  const base = `http://${lanIp}:${port}`;
  const others = listAddresses()
    .filter((a) => a.address !== lanIp)
    .map((a) => `${a.address} (${a.iface})`);
  const lines = [
    '',
    `  💨  TOOT BOAT is running${dev ? '  [dev: live reload on]' : ''}`,
    '',
    `  TV      ${base}/tv`,
    `  Phones  scan the QR code on the TV, or open ${base}/play`,
    `  Laptop  http://localhost:${port}/tv  (HDMI: open this and press F11)`,
    '',
    `  Using ${lanIp} for phones.${others.length ? ` Other addresses: ${others.join(', ')}` : ''}`,
    `  Wrong one? Restart with HOST_IP=<address> npm start`,
    '',
  ];
  console.log(lines.join('\n'));
}

// Run when started from the command line (not when imported by tests).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dev = process.argv.includes('--dev');
  const port = Number(process.env.PORT) || 3000;
  startServer({ port, dev }).catch((err) => {
    if (err.code === 'EADDRINUSE') console.error(`\n  Port ${port} is busy. Try: ${process.platform === 'win32' ? '$env:PORT=3001; npm start' : 'PORT=3001 npm start'}\n`);
    else console.error(err);
    process.exit(1);
  });
}
