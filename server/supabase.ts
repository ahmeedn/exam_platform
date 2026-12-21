import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import path from 'path';
import { db, UPLOAD_DIR } from './db.ts';

export const SUPABASE_TABLES = [
  'admins',
  'app_settings',
  'exam_files',
  'exams',
  'questions',
  'exam_options',
  'students',
  'student_name_history',
  'student_activity_log',
  'attempts',
  'answers',
  'platform_feedback',
  'notification_links',
] as const;

const CONFLICT_KEY_BY_TABLE: Record<(typeof SUPABASE_TABLES)[number], string> = {
  admins: 'id',
  app_settings: 'key',
  exam_files: 'id',
  exams: 'id',
  questions: 'id',
  exam_options: 'id',
  students: 'id',
  student_name_history: 'id',
  student_activity_log: 'id',
  attempts: 'id',
  answers: 'id',
  platform_feedback: 'id',
  notification_links: 'id',
};

const TIMESTAMP_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'last_login_at',
  'starts_at',
  'ends_at',
  'changed_at',
  'started_at',
  'submitted_at',
  'expires_at',
]);

const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY || '').trim();
  const jwksUrl = (
    process.env.SUPABASE_JWKS_URL || (url ? `${url}/auth/v1/.well-known/jwks.json` : '')
  ).trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'smart-exam-uploads').trim();

  const urlValid = Boolean(url && isValidHttpUrl(url));
  const jwksValid = Boolean(jwksUrl && isValidHttpUrl(jwksUrl));

  return {
    url,
    publishableKey,
    secretKey,
    jwksUrl,
    bucket,
    urlValid,
    jwksValid,
    configured: Boolean(urlValid && secretKey),
  };
}

let cachedAdminKey = '';
let cachedAdminClient: SupabaseClient | null = null;
let cachedPublicKey = '';
let cachedPublicClient: SupabaseClient | null = null;
let cachedJwksUrl = '';
let cachedJwksSet: ReturnType<typeof createRemoteJWKSet> | null = null;

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().configured;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;
  const cacheKey = `${cfg.url}|${cfg.secretKey.slice(0, 16)}`;
  if (cachedAdminClient && cachedAdminKey === cacheKey) return cachedAdminClient;
  cachedAdminClient = createClient(cfg.url, cfg.secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedAdminKey = cacheKey;
  return cachedAdminClient;
}

export function getSupabasePublic(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.publishableKey) return null;
  const cacheKey = `${cfg.url}|${cfg.publishableKey.slice(0, 16)}`;
  if (cachedPublicClient && cachedPublicKey === cacheKey) return cachedPublicClient;
  cachedPublicClient = createClient(cfg.url, cfg.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedPublicKey = cacheKey;
  return cachedPublicClient;
}

export async function verifySupabaseJwt(token: string): Promise<JWTPayload | null> {
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.jwksValid || !token) return null;
  try {
    if (!cachedJwksSet || cachedJwksUrl !== cfg.jwksUrl) {
      cachedJwksSet = createRemoteJWKSet(new URL(cfg.jwksUrl));
      cachedJwksUrl = cfg.jwksUrl;
    }
    const { payload } = await jwtVerify(token, cachedJwksSet, {
      issuer: `${cfg.url}/auth/v1`,
      audience: 'authenticated',
    });
    return payload;
  } catch {
    return null;
  }
}

export function isSafeStorageKey(key: string): boolean {
  const base = path.basename(String(key || ''));
  return Boolean(base && base === key && /^[a-zA-Z0-9._-]+$/.test(base));
}

function normalizeTimestamp(val: unknown): unknown {
  if (typeof val !== 'string' || !val.trim()) return val;
  const s = val.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    return s.replace(' ', 'T') + (s.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(s) ? '' : 'Z');
  }
  return s;
}

function normalizeRowForPostgres(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) {
      out[k] = null;
    } else if (TIMESTAMP_COLUMNS.has(k)) {
      out[k] = normalizeTimestamp(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function ensureSupabaseStorageBucket(): Promise<{
  ok: boolean;
  bucket: string;
  created: boolean;
  error?: string;
}> {
  const cfg = getSupabaseConfig();
  const client = getSupabaseAdmin();
  if (!client) {
    return { ok: false, bucket: cfg.bucket, created: false, error: 'متغيرات SUPABASE غير مضبوطة على الخادم.' };
  }
  const { data: buckets, error: listErr } = await client.storage.listBuckets();
  if (listErr) {
    return { ok: false, bucket: cfg.bucket, created: false, error: listErr.message };
  }
  const exists = (buckets || []).some((b) => b.name === cfg.bucket);
  if (exists) {
    return { ok: true, bucket: cfg.bucket, created: false };
  }
  const { error: createErr } = await client.storage.createBucket(cfg.bucket, {
    public: false,
    fileSizeLimit: 15 * 1024 * 1024,
    allowedMimeTypes: ALLOWED_MIME_TYPES,
  });
  if (createErr) {
    return { ok: false, bucket: cfg.bucket, created: false, error: createErr.message };
  }
  return { ok: true, bucket: cfg.bucket, created: true };
}

export async function mirrorFileToSupabase(
  storedName: string,
  buffer: Buffer,
  mimeType: string
): Promise<boolean> {
  if (!isSafeStorageKey(storedName)) return false;
  const cfg = getSupabaseConfig();
  const client = getSupabaseAdmin();
  if (!client) return false;
  try {
    const { error } = await client.storage.from(cfg.bucket).upload(storedName, buffer, {
      contentType: mimeType,
      upsert: true,
    });
    if (error) {
      console.warn(`[Supabase Storage] Upload warning for ${storedName}: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[Supabase Storage] Upload failed for ${storedName}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

export async function deleteFileFromSupabase(storedName: string): Promise<boolean> {
  if (!isSafeStorageKey(storedName)) return false;
  const cfg = getSupabaseConfig();
  const client = getSupabaseAdmin();
  if (!client) return false;
  try {
    const { error } = await client.storage.from(cfg.bucket).remove([storedName]);
    if (error) {
      console.warn(`[Supabase Storage] Delete warning for ${storedName}: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[Supabase Storage] Delete failed for ${storedName}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

export interface SupabaseStatusReport {
  configured: boolean;
  connected: boolean;
  has_publishable_key: boolean;
  has_secret_key: boolean;
  jwks_ok: boolean;
  bucket_name: string;
  bucket_ready: boolean;
  schema_ready: boolean;
  missing_tables: string[];
  table_counts: Array<{ table: string; sqlite_count: number; supabase_count: number | null }>;
  error?: string;
}

export async function checkSupabaseStatus(): Promise<SupabaseStatusReport> {
  const cfg = getSupabaseConfig();
  const base: SupabaseStatusReport = {
    configured: cfg.configured,
    connected: false,
    has_publishable_key: Boolean(cfg.publishableKey),
    has_secret_key: Boolean(cfg.secretKey),
    jwks_ok: false,
    bucket_name: cfg.bucket,
    bucket_ready: false,
    schema_ready: false,
    missing_tables: [...SUPABASE_TABLES],
    table_counts: [],
  };

  if (!cfg.urlValid) {
    base.error = 'متغير SUPABASE_URL غير مضبوط أو غير صالح.';
    return base;
  }

  // Verify JWKS endpoint reachability
  if (cfg.jwksValid) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(cfg.jwksUrl, { signal: controller.signal });
      clearTimeout(timeout);
      base.jwks_ok = res.ok;
    } catch {
      base.jwks_ok = false;
    }
  }

  const client = getSupabaseAdmin();
  if (!client) {
    base.error = 'متغير SUPABASE_SECRET_KEY غير مضبوط على الخادم.';
    return base;
  }

  // Verify storage bucket API connectivity
  const { data: buckets, error: bucketErr } = await client.storage.listBuckets();
  if (bucketErr) {
    base.error = `تعذر الاتصال بـ Supabase Storage: ${bucketErr.message}`;
    return base;
  }
  base.connected = true;
  base.bucket_ready = (buckets || []).some((b) => b.name === cfg.bucket);

  // Verify each table exists and compare counts with SQLite
  const missing: string[] = [];
  const counts: Array<{ table: string; sqlite_count: number; supabase_count: number | null }> = [];
  for (const table of SUPABASE_TABLES) {
    const sqliteCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM "${table}"`).get() as { cnt: number }
    ).cnt;
    const { count, error, status } = await client
      .from(table)
      .select('*', { count: 'exact' })
      .limit(0);
    if (error || status >= 400 || count === null) {
      missing.push(table);
      counts.push({ table, sqlite_count: sqliteCount, supabase_count: null });
    } else {
      counts.push({ table, sqlite_count: sqliteCount, supabase_count: count });
    }
  }
  base.missing_tables = missing;
  base.schema_ready = missing.length === 0;
  base.table_counts = counts;
  return base;
}

export interface SupabaseSyncReport {
  ok: boolean;
  bucket_ready: boolean;
  bucket_created: boolean;
  synced_tables: Array<{ table: string; rows: number; ok: boolean; error?: string }>;
  synced_files: Array<{ name: string; size_bytes: number; ok: boolean; error?: string }>;
  sequences_reset: boolean;
  error?: string;
}

export async function syncLocalToSupabase(): Promise<SupabaseSyncReport> {
  const cfg = getSupabaseConfig();
  const client = getSupabaseAdmin();
  if (!client) {
    return {
      ok: false,
      bucket_ready: false,
      bucket_created: false,
      synced_tables: [],
      synced_files: [],
      sequences_reset: false,
      error: 'متغيرات SUPABASE_URL و SUPABASE_SECRET_KEY غير مضبوطة على الخادم.',
    };
  }

  const bucketResult = await ensureSupabaseStorageBucket();
  const syncedTables: SupabaseSyncReport['synced_tables'] = [];
  const syncedFiles: SupabaseSyncReport['synced_files'] = [];

  let anyTableError = false;
  for (const table of SUPABASE_TABLES) {
    const rows = db.prepare(`SELECT * FROM "${table}"`).all() as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      syncedTables.push({ table, rows: 0, ok: true });
      continue;
    }
    const normalized = rows.map(normalizeRowForPostgres);
    const conflictCol = CONFLICT_KEY_BY_TABLE[table];

    // Upsert in chunks of 200 rows
    let tableErr: string | undefined;
    for (let i = 0; i < normalized.length; i += 200) {
      const chunk = normalized.slice(i, i + 200);
      const { error } = await client.from(table).upsert(chunk, { onConflict: conflictCol });
      if (error) {
        tableErr = error.message;
        anyTableError = true;
        break;
      }
    }
    syncedTables.push({ table, rows: tableErr ? 0 : rows.length, ok: !tableErr, error: tableErr });
  }

  let sequencesReset = false;
  if (!anyTableError) {
    const { error: seqErr } = await client.rpc('reset_smart_exam_sequences');
    if (!seqErr) sequencesReset = true;
  }

  // Mirror all local upload files (excluding .tmp) into Supabase Storage
  if (bucketResult.ok && fs.existsSync(UPLOAD_DIR)) {
    const fileMetaRows = db
      .prepare('SELECT stored_name, mime_type FROM exam_files')
      .all() as Array<{ stored_name: string; mime_type: string }>;
    const mimeMap = new Map(fileMetaRows.map((r) => [r.stored_name, r.mime_type]));

    const entries = fs.readdirSync(UPLOAD_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.') || !isSafeStorageKey(entry.name)) continue;
      const fullPath = path.join(UPLOAD_DIR, entry.name);
      const buf = fs.readFileSync(fullPath);
      const ext = path.extname(entry.name).toLowerCase();
      const mimeType =
        mimeMap.get(entry.name) ||
        (ext === '.pdf'
          ? 'application/pdf'
          : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
          ? 'image/gif'
          : 'image/jpeg');

      const { error } = await client.storage.from(cfg.bucket).upload(entry.name, buf, {
        contentType: mimeType,
        upsert: true,
      });
      syncedFiles.push({
        name: entry.name,
        size_bytes: buf.byteLength,
        ok: !error,
        ...(error ? { error: error.message } : {}),
      });
    }
  }

  const anyFileError = syncedFiles.some((f) => !f.ok);
  return {
    ok: bucketResult.ok && !anyTableError && !anyFileError,
    bucket_ready: bucketResult.ok,
    bucket_created: bucketResult.created,
    synced_tables: syncedTables,
    synced_files: syncedFiles,
    sequences_reset: sequencesReset,
    ...(anyTableError
      ? {
          error:
            'تعذر مزامنة بعض الجداول. تأكد من تنفيذ ملف supabase/migrations/0001_initial_schema.sql داخل SQL Editor في لوحة Supabase أولاً.',
        }
      : {}),
  };
}
