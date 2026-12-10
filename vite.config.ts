import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Writes sw.js with the list of every file of this build, so the page opens without the server. */
function serviceWorker(): Plugin {
  return {
    name: 'bab-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(f => f !== 'index.html' && !f.endsWith('.map')).map(f => `/${f}`);
      for (const f of ['favicon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']) files.push(`/${f}`);
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync('src/sw.js', 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/** Client identities (core/identities.ts) live outside the public repo: identities/, or the folder in BAB_IDENTITIES. */
const IDENTITIES = resolve(process.env.BAB_IDENTITIES || 'identities');

/** For the PHP server and Apple Wallet: identities.json (every identity.json in one list) and each identity's
 *  pictures under wallet/ (its icon and logo in wallet/<id>/, its strip in wallet/strip/). */
function identities(): Plugin {
  const ids = () => (existsSync(IDENTITIES) ? readdirSync(IDENTITIES).filter(d => existsSync(`${IDENTITIES}/${d}/identity.json`)) : []);
  return {
    name: 'bab-identities',
    apply: 'build',
    generateBundle() {
      const list = ids().map(d => JSON.parse(readFileSync(`${IDENTITIES}/${d}/identity.json`, 'utf8')));
      this.emitFile({ type: 'asset', fileName: 'identities.json', source: JSON.stringify(list) });
    },
    closeBundle() {
      for (const d of ids()) {
        const w = `${IDENTITIES}/${d}/wallet`;
        if (!existsSync(w)) continue;
        for (const f of readdirSync(w)) cpSync(`${w}/${f}`, f === 'strip' ? 'dist/wallet/strip' : `dist/wallet/${d}/${f}`, { recursive: true });
      }
    },
  };
}

/** Where the source code is offered to users (AGPL-3.0 §13): package.json `repository`, or BAB_SOURCE_URL. */
const SOURCE = process.env.BAB_SOURCE_URL || JSON.parse(readFileSync('package.json', 'utf8')).repository.url;

export default defineConfig({
  define: { __SOURCE__: JSON.stringify(SOURCE) },
  plugins: [react(), serviceWorker(), identities()],
  resolve: { alias: { '@identities': IDENTITIES } },
  test: { setupFiles: ['tests/setup.ts'] },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8787' } },
});
