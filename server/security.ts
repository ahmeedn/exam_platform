import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { db, UPLOAD_DIR } from './db.ts';

const PBKDF2_ITERATIONS = 310000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = 'sha256';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST)
    .toString('hex');
  return `pbkdf2:sha256:${PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !password) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [header, salt, expectedHex] = parts;
  const headerParts = header.split(':');
  if (headerParts.length !== 3 || headerParts[0] !== 'pbkdf2' || headerParts[1] !== 'sha256') {
    return false;
  }
  const iterations = Number(headerParts[2]);
  if (!Number.isFinite(iterations) || iterations < 10000) return false;
  const actualBuf = crypto.pbkdf2Sync(password, salt, iterations, expectedHex.length / 2, PBKDF2_DIGEST);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function issueCsrfToken(): string {
  const raw = crypto.randomBytes(32).toString('hex');
  const hash = sha256(raw);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  // Opportunistic cleanup of expired tokens
  db.prepare("DELETE FROM csrf_tokens WHERE expires_at < datetime('now')").run();
  db.prepare('INSERT INTO csrf_tokens (token_hash, expires_at) VALUES (?, ?)').run(hash, expiresAt);
  return raw;
}

export function verifyCsrfToken(token: string | undefined): boolean {
  if (!token || typeof token !== 'string' || token.length < 32) return false;
  const hash = sha256(token);
  const row = db
    .prepare('SELECT token_hash, expires_at FROM csrf_tokens WHERE token_hash = ?')
    .get(hash) as { token_hash: string; expires_at: string } | undefined;
  if (!row) return false;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM csrf_tokens WHERE token_hash = ?').run(hash);
    return false;
  }
  return true;
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const token = req.header('X-CSRF-Token');
  if (!verifyCsrfToken(token)) {
    res.status(403).json({ error: 'رمز الحماية (CSRF) غير صالح أو منتهي الصلاحية. حدّث الصفحة وحاول مجددًا.' });
    return;
  }
  next();
}

export interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthedRequest extends Request {
  admin?: AdminUser;
  adminTokenHash?: string;
}

export function createAdminSession(adminId: number): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(token);
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  db.prepare("DELETE FROM admin_sessions WHERE expires_at < datetime('now')").run();
  db.prepare('INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    adminId,
    expiresAt
  );
  return { token, expiresAt };
}

export function getAdminFromRequest(req: Request): { admin: AdminUser; tokenHash: string } | null {
  const auth = req.header('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token || token.length < 32) return null;
  const tokenHash = sha256(token);
  const row = db
    .prepare(
      `SELECT a.id, a.username, a.display_name, a.created_at, a.last_login_at, s.expires_at
       FROM admin_sessions s
       JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AdminUser & { expires_at: string }) | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return {
    admin: {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      created_at: row.created_at,
      last_login_at: row.last_login_at,
    },
    tokenHash,
  };
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = getAdminFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول كمسؤول للمتابعة.' });
    return;
  }
  req.admin = session.admin;
  req.adminTokenHash = session.tokenHash;
  next();
}

export function generateStudentUid(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `STU-${code}`;
}

// Strict validation: Arabic or English letters + spaces only (no numbers or symbols)
const FULL_NAME_REGEX = /^[\u0621-\u064A\u0671\u067E\u0686\u0698\u06AF\u06CCa-zA-Z\s]+$/;

export function validateStudentName(raw: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 3) {
    return { valid: false, cleaned, error: 'يجب أن يتكون الاسم الكامل من 3 أحرف على الأقل.' };
  }
  if (cleaned.length > 80) {
    return { valid: false, cleaned, error: 'الاسم الكامل طويل جدًا (الحد الأقصى 80 حرفًا).' };
  }
  if (!FULL_NAME_REGEX.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'يجب أن يحتوي الاسم على حروف عربية أو إنجليزية فقط بدون أرقام أو رموز.',
    };
  }
  return { valid: true, cleaned };
}

export function sanitizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeSlug(raw: string): string {
  const base = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u0621-\u064A-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || `exam-${crypto.randomBytes(3).toString('hex')}`;
}

export function detectFileSignature(filePath: string): {
  type: 'image' | 'pdf';
  ext: string;
  mime: string;
} | null {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(16);
  fs.readSync(fd, buf, 0, 16, 0);
  fs.closeSync(fd);

  // PDF: %PDF-
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d) {
    return { type: 'pdf', ext: '.pdf', mime: 'application/pdf' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { type: 'image', ext: '.png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { type: 'image', ext: '.jpg', mime: 'image/jpeg' };
  }
  // GIF: GIF8
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { type: 'image', ext: '.gif', mime: 'image/gif' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { type: 'image', ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

export function resolveSafeUploadPath(filename: string): string | null {
  const baseName = path.basename(String(filename || ''));
  if (!baseName || !/^[a-zA-Z0-9._-]+$/.test(baseName)) return null;
  const resolved = path.resolve(UPLOAD_DIR, baseName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return null;
  return resolved;
}

export function stripHtml(input: string): string {
  return String(input || '').replace(/[<>]/g, (ch) => (ch === '<' ? '&lt;' : '&gt;'));
}

export function normalizeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}
