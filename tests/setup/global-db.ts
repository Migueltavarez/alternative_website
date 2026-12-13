import { execSync } from 'node:child_process';

/** Recreates prisma/test.db from the current schema before the test run. */
export default function setup() {
  execSync('npx prisma db push --force-reset --skip-generate', {
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'pipe',
  });
}
