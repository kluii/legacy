import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
    // Sequential: the whole suite shares one dev Postgres. Single fork — parallel
    // FILES racing lifecycle.test.ts future-dated sweeps archive boards mid-test.
    maxConcurrency: 1,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
});
