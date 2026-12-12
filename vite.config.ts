import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repo = fileURLToPath(new URL('.', import.meta.url));

// The UI only; tests are configured in vitest.config.ts. Vite resolves `build.outDir` and
// `envDir` against `root` by default, so both point back at the repo root explicitly: the build
// lands in `dist/` beside package.json, and `.env.development` / `.env.production` live there too.
export default defineConfig({
  root: 'web',
  // Served from https://zeikar.dev/exoglot/.
  base: '/exoglot/',
  envDir: repo,
  build: {
    outDir: `${repo}dist`,
    emptyOutDir: true,
  },
  // The dev API only answers the origins in src/config.ts, so the port must not drift.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
