import { defineConfig } from 'vitest/config';

// Kept apart from the UI's Vite config so the UI's `web` root never moves test discovery.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'web/src/**/*.test.ts'],
    passWithNoTests: true,
  },
});
