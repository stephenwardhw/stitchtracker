import 'dotenv/config';
import { closePool, getPool, migrateLegacyStoreToMysql } from '../server/store.ts';

async function main() {
  const pool = await getPool();
  const result = await migrateLegacyStoreToMysql(pool);
  if (result.migrated) {
    console.log(
      `Migrated legacy store to MySQL: ${result.users} user(s), ${result.patterns} pattern(s), ${result.states} state(s).`
    );
  } else {
    console.log('MySQL schema verified. No unmigrated data/store.json file found.');
  }
  await closePool();
}

main().catch(async (err) => {
  console.error('Migration failed:', err);
  await closePool().catch(() => {});
  process.exit(1);
});
