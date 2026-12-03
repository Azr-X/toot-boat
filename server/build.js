// Bundles the browser code with esbuild.
// Output is a plain IIFE script targeting ES2019 so older TV browsers run it.
// Run directly (`npm run build`) for a one-off production build.

import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUILD_DIR = path.join(root, 'public', 'build');

function options({ dev }) {
  return {
    absWorkingDir: root,
    entryPoints: { tv: 'client/tv/main.js', play: 'client/play/main.js' },
    outdir: BUILD_DIR,
    bundle: true,
    format: 'iife',
    target: ['es2019'],
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    legalComments: 'none',
    define: { __DEV__: JSON.stringify(dev) },
    external: ['/fonts/*'],
    logLevel: 'warning',
  };
}

export async function buildOnce({ dev = false } = {}) {
  await esbuild.build(options({ dev }));
}

/**
 * Rebuild on every source change. Resolves after the first build; calls
 * onRebuild after each later successful rebuild (used for live reload).
 */
export async function watch({ onRebuild } = {}) {
  let resolveFirst;
  const firstBuild = new Promise((r) => (resolveFirst = r));
  let builds = 0;
  const ctx = await esbuild.context({
    ...options({ dev: true }),
    plugins: [
      {
        name: 'notify',
        setup(build) {
          build.onEnd((result) => {
            if (builds++ === 0) return resolveFirst();
            if (result.errors.length === 0) onRebuild?.();
          });
        },
      },
    ],
  });
  await ctx.watch();
  await firstBuild;
  return ctx;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildOnce({ dev: false });
  console.log('Built client into public/build');
}
