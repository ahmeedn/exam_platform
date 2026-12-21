/**
 * CLI utility to inspect Supabase connectivity or sync local SQLite data & uploads to Supabase.
 * Reads credentials strictly from environment variables (never hardcoded).
 *
 * Usage:
 *   npm run supabase:status
 *   npm run supabase:sync
 */
import dotenv from 'dotenv';
import { initSchema } from '../../server/db.ts';
import { checkSupabaseStatus, syncLocalToSupabase } from '../../server/supabase.ts';

dotenv.config();
initSchema();

const statusOnly = process.argv.includes('--status-only');

async function main() {
  const status = await checkSupabaseStatus();
  console.log('=== Supabase Status ===');
  console.log(`Configured     : ${status.configured}`);
  console.log(`Connected      : ${status.connected}`);
  console.log(`JWKS reachable : ${status.jwks_ok}`);
  console.log(`Bucket ready   : ${status.bucket_ready} (${status.bucket_name})`);
  console.log(`Schema ready   : ${status.schema_ready}`);
  if (status.missing_tables.length > 0) {
    console.log(`Missing tables : ${status.missing_tables.join(', ')}`);
  }
  if (status.error) {
    console.error(`[ERROR] ${status.error}`);
    if (statusOnly) process.exit(1);
  }
  if (status.table_counts.length > 0) {
    console.log('\nRow counts:');
    for (const row of status.table_counts) {
      console.log(
        `  - ${row.table.padEnd(24)} SQLite=${row.sqlite_count}  Supabase=${row.supabase_count ?? 'MISSING'}`
      );
    }
  }

  if (statusOnly) return;

  console.log('\n=== Syncing Local SQLite + Uploads to Supabase ===');
  const report = await syncLocalToSupabase();
  console.log(`Bucket ready   : ${report.bucket_ready} (created=${report.bucket_created})`);
  console.log(`Sequences reset: ${report.sequences_reset}`);
  for (const t of report.synced_tables) {
    console.log(`  [${t.ok ? 'OK' : 'FAIL'}] ${t.table.padEnd(24)} rows=${t.rows}${t.error ? ' · ' + t.error : ''}`);
  }
  for (const f of report.synced_files) {
    console.log(`  [${f.ok ? 'OK' : 'FAIL'}] file:${f.name} (${f.size_bytes} bytes)${f.error ? ' · ' + f.error : ''}`);
  }
  if (!report.ok) {
    if (report.error) console.error(`[ERROR] ${report.error}`);
    process.exit(1);
  }
  console.log('\n=== Supabase Sync Completed Successfully ===');
}

main().catch((err) => {
  console.error('[ERROR]', err instanceof Error ? err.message : err);
  process.exit(1);
});
