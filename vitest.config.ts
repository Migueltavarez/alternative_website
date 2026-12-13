import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // DB tests use a throwaway SQLite file, recreated before each run
    globalSetup: ['tests/setup/global-db.ts'],
    env: {
      DATABASE_URL: 'file:./test.db',
      NEXTAUTH_SECRET: 'test-secret',
    },
    fileParallelism: false,
  },
});
