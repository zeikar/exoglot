import { defineConfig } from 'vitest/config';

// Kept apart from the UI's Vite config so the UI's `web` root never moves test discovery. The
// UI's tests run in happy-dom; everything else in Node.
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'node', environment: 'node', include: ['src/**/*.test.ts'] } },
      { test: { name: 'web', environment: 'happy-dom', include: ['web/src/**/*.test.ts'] } },
    ],
  },
});
