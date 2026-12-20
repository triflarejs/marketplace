import { loadConfig } from './config.ts';
import { log } from './logging.ts';
import { createDb, ensureDataDirs, runMigrations } from './db.ts';

const args = process.argv.slice(2);
const flagIndex = args.indexOf('--config');
if (flagIndex !== -1 && args[flagIndex + 1] === undefined) {
  throw new Error('--config requires a file path');
}
const configPath = flagIndex === -1 ? args[0] : args[flagIndex + 1];
const config = loadConfig(configPath);
ensureDataDirs(config.dataDir);
const db = createDb(config);
try {
  await runMigrations(db, config);
  log.info('Migrations applied.');
} finally {
  await db.$disconnect();
}
