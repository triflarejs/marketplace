// Run the API suite against a migrated template database. Each test file boots
// its own app; test/helpers.ts clones the template for the worker when the
// isolation flag is set, so the files cannot truncate each other's rows.
import pg from 'pg';
import { createDb, runMigrations } from '../src/db.ts';

const TEST_DATABASE_URL =
  process.env.TRIFLARE_TEST_DATABASE_URL ??
  'postgres://postgres:postgres@localhost:5432/triflare_test';

const baseName = decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.slice(1));
if (!baseName) throw new Error('TRIFLARE_TEST_DATABASE_URL must name a database.');

const adminUrl = new URL(TEST_DATABASE_URL);
adminUrl.pathname = '/postgres';

function quoteIdentifier(name: string) {
  return `"${name.replaceAll('"', '""')}"`;
}

async function withAdmin<T>(callback: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end().catch(() => {});
  }
}

export async function setup() {
  await withAdmin(async (client) => {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      baseName,
    ]);
    if (rowCount === 0) {
      await client.query(`CREATE DATABASE ${quoteIdentifier(baseName)}`);
    }
  });

  const config = {
    database: {
      url: TEST_DATABASE_URL,
      maxConnections: 2,
      connectTimeoutSeconds: 30,
      idleTimeoutSeconds: 60,
    },
  };
  const db = createDb(config);
  try {
    await runMigrations(db, config);
  } finally {
    await db.$disconnect();
  }
}

export async function teardown() {
  const runId = process.env.TRIFLARE_TEST_RUN_ID;
  if (!runId) return;
  const prefix = `${baseName}_w${runId}_`;
  await withAdmin(async (client) => {
    const { rows } = await client.query('SELECT datname FROM pg_database');
    for (const { datname } of rows) {
      if (!datname.startsWith(prefix)) continue;
      await client.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(datname)} WITH (FORCE)`);
    }
  });
}
