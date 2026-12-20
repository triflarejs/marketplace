import { define } from 'rstack';

const TEST_DATABASE_URL =
  process.env.TRIFLARE_TEST_DATABASE_URL ??
  'postgres://postgres:postgres@localhost:5432/triflare_test';
const RUN_ID = process.env.TRIFLARE_TEST_RUN_ID ?? String(Date.now());

// The test helpers and the global setup share these values. The global setup
// creates the migrated template database, and every worker clones it.
process.env.TRIFLARE_TEST_DATABASE_URL = TEST_DATABASE_URL;
process.env.TRIFLARE_TEST_ISOLATED = '1';
process.env.TRIFLARE_TEST_RUN_ID = RUN_ID;

define.test({
  name: 'api',
  testEnvironment: 'node',
  include: ['test/**/*.test.ts'],
  silent: 'passed-only',
  globalSetup: ['./test/global-setup.ts'],
  env: {
    TRIFLARE_TEST_DATABASE_URL: TEST_DATABASE_URL,
    TRIFLARE_TEST_ISOLATED: '1',
    TRIFLARE_TEST_RUN_ID: RUN_ID,
  },
  pool: { type: 'forks', maxWorkers: 4 },
  testTimeout: 120_000,
  hookTimeout: 120_000,
  teardownTimeout: 2_000,
});
