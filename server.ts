import crypto from 'crypto';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { db, initSchema, safeJsonParse, UPLOAD_DIR } from './server/db.ts';
import {
  gradeQuestion,
  isAnswerEmpty,
  recalculateAttemptTotals,
  type DbOptionRow,
  type DbQuestionRow,
} from './server/grading.ts';
import {
  createAdminSession,
  detectFileSignature,
  generateStudentUid,
  getAdminFromRequest,
  hashPassword,
  issueCsrfToken,
  normalizeCsvCell,
  requireAdmin,
  requireCsrf,
  resolveSafeUploadPath,
  safeEqualString,
  sanitizeSlug,
  sanitizeUrl,
  validateStudentName,
  verifyPassword,
  type AuthedRequest,
} from './server/security.ts';
import { seedDatabaseIfEmpty } from './server/seed.ts';
import {
  checkSupabaseStatus,
  deleteFileFromSupabase,
  ensureSupabaseStorageBucket,
  isSupabaseConfigured,
  mirrorFileToSupabase,
  syncLocalToSupabase,
  verifySupabaseJwt,
} from './server/supabase.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initSchema();
await seedDatabaseIfEmpty();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Multer temporary disk storage (validated by magic bytes immediately after upload)
const TMP_UPLOAD_DIR = path.resolve(UPLOAD_DIR, '.tmp');
if (!fs.existsSync(TMP_UPLOAD_DIR)) {
  fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true });
}

const upload = multer({
  dest: TMP_UPLOAD_DIR,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max (images further restricted to 5 MB)
});

function cleanupTmpFile(filePath: string | undefined) {
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
  }
}

function storeVerifiedUpload(
  file: Express.Multer.File,
  allowedTypes: Array<'image' | 'pdf'>
): {
  id: number;
  original_name: string;
  stored_name: string;
  file_type: 'image' | 'pdf';
  mime_type: string;
  size_bytes: number;
  url: string;
} {
  const sig = detectFileSignature(file.path);
  if (!sig || !allowedTypes.includes(sig.type)) {
    cleanupTmpFile(file.path);
    throw new Error(
      allowedTypes.length === 1 && allowedTypes[0] === 'image'
        ? 'صيغة الصورة غير مدعومة. المسموح: PNG, JPG, WEBP, GIF فقط.'
        : 'نوع الملف غير مدعوم. المسموح: صور (PNG/JPG/WEBP/GIF) أو ملفات PDF فقط.'
    );
  }
  if (sig.type === 'image' && file.size > 5 * 1024 * 1024) {
    cleanupTmpFile(file.path);
    throw new Error('حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).');
  }
  const storedName = `${crypto.randomUUID()}${sig.ext}`;
  const finalPath = resolveSafeUploadPath(storedName);
  if (!finalPath) {
    cleanupTmpFile(file.path);
    throw new Error('مسار الملف غير صالح.');
  }
  fs.renameSync(file.path, finalPath);

  const originalName = path.basename(file.originalname || storedName).slice(0, 180);
  const url = `/api/uploads/${storedName}`;
  const info = db
    .prepare(
      `INSERT INTO exam_files (original_name, stored_name, file_type, mime_type, size_bytes, url)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(originalName, storedName, sig.type, sig.mime, file.size, url);

  if (isSupabaseConfigured()) {
    try {
      const fileBuf = fs.readFileSync(finalPath);
      void mirrorFileToSupabase(storedName, fileBuf, sig.mime);
    } catch {
      // non-blocking mirror failure keeps local upload intact
    }
  }

  return {
    id: Number(info.lastInsertRowid),
    original_name: originalName,
    stored_name: storedName,
    file_type: sig.type,
    mime_type: sig.mime,
    size_bytes: file.size,
    url,
  };
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function computeExamStatus(exam: {
  is_active: number;
  starts_at: string | null;
  ends_at: string | null;
}): 'open' | 'upcoming' | 'closed' | 'inactive' {
  if (!exam.is_active) return 'inactive';
  const now = Date.now();
  if (exam.starts_at && new Date(exam.starts_at).getTime() > now) return 'upcoming';
  if (exam.ends_at && new Date(exam.ends_at).getTime() < now) return 'closed';
  return 'open';
}

function getExamTotalPoints(examId: number): { question_count: number; total_points: number } {
  const row = db
    .prepare('SELECT COUNT(*) as question_count, COALESCE(SUM(points), 0) as total_points FROM questions WHERE exam_id = ?')
    .get(examId) as { question_count: number; total_points: number };
  return {
    question_count: row.question_count,
    total_points: Math.round((Number(row.total_points) || 0) * 100) / 100,
  };
}

// Sanitize question payload for student attempting exam (NEVER leaks answers!)
function serializeQuestionForStudent(q: DbQuestionRow, opts: DbOptionRow[]) {
  const config = safeJsonParse<Record<string, unknown>>(q.config_json, {});
  const blanks = safeJsonParse<Array<{ label?: string; accepted: string[] }>>(q.blanks_json, []);
  const orderingItems = safeJsonParse<string[]>(q.ordering_items_json, []);

  return {
    id: q.id,
    order_index: q.order_index,
    question_type: q.question_type,
    prompt: q.prompt,
    points: q.points,
    image_url: sanitizeUrl(q.image_url),
    code_snippet: q.code_snippet,
    code_language: q.code_language,
    blanks: blanks.map((b, i) => ({
      index: i,
      label: b.label || `الفراغ ${i + 1}`,
    })),
    ordering_items: orderingItems,
    config: {
      input_mode: config.input_mode || (opts.length > 0 ? 'mcq' : 'text'),
      partial_credit: config.partial_credit !== false,
      label: config.label || null,
    },
    options: opts.map((o) => ({
      id: o.id,
      option_text: o.option_text,
    })),
  };
}

function serializeQuestionForReview(
  q: DbQuestionRow,
  opts: DbOptionRow[],
  showExplanations: boolean
) {
  const config = safeJsonParse<Record<string, unknown>>(q.config_json, {});
  const blanks = safeJsonParse<Array<{ label?: string; accepted: string[] }>>(q.blanks_json, []);
  return {
    ...serializeQuestionForStudent(q, opts),
    explanation: showExplanations ? q.explanation : '',
    options: opts.map((o) => ({
      id: o.id,
      option_text: o.option_text,
      is_correct: showExplanations ? o.is_correct === 1 : undefined,
    })),
    correct_order: showExplanations
      ? safeJsonParse<string[]>(q.correct_order_json, [])
      : undefined,
    accepted_answers: showExplanations
      ? safeJsonParse<string[]>(q.accepted_answers_json, [])
      : undefined,
    blanks_answers: showExplanations ? blanks.map((b) => b.accepted[0] || '') : undefined,
    keywords: showExplanations ? safeJsonParse<string[]>(q.keywords_json, []) : undefined,
    config,
  };
}

function getStudentRankForAttempt(
  examId: number,
  attemptId: number,
  mode: 'best_attempt' | 'all_attempts'
): { rank: number | null; total_participants: number } {
  const rows = buildLeaderboardRows(examId, mode);
  if (mode === 'all_attempts') {
    const idx = rows.findIndex((r) => r.attempt_id === attemptId);
    return { rank: idx >= 0 ? idx + 1 : null, total_participants: rows.length };
  }
  const att = db
    .prepare('SELECT student_id FROM attempts WHERE id = ?')
    .get(attemptId) as { student_id: number } | undefined;
  if (!att) return { rank: null, total_participants: rows.length };
  const idx = rows.findIndex((r) => r.student_id === att.student_id);
  return { rank: idx >= 0 ? idx + 1 : null, total_participants: rows.length };
}

interface LeaderboardRow {
  rank: number;
  attempt_id: number;
  student_id: number;
  student_uid: string;
  full_name: string;
  avatar_url: string | null;
  earned_points: number;
  total_points: number;
  percentage: number;
  attempts_count: number;
  duration_seconds: number;
  submitted_at: string;
}

// Single SQL query (CTE + Window functions) — zero N+1 queries!
function buildLeaderboardRows(
  examId: number,
  mode: 'best_attempt' | 'all_attempts'
): LeaderboardRow[] {
  if (mode === 'all_attempts') {
    const rows = db
      .prepare(
        `WITH counts AS (
           SELECT student_id, COUNT(*) AS attempts_count
           FROM attempts
           WHERE exam_id = ? AND status IN ('submitted', 'timed_out')
           GROUP BY student_id
         )
         SELECT
           a.id AS attempt_id,
           a.student_id,
           s.student_uid,
           s.full_name,
           s.avatar_url,
           a.earned_points,
           a.total_points,
           a.percentage,
           COALESCE(c.attempts_count, 1) AS attempts_count,
           a.duration_seconds,
           a.submitted_at
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         LEFT JOIN counts c ON c.student_id = a.student_id
         WHERE a.exam_id = ? AND a.status IN ('submitted', 'timed_out')
         ORDER BY a.earned_points DESC, a.duration_seconds ASC, a.submitted_at ASC`
      )
      .all(examId, examId) as Array<Omit<LeaderboardRow, 'rank'>>;

    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }

  // Best attempt per student via ROW_NUMBER() window function
  const rows = db
    .prepare(
      `WITH ranked AS (
         SELECT
           a.id AS attempt_id,
           a.student_id,
           a.earned_points,
           a.total_points,
           a.percentage,
           a.duration_seconds,
           a.submitted_at,
           COUNT(*) OVER (PARTITION BY a.student_id) AS attempts_count,
           ROW_NUMBER() OVER (
             PARTITION BY a.student_id
             ORDER BY a.earned_points DESC, a.duration_seconds ASC, a.submitted_at ASC
           ) AS rn
         FROM attempts a
         WHERE a.exam_id = ? AND a.status IN ('submitted', 'timed_out')
       )
       SELECT
         r.attempt_id,
         r.student_id,
         s.student_uid,
         s.full_name,
         s.avatar_url,
         r.earned_points,
         r.total_points,
         r.percentage,
         r.attempts_count,
         r.duration_seconds,
         r.submitted_at
       FROM ranked r
       JOIN students s ON s.id = r.student_id
       WHERE r.rn = 1
       ORDER BY r.earned_points DESC, r.duration_seconds ASC, r.submitted_at ASC`
    )
    .all(examId) as Array<Omit<LeaderboardRow, 'rank'>>;

  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}

function finalizeAttempt(attemptId: number, status: 'submitted' | 'timed_out') {
  const attempt = db
    .prepare('SELECT * FROM attempts WHERE id = ?')
    .get(attemptId) as
    | {
        id: number;
        exam_id: number;
        student_id: number;
        status: string;
        started_at: string;
      }
    | undefined;
  if (!attempt) return null;
  if (attempt.status !== 'in_progress') {
    return attempt;
  }

  const questions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(attempt.exam_id) as DbQuestionRow[];

  const options = db
    .prepare(
      `SELECT o.* FROM exam_options o
       JOIN questions q ON q.id = o.question_id
       WHERE q.exam_id = ?
       ORDER BY o.order_index ASC`
    )
    .all(attempt.exam_id) as DbOptionRow[];

  const optsByQ = new Map<number, DbOptionRow[]>();
  for (const o of options) {
    const arr = optsByQ.get(o.question_id) || [];
    arr.push(o);
    optsByQ.set(o.question_id, arr);
  }

  const existingAnswers = db
    .prepare('SELECT * FROM answers WHERE attempt_id = ?')
    .all(attemptId) as Array<{
    question_id: number;
    answer_json: string | null;
    manual_override: number;
  }>;
  const ansMap = new Map(existingAnswers.map((a) => [a.question_id, a]));

  const upsertAns = db.prepare(
    `INSERT INTO answers (attempt_id, question_id, answer_json, is_correct, awarded_points, max_points, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       is_correct = excluded.is_correct,
       awarded_points = excluded.awarded_points,
       max_points = excluded.max_points,
       updated_at = datetime('now')`
  );

  for (const q of questions) {
    const existing = ansMap.get(q.id);
    if (existing?.manual_override) continue;
    const rawAns = existing ? safeJsonParse(existing.answer_json, null) : null;
    const graded = gradeQuestion(q, optsByQ.get(q.id) || [], rawAns);
    upsertAns.run(
      attemptId,
      q.id,
      existing ? existing.answer_json : null,
      graded.is_correct,
      graded.awarded_points,
      graded.max_points
    );
  }

  const startedMs = new Date(attempt.started_at.replace(' ', 'T') + (attempt.started_at.endsWith('Z') ? '' : 'Z')).getTime();
  const durationSeconds = Math.max(
    1,
    Math.min(24 * 3600, Math.round((Date.now() - startedMs) / 1000))
  );

  db.prepare(
    `UPDATE attempts
     SET status = ?, submitted_at = datetime('now'), duration_seconds = ?
     WHERE id = ?`
  ).run(status, durationSeconds, attemptId);

  recalculateAttemptTotals(attemptId);

  db.prepare(
    `INSERT INTO student_activity_log (student_id, exam_id, action, details)
     VALUES (?, ?, ?, ?)`
  ).run(
    attempt.student_id,
    attempt.exam_id,
    status === 'timed_out' ? 'attempt_timeout' : 'submit_attempt',
    status === 'timed_out'
      ? `تم تسليم المحاولة تلقائيًا بعد انتهاء الوقت (${durationSeconds} ثانية)`
      : `تم تسليم الامتحان خلال ${durationSeconds} ثانية`
  );

  return db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
}

// ---------- HEALTH & CSRF ----------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', supabase_configured: isSupabaseConfigured() });
});

app.get('/api/csrf', (_req, res) => {
  const token = issueCsrfToken();
  res.json({ csrfToken: token });
});

// Safe uploaded file serving (images & PDFs only, path traversal protected)
app.get('/api/uploads/:filename', (req, res) => {
  const safePath = resolveSafeUploadPath(req.params.filename);
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).json({ error: 'الملف غير موجود.' });
    return;
  }
  const ext = path.extname(safePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
  };
  const contentType = mimeMap[ext];
  if (!contentType) {
    res.status(403).json({ error: 'نوع الملف غير مسموح به.' });
    return;
  }
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(safePath);
});

// ---------- PUBLIC SETTINGS & EXAMS ----------
app.get('/api/public/bootstrap', (_req, res) => {
  const settingsRows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));

  const exams = db
    .prepare(
      `SELECT e.*,
        (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
        (SELECT COALESCE(SUM(q.points), 0) FROM questions q WHERE q.exam_id = e.id) AS total_points,
        (SELECT COUNT(DISTINCT a.student_id) FROM attempts a WHERE a.exam_id = e.id AND a.status IN ('submitted', 'timed_out')) AS participant_count,
        (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id AND a.status IN ('submitted', 'timed_out')) AS completed_attempts
       FROM exams e
       WHERE e.is_active = 1
       ORDER BY e.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  res.json({
    settings,
    exams: exams.map((e) => ({
      id: e.id,
      slug: e.slug,
      title: e.title,
      description: e.description,
      cover_image: sanitizeUrl(e.cover_image as string | null),
      review_pdf_url: sanitizeUrl(e.review_pdf_url as string | null),
      duration_minutes: e.duration_minutes,
      pass_percentage: e.pass_mode === 'auto' ? 50 : e.pass_percentage,
      question_count: e.question_count,
      total_points: Math.round((Number(e.total_points) || 0) * 100) / 100,
      participant_count: e.participant_count,
      completed_attempts: e.completed_attempts,
      show_leaderboard: Boolean(e.show_leaderboard),
      leaderboard_mode: e.leaderboard_mode,
      instant_feedback: Boolean(e.instant_feedback),
      status: computeExamStatus(e as { is_active: number; starts_at: string | null; ends_at: string | null }),
    })),
  });
});

app.get('/api/exams/:slug', (req, res) => {
  const slug = String(req.params.slug || '').trim();
  const studentUid = String(req.query.student_uid || '').trim();

  const exam = db.prepare('SELECT * FROM exams WHERE slug = ?').get(slug) as
    | Record<string, unknown>
    | undefined;
  if (!exam) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }

  const stats = getExamTotalPoints(Number(exam.id));
  const participantRow = db
    .prepare(
      "SELECT COUNT(DISTINCT student_id) AS c FROM attempts WHERE exam_id = ? AND status IN ('submitted', 'timed_out')"
    )
    .get(Number(exam.id)) as { c: number };

  let studentInfo: Record<string, unknown> | null = null;
  if (studentUid) {
    const stu = db
      .prepare('SELECT * FROM students WHERE student_uid = ?')
      .get(studentUid) as { id: number; student_uid: string; full_name: string; avatar_url: string | null } | undefined;
    if (stu) {
      const inProgress = db
        .prepare(
          "SELECT id, attempt_number, started_at FROM attempts WHERE exam_id = ? AND student_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1"
        )
        .get(Number(exam.id), stu.id) as { id: number; attempt_number: number; started_at: string } | undefined;
      const completedCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM attempts WHERE exam_id = ? AND student_id = ? AND status IN ('submitted', 'timed_out')"
          )
          .get(Number(exam.id), stu.id) as { c: number }
      ).c;
      const lastCompleted = db
        .prepare(
          "SELECT id, earned_points, total_points, percentage, passed, submitted_at FROM attempts WHERE exam_id = ? AND student_id = ? AND status IN ('submitted', 'timed_out') ORDER BY id DESC LIMIT 1"
        )
        .get(Number(exam.id), stu.id) as Record<string, unknown> | undefined;

      studentInfo = {
        student_uid: stu.student_uid,
        full_name: stu.full_name,
        avatar_url: sanitizeUrl(stu.avatar_url),
        in_progress_attempt: inProgress || null,
        completed_attempts: completedCount,
        last_completed_attempt: lastCompleted || null,
      };
    }
  }

  const notifications = db
    .prepare(
      'SELECT id, title, description, link_url, link_label, tone FROM notification_links WHERE exam_id = ? AND is_active = 1 ORDER BY id DESC'
    )
    .all(Number(exam.id)) as Array<Record<string, unknown>>;

  res.json({
    exam: {
      id: exam.id,
      slug: exam.slug,
      title: exam.title,
      description: exam.description,
      instructions: exam.instructions,
      cover_image: sanitizeUrl(exam.cover_image as string | null),
      review_pdf_url: sanitizeUrl(exam.review_pdf_url as string | null),
      duration_minutes: exam.duration_minutes,
      pass_percentage: exam.pass_mode === 'auto' ? 50 : exam.pass_percentage,
      pass_mode: exam.pass_mode,
      starts_at: exam.starts_at,
      ends_at: exam.ends_at,
      is_active: Boolean(exam.is_active),
      allow_multiple_attempts: Boolean(exam.allow_multiple_attempts),
      max_attempts: Number(exam.max_attempts) || 0,
      shuffle_questions: Boolean(exam.shuffle_questions),
      shuffle_options: Boolean(exam.shuffle_options),
      show_explanations: Boolean(exam.show_explanations),
      instant_feedback: Boolean(exam.instant_feedback),
      neutral_mode: Boolean(exam.neutral_mode),
      show_leaderboard: Boolean(exam.show_leaderboard),
      leaderboard_mode: exam.leaderboard_mode,
      results_visible: Boolean(exam.results_visible),
      question_count: stats.question_count,
      total_points: stats.total_points,
      participant_count: participantRow.c,
      status: computeExamStatus(exam as { is_active: number; starts_at: string | null; ends_at: string | null }),
    },
    student: studentInfo,
    notifications,
  });
});

// ---------- STUDENT IDENTITY & AVATAR UPLOAD ----------
app.post('/api/students/avatar', requireCsrf, upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'لم يتم إرفاق صورة.' });
    return;
  }
  try {
    const saved = storeVerifiedUpload(req.file, ['image']);
    res.json({ url: saved.url, file_id: saved.id });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'فشل رفع الصورة.' });
  }
});

app.post('/api/students/identify', requireCsrf, (req, res) => {
  const schema = z.object({
    student_uid: z.string().max(32).optional().nullable(),
    full_name: z.string(),
    avatar_url: z.string().max(500).optional().nullable(),
    exam_id: z.number().int().positive().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'البيانات المدخلة غير صالحة.' });
    return;
  }

  const nameCheck = validateStudentName(parsed.data.full_name);
  if (!nameCheck.valid) {
    res.status(400).json({ error: nameCheck.error });
    return;
  }

  const avatarUrl = sanitizeUrl(parsed.data.avatar_url);
  const existingUid = (parsed.data.student_uid || '').trim();

  let student = existingUid
    ? (db.prepare('SELECT * FROM students WHERE student_uid = ?').get(existingUid) as
        | { id: number; student_uid: string; full_name: string; avatar_url: string | null }
        | undefined)
    : undefined;

  if (!student) {
    let newUid = generateStudentUid();
    while (db.prepare('SELECT 1 FROM students WHERE student_uid = ?').get(newUid)) {
      newUid = generateStudentUid();
    }
    const info = db
      .prepare('INSERT INTO students (student_uid, full_name, avatar_url) VALUES (?, ?, ?)')
      .run(newUid, nameCheck.cleaned, avatarUrl);
    student = {
      id: Number(info.lastInsertRowid),
      student_uid: newUid,
      full_name: nameCheck.cleaned,
      avatar_url: avatarUrl,
    };
    db.prepare(
      'INSERT INTO student_activity_log (student_id, exam_id, action, details) VALUES (?, ?, ?, ?)'
    ).run(student.id, parsed.data.exam_id ?? null, 'register_identity', `تسجيل هوية جديدة: ${nameCheck.cleaned}`);
  } else {
    if (student.full_name !== nameCheck.cleaned) {
      db.prepare(
        'INSERT INTO student_name_history (student_id, old_name, new_name) VALUES (?, ?, ?)'
      ).run(student.id, student.full_name, nameCheck.cleaned);
      db.prepare(
        'INSERT INTO student_activity_log (student_id, exam_id, action, details) VALUES (?, ?, ?, ?)'
      ).run(
        student.id,
        parsed.data.exam_id ?? null,
        'change_name',
        `تغيير الاسم من "${student.full_name}" إلى "${nameCheck.cleaned}"`
      );
    }
    db.prepare(
      "UPDATE students SET full_name = ?, avatar_url = COALESCE(?, avatar_url), updated_at = datetime('now') WHERE id = ?"
    ).run(nameCheck.cleaned, avatarUrl, student.id);
    student = db.prepare('SELECT * FROM students WHERE id = ?').get(student.id) as {
      id: number;
      student_uid: string;
      full_name: string;
      avatar_url: string | null;
    };
  }

  res.json({
    student: {
      id: student.id,
      student_uid: student.student_uid,
      full_name: student.full_name,
      avatar_url: sanitizeUrl(student.avatar_url),
    },
  });
});

// ---------- ATTEMPTS (START, AUTOSAVE, CHECK, SUBMIT, RESULT) ----------
app.post('/api/exams/:slug/attempts/start', requireCsrf, (req, res) => {
  const schema = z.object({
    student_uid: z.string().min(4).max(32),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
    return;
  }

  const exam = db.prepare('SELECT * FROM exams WHERE slug = ?').get(req.params.slug) as
    | Record<string, unknown>
    | undefined;
  if (!exam) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }
  const examStatus = computeExamStatus(exam as { is_active: number; starts_at: string | null; ends_at: string | null });
  if (examStatus !== 'open') {
    const messages = {
      inactive: 'هذا الامتحان غير مفعّل حاليًا.',
      upcoming: 'لم يبدأ موعد هذا الامتحان بعد.',
      closed: 'انتهى موعد هذا الامتحان.',
    };
    res.status(403).json({ error: messages[examStatus] });
    return;
  }

  const student = db
    .prepare('SELECT * FROM students WHERE student_uid = ?')
    .get(parsed.data.student_uid) as { id: number; student_uid: string; full_name: string } | undefined;
  if (!student) {
    res.status(404).json({ error: 'يرجى إدخال اسمك الكامل أولًا لبدء الامتحان.' });
    return;
  }

  const examId = Number(exam.id);
  const existingInProgress = db
    .prepare(
      "SELECT * FROM attempts WHERE exam_id = ? AND student_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1"
    )
    .get(examId, student.id) as { id: number; started_at: string } | undefined;

  if (existingInProgress) {
    db.prepare(
      'INSERT INTO student_activity_log (student_id, exam_id, action, details) VALUES (?, ?, ?, ?)'
    ).run(student.id, examId, 'resume_attempt', `استكمال المحاولة #${existingInProgress.id}`);
    res.json({ attempt_id: existingInProgress.id, resumed: true });
    return;
  }

  const completedCount = (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM attempts WHERE exam_id = ? AND student_id = ? AND status IN ('submitted', 'timed_out')"
      )
      .get(examId, student.id) as { c: number }
  ).c;

  if (!exam.allow_multiple_attempts && completedCount >= 1) {
    res.status(403).json({ error: 'لا يسمح هذا الامتحان بأكثر من محاولة واحدة.' });
    return;
  }
  if (exam.allow_multiple_attempts && Number(exam.max_attempts) > 0 && completedCount >= Number(exam.max_attempts)) {
    res.status(403).json({ error: `لقد استنفدت الحد الأقصى للمحاولات (${exam.max_attempts}).` });
    return;
  }

  const questions = db
    .prepare('SELECT id, question_type FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(examId) as Array<{ id: number; question_type: string }>;

  if (questions.length === 0) {
    res.status(400).json({ error: 'لا يحتوي هذا الامتحان على أسئلة بعد.' });
    return;
  }

  const qOrder = exam.shuffle_questions
    ? shuffleArray(questions.map((q) => q.id))
    : questions.map((q) => q.id);

  const optionOrders: Record<string, number[]> = {};
  if (exam.shuffle_options) {
    for (const q of questions) {
      if (q.question_type === 'true_false') continue;
      const opts = db
        .prepare('SELECT id FROM exam_options WHERE question_id = ? ORDER BY order_index ASC')
        .all(q.id) as Array<{ id: number }>;
      if (opts.length > 1) {
        optionOrders[String(q.id)] = shuffleArray(opts.map((o) => o.id));
      }
    }
  }

  const totalPoints = getExamTotalPoints(examId).total_points;
  const info = db
    .prepare(
      `INSERT INTO attempts (exam_id, student_id, attempt_number, status, total_points, question_order_json, option_orders_json, flagged_questions_json)
       VALUES (?, ?, ?, 'in_progress', ?, ?, ?, '[]')`
    )
    .run(
      examId,
      student.id,
      completedCount + 1,
      totalPoints,
      JSON.stringify(qOrder),
      JSON.stringify(optionOrders)
    );

  const attemptId = Number(info.lastInsertRowid);
  db.prepare(
    'INSERT INTO student_activity_log (student_id, exam_id, action, details) VALUES (?, ?, ?, ?)'
  ).run(student.id, examId, 'start_attempt', `بدء المحاولة رقم ${completedCount + 1}`);

  res.status(201).json({ attempt_id: attemptId, resumed: false });
});

app.get('/api/attempts/:attemptId/session', (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const studentUid = String(req.query.student_uid || '').trim();
  const attempt = db
    .prepare(
      `SELECT a.*, s.student_uid, s.full_name, s.avatar_url
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       WHERE a.id = ?`
    )
    .get(attemptId) as Record<string, unknown> | undefined;

  if (!attempt || attempt.student_uid !== studentUid) {
    res.status(404).json({ error: 'المحاولة غير موجودة.' });
    return;
  }

  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(Number(attempt.exam_id)) as Record<
    string,
    unknown
  >;

  const startedMs = new Date(
    String(attempt.started_at).replace(' ', 'T') +
      (String(attempt.started_at).endsWith('Z') ? '' : 'Z')
  ).getTime();
  const durationLimitSec = Math.max(60, Number(exam.duration_minutes) * 60);
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
  const remainingSec = Math.max(0, durationLimitSec - elapsedSec);

  if (attempt.status === 'in_progress' && remainingSec <= 0) {
    finalizeAttempt(attemptId, 'timed_out');
    res.json({ status: 'timed_out', redirect: 'result' });
    return;
  }

  if (attempt.status !== 'in_progress') {
    res.json({ status: attempt.status, redirect: 'result' });
    return;
  }

  const allQuestions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(Number(exam.id)) as DbQuestionRow[];
  const allOptions = db
    .prepare(
      `SELECT o.* FROM exam_options o
       JOIN questions q ON q.id = o.question_id
       WHERE q.exam_id = ?
       ORDER BY o.order_index ASC`
    )
    .all(Number(exam.id)) as DbOptionRow[];

  const optsByQ = new Map<number, DbOptionRow[]>();
  for (const o of allOptions) {
    const arr = optsByQ.get(o.question_id) || [];
    arr.push(o);
    optsByQ.set(o.question_id, arr);
  }

  const qOrder = safeJsonParse<number[]>(attempt.question_order_json as string, []);
  const optionOrders = safeJsonParse<Record<string, number[]>>(
    attempt.option_orders_json as string,
    {}
  );

  const qMap = new Map(allQuestions.map((q) => [q.id, q]));
  const orderedQuestions =
    qOrder.length > 0
      ? qOrder.map((id) => qMap.get(id)).filter((q): q is DbQuestionRow => Boolean(q))
      : allQuestions;

  const savedAnswersRows = db
    .prepare('SELECT question_id, answer_json, is_flagged, is_checked, is_correct, awarded_points FROM answers WHERE attempt_id = ?')
    .all(attemptId) as Array<{
    question_id: number;
    answer_json: string | null;
    is_flagged: number;
    is_checked: number;
    is_correct: number | null;
    awarded_points: number;
  }>;

  const answers: Record<string, unknown> = {};
  const feedback: Record<string, { is_correct: number | null; awarded_points: number; explanation?: string }> = {};
  const flaggedIds = new Set<number>(
    safeJsonParse<number[]>(attempt.flagged_questions_json as string, [])
  );

  for (const row of savedAnswersRows) {
    answers[String(row.question_id)] = safeJsonParse(row.answer_json, null);
    if (row.is_flagged) flaggedIds.add(row.question_id);
    if (row.is_checked && exam.instant_feedback && !exam.neutral_mode) {
      const qObj = qMap.get(row.question_id);
      feedback[String(row.question_id)] = {
        is_correct: row.is_correct,
        awarded_points: row.awarded_points,
        explanation: exam.show_explanations && qObj ? qObj.explanation : '',
      };
    }
  }

  res.json({
    attempt: {
      id: attempt.id,
      exam_id: attempt.exam_id,
      attempt_number: attempt.attempt_number,
      status: attempt.status,
      started_at: attempt.started_at,
      remaining_seconds: remainingSec,
      duration_seconds_limit: durationLimitSec,
      flagged_question_ids: Array.from(flaggedIds),
    },
    exam: {
      id: exam.id,
      slug: exam.slug,
      title: exam.title,
      review_pdf_url: sanitizeUrl(exam.review_pdf_url as string | null),
      duration_minutes: exam.duration_minutes,
      instant_feedback: Boolean(exam.instant_feedback),
      neutral_mode: Boolean(exam.neutral_mode),
      show_explanations: Boolean(exam.show_explanations),
    },
    student: {
      student_uid: attempt.student_uid,
      full_name: attempt.full_name,
      avatar_url: sanitizeUrl(attempt.avatar_url as string | null),
    },
    questions: orderedQuestions.map((q) => {
      let qOpts = optsByQ.get(q.id) || [];
      const customOrder = optionOrders[String(q.id)];
      if (customOrder && customOrder.length > 0) {
        const oMap = new Map(qOpts.map((o) => [o.id, o]));
        const reordered = customOrder.map((id) => oMap.get(id)).filter((o): o is DbOptionRow => Boolean(o));
        if (reordered.length === qOpts.length) qOpts = reordered;
      }
      return serializeQuestionForStudent(q, qOpts);
    }),
    answers,
    feedback,
  });
});

app.put('/api/attempts/:attemptId/autosave', requireCsrf, (req, res) => {
  const schema = z.object({
    student_uid: z.string().min(4).max(32),
    answers: z.record(z.string(), z.unknown()).optional(),
    flagged_question_ids: z.array(z.number().int()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الحفظ غير صالحة.' });
    return;
  }

  const attemptId = Number(req.params.attemptId);
  const attempt = db
    .prepare(
      `SELECT a.id, a.exam_id, a.status, s.student_uid
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       WHERE a.id = ?`
    )
    .get(attemptId) as { id: number; exam_id: number; status: string; student_uid: string } | undefined;

  if (!attempt || attempt.student_uid !== parsed.data.student_uid) {
    res.status(404).json({ error: 'المحاولة غير موجودة.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.status(409).json({ error: 'تم إنهاء هذه المحاولة بالفعل.' });
    return;
  }

  const validQIds = new Set(
    (db.prepare('SELECT id FROM questions WHERE exam_id = ?').all(attempt.exam_id) as Array<{ id: number }>).map(
      (r) => r.id
    )
  );

  const upsert = db.prepare(
    `INSERT INTO answers (attempt_id, question_id, answer_json, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       answer_json = excluded.answer_json,
       updated_at = datetime('now')`
  );

  const txn = db.transaction(() => {
    if (parsed.data.answers) {
      for (const [qIdStr, val] of Object.entries(parsed.data.answers)) {
        const qId = Number(qIdStr);
        if (!validQIds.has(qId)) continue;
        upsert.run(attemptId, qId, val === null || val === undefined ? null : JSON.stringify(val));
      }
    }
    if (parsed.data.flagged_question_ids) {
      const cleanFlags = parsed.data.flagged_question_ids.filter((id) => validQIds.has(id));
      db.prepare('UPDATE attempts SET flagged_questions_json = ? WHERE id = ?').run(
        JSON.stringify(cleanFlags),
        attemptId
      );
    }
  });
  txn();

  res.json({ saved: true, saved_at: new Date().toISOString() });
});

// Single-question instant feedback (only when instant_feedback=1 and neutral_mode=0)
app.post('/api/attempts/:attemptId/check-question', requireCsrf, (req, res) => {
  const schema = z.object({
    student_uid: z.string().min(4).max(32),
    question_id: z.number().int().positive(),
    answer: z.unknown(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات التحقق غير صالحة.' });
    return;
  }

  const attemptId = Number(req.params.attemptId);
  const attempt = db
    .prepare(
      `SELECT a.id, a.exam_id, a.status, s.student_uid,
              e.instant_feedback, e.neutral_mode, e.show_explanations
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       JOIN exams e ON e.id = a.exam_id
       WHERE a.id = ?`
    )
    .get(attemptId) as
    | {
        id: number;
        exam_id: number;
        status: string;
        student_uid: string;
        instant_feedback: number;
        neutral_mode: number;
        show_explanations: number;
      }
    | undefined;

  if (!attempt || attempt.student_uid !== parsed.data.student_uid) {
    res.status(404).json({ error: 'المحاولة غير موجودة.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.status(409).json({ error: 'انتهت المحاولة.' });
    return;
  }
  if (!attempt.instant_feedback || attempt.neutral_mode) {
    res.status(403).json({ error: 'التصحيح الفوري غير متاح لهذا الامتحان.' });
    return;
  }

  const question = db
    .prepare('SELECT * FROM questions WHERE id = ? AND exam_id = ?')
    .get(parsed.data.question_id, attempt.exam_id) as DbQuestionRow | undefined;
  if (!question) {
    res.status(404).json({ error: 'السؤال غير موجود.' });
    return;
  }

  const options = db
    .prepare('SELECT * FROM exam_options WHERE question_id = ? ORDER BY order_index ASC')
    .all(question.id) as DbOptionRow[];

  const graded = gradeQuestion(question, options, parsed.data.answer);
  db.prepare(
    `INSERT INTO answers (attempt_id, question_id, answer_json, is_checked, is_correct, awarded_points, max_points, updated_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, datetime('now'))
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       answer_json = excluded.answer_json,
       is_checked = 1,
       is_correct = excluded.is_correct,
       awarded_points = excluded.awarded_points,
       max_points = excluded.max_points,
       updated_at = datetime('now')`
  ).run(
    attemptId,
    question.id,
    parsed.data.answer === null || parsed.data.answer === undefined
      ? null
      : JSON.stringify(parsed.data.answer),
    graded.is_correct,
    graded.awarded_points,
    graded.max_points
  );

  res.json({
    is_correct: graded.is_correct,
    awarded_points: graded.awarded_points,
    max_points: graded.max_points,
    explanation: attempt.show_explanations ? question.explanation : '',
  });
});

app.post('/api/attempts/:attemptId/log-pdf', requireCsrf, (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const studentUid = String(req.body?.student_uid || '');
  const row = db
    .prepare(
      `SELECT a.student_id, a.exam_id, s.student_uid
       FROM attempts a JOIN students s ON s.id = a.student_id
       WHERE a.id = ?`
    )
    .get(attemptId) as { student_id: number; exam_id: number; student_uid: string } | undefined;
  if (row && row.student_uid === studentUid) {
    db.prepare(
      'INSERT INTO student_activity_log (student_id, exam_id, action, details) VALUES (?, ?, ?, ?)'
    ).run(row.student_id, row.exam_id, 'view_pdf', 'فتح ملف المراجعة PDF أثناء الامتحان');
  }
  res.json({ ok: true });
});

app.post('/api/attempts/:attemptId/submit', requireCsrf, (req, res) => {
  const schema = z.object({
    student_uid: z.string().min(4).max(32),
    answers: z.record(z.string(), z.unknown()).optional(),
    timed_out: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات التسليم غير صالحة.' });
    return;
  }

  const attemptId = Number(req.params.attemptId);
  const attempt = db
    .prepare(
      `SELECT a.id, a.exam_id, a.status, s.student_uid
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       WHERE a.id = ?`
    )
    .get(attemptId) as { id: number; exam_id: number; status: string; student_uid: string } | undefined;

  if (!attempt || attempt.student_uid !== parsed.data.student_uid) {
    res.status(404).json({ error: 'المحاولة غير موجودة.' });
    return;
  }

  if (attempt.status === 'in_progress' && parsed.data.answers) {
    const validQIds = new Set(
      (db.prepare('SELECT id FROM questions WHERE exam_id = ?').all(attempt.exam_id) as Array<{ id: number }>).map(
        (r) => r.id
      )
    );
    const upsert = db.prepare(
      `INSERT INTO answers (attempt_id, question_id, answer_json, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(attempt_id, question_id) DO UPDATE SET
         answer_json = excluded.answer_json,
         updated_at = datetime('now')`
    );
    for (const [qIdStr, val] of Object.entries(parsed.data.answers)) {
      const qId = Number(qIdStr);
      if (!validQIds.has(qId)) continue;
      upsert.run(attemptId, qId, val === null || val === undefined ? null : JSON.stringify(val));
    }
  }

  finalizeAttempt(attemptId, parsed.data.timed_out ? 'timed_out' : 'submitted');
  res.json({ attempt_id: attemptId, status: 'submitted' });
});

app.get('/api/attempts/:attemptId/result', (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const studentUid = String(req.query.student_uid || '').trim();

  const attempt = db
    .prepare(
      `SELECT a.*, s.student_uid, s.full_name, s.avatar_url
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       WHERE a.id = ?`
    )
    .get(attemptId) as Record<string, unknown> | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'النتيجة غير موجودة.' });
    return;
  }
  if (studentUid && attempt.student_uid !== studentUid) {
    res.status(403).json({ error: 'غير مصرح بعرض هذه النتيجة.' });
    return;
  }
  if (attempt.status === 'in_progress') {
    res.status(400).json({ error: 'لم يتم تسليم هذه المحاولة بعد.' });
    return;
  }

  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(Number(attempt.exam_id)) as Record<
    string,
    unknown
  >;

  const notifications = db
    .prepare(
      'SELECT id, title, description, link_url, link_label, tone FROM notification_links WHERE exam_id = ? AND is_active = 1 ORDER BY id DESC'
    )
    .all(Number(exam.id));

  if (!exam.results_visible) {
    res.json({
      results_hidden: true,
      exam: {
        id: exam.id,
        slug: exam.slug,
        title: exam.title,
        show_leaderboard: Boolean(exam.show_leaderboard),
      },
      attempt: {
        id: attempt.id,
        submitted_at: attempt.submitted_at,
        duration_seconds: attempt.duration_seconds,
      },
      notifications,
    });
    return;
  }

  const showExplanations = Boolean(exam.show_explanations) && !exam.neutral_mode;
  const rankInfo = getStudentRankForAttempt(
    Number(exam.id),
    attemptId,
    exam.leaderboard_mode as 'best_attempt' | 'all_attempts'
  );

  const questions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(Number(exam.id)) as DbQuestionRow[];
  const options = db
    .prepare(
      `SELECT o.* FROM exam_options o
       JOIN questions q ON q.id = o.question_id
       WHERE q.exam_id = ?
       ORDER BY o.order_index ASC`
    )
    .all(Number(exam.id)) as DbOptionRow[];

  const optsByQ = new Map<number, DbOptionRow[]>();
  for (const o of options) {
    const arr = optsByQ.get(o.question_id) || [];
    arr.push(o);
    optsByQ.set(o.question_id, arr);
  }

  const ansRows = db
    .prepare('SELECT * FROM answers WHERE attempt_id = ?')
    .all(attemptId) as Array<{
    question_id: number;
    answer_json: string | null;
    is_correct: number | null;
    awarded_points: number;
    max_points: number;
    grader_note: string;
  }>;
  const ansMap = new Map(ansRows.map((a) => [a.question_id, a]));

  const existingFeedback = db
    .prepare('SELECT rating, message FROM platform_feedback WHERE attempt_id = ? LIMIT 1')
    .get(attemptId) as { rating: number; message: string } | undefined;

  res.json({
    results_hidden: false,
    exam: {
      id: exam.id,
      slug: exam.slug,
      title: exam.title,
      pass_percentage: exam.pass_mode === 'auto' ? 50 : exam.pass_percentage,
      show_explanations: showExplanations,
      neutral_mode: Boolean(exam.neutral_mode),
      show_leaderboard: Boolean(exam.show_leaderboard),
      allow_multiple_attempts: Boolean(exam.allow_multiple_attempts),
      review_pdf_url: sanitizeUrl(exam.review_pdf_url as string | null),
    },
    student: {
      student_uid: attempt.student_uid,
      full_name: attempt.full_name,
      avatar_url: sanitizeUrl(attempt.avatar_url as string | null),
    },
    attempt: {
      id: attempt.id,
      attempt_number: attempt.attempt_number,
      status: attempt.status,
      submitted_at: attempt.submitted_at,
      duration_seconds: attempt.duration_seconds,
      total_points: attempt.total_points,
      earned_points: attempt.earned_points,
      percentage: attempt.percentage,
      passed: Boolean(attempt.passed),
      correct_count: attempt.correct_count,
      wrong_count: attempt.wrong_count,
      unanswered_count: attempt.unanswered_count,
      rank: rankInfo.rank,
      total_participants: rankInfo.total_participants,
    },
    review: questions.map((q) => {
      const ans = ansMap.get(q.id);
      const parsedAns = ans ? safeJsonParse(ans.answer_json, null) : null;
      const unanswered = isAnswerEmpty(parsedAns);
      return {
        question: serializeQuestionForReview(q, optsByQ.get(q.id) || [], showExplanations),
        student_answer: parsedAns,
        status: unanswered ? 'unanswered' : ans?.is_correct === 1 ? 'correct' : 'wrong',
        awarded_points: ans ? ans.awarded_points : 0,
        max_points: q.points,
        grader_note: ans?.grader_note || '',
      };
    }),
    notifications,
    submitted_feedback: existingFeedback || null,
  });
});

// ---------- LEADERBOARD ----------
app.get('/api/exams/:slug/leaderboard', (req, res) => {
  const exam = db.prepare('SELECT * FROM exams WHERE slug = ?').get(req.params.slug) as
    | Record<string, unknown>
    | undefined;
  if (!exam) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }

  const mode = exam.leaderboard_mode === 'all_attempts' ? 'all_attempts' : 'best_attempt';
  const rows = buildLeaderboardRows(Number(exam.id), mode);
  const currentStudentUid = String(req.query.student_uid || '').trim();
  const currentEntry = currentStudentUid
    ? rows.find((r) => r.student_uid === currentStudentUid) || null
    : null;

  res.json({
    exam: {
      id: exam.id,
      slug: exam.slug,
      title: exam.title,
      leaderboard_mode: mode,
      show_leaderboard: Boolean(exam.show_leaderboard),
      total_points: getExamTotalPoints(Number(exam.id)).total_points,
    },
    participant_count: new Set(rows.map((r) => r.student_id)).size,
    entries_count: rows.length,
    current_student_entry: currentEntry,
    entries: rows.map((r) => ({
      ...r,
      avatar_url: sanitizeUrl(r.avatar_url),
    })),
  });
});

// ---------- PLATFORM FEEDBACK ----------
app.post('/api/feedback', requireCsrf, (req, res) => {
  const schema = z.object({
    student_uid: z.string().max(32).optional().nullable(),
    exam_id: z.number().int().positive().optional().nullable(),
    attempt_id: z.number().int().positive().optional().nullable(),
    rating: z.number().int().min(1).max(5),
    message: z.string().max(800).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى اختيار تقييم من 1 إلى 5 نجوم.' });
    return;
  }

  const stu = parsed.data.student_uid
    ? (db.prepare('SELECT id FROM students WHERE student_uid = ?').get(parsed.data.student_uid) as
        | { id: number }
        | undefined)
    : undefined;

  db.prepare(
    `INSERT INTO platform_feedback (student_id, exam_id, attempt_id, rating, message)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    stu?.id ?? null,
    parsed.data.exam_id ?? null,
    parsed.data.attempt_id ?? null,
    parsed.data.rating,
    String(parsed.data.message || '').trim()
  );

  res.status(201).json({ ok: true });
});

// ---------- ADMIN AUTH (FIRST-RUN CLAIM OR ENV OVERRIDE) ----------
app.get('/api/admin/auth/status', (req, res) => {
  const adminCount = (db.prepare('SELECT COUNT(*) AS c FROM admins').get() as { c: number }).c;
  const envPassConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
  const session = getAdminFromRequest(req);
  res.json({
    needs_setup: adminCount === 0 && !envPassConfigured,
    env_override: envPassConfigured,
    authenticated: Boolean(session),
    admin: session ? session.admin : null,
  });
});

app.post('/api/admin/auth/bootstrap', requireCsrf, (req, res) => {
  const envPassConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
  const adminCount = (db.prepare('SELECT COUNT(*) AS c FROM admins').get() as { c: number }).c;
  if (adminCount > 0 || envPassConfigured) {
    res.status(403).json({ error: 'تم إعداد حساب المسؤول بالفعل.' });
    return;
  }

  const schema = z.object({
    username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    display_name: z.string().min(2).max(60),
    password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'تحقق من البيانات: اسم المستخدم إنجليزي (3+ أحرف)، وكلمة المرور 8 أحرف على الأقل.',
    });
    return;
  }

  const pwHash = hashPassword(parsed.data.password);
  const info = db
    .prepare(
      "INSERT INTO admins (username, display_name, password_hash, last_login_at) VALUES (?, ?, ?, datetime('now'))"
    )
    .run(parsed.data.username.toLowerCase(), parsed.data.display_name.trim(), pwHash);

  const adminId = Number(info.lastInsertRowid);
  const { token, expiresAt } = createAdminSession(adminId);
  const admin = db
    .prepare('SELECT id, username, display_name, created_at, last_login_at FROM admins WHERE id = ?')
    .get(adminId);

  res.status(201).json({ token, expires_at: expiresAt, admin });
});

app.post('/api/admin/auth/login', requireCsrf, (req, res) => {
  const schema = z.object({
    username: z.string().min(1).max(60),
    password: z.string().min(1).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
    return;
  }

  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  const username = parsed.data.username.toLowerCase().trim();

  // Configured process.env.ADMIN_PASSWORD overrides fallback hash
  if (envPassword) {
    if (safeEqualString(parsed.data.password, envPassword)) {
      let adminRow = db.prepare('SELECT * FROM admins WHERE username = ?').get(username) as
        | { id: number; username: string; display_name: string; created_at: string; last_login_at: string | null }
        | undefined;
      if (!adminRow) {
        const info = db
          .prepare(
            "INSERT INTO admins (username, display_name, password_hash, last_login_at) VALUES (?, ?, ?, datetime('now'))"
          )
          .run(username || 'admin', 'مدير المنصة', hashPassword(envPassword));
        adminRow = db
          .prepare('SELECT id, username, display_name, created_at, last_login_at FROM admins WHERE id = ?')
          .get(Number(info.lastInsertRowid)) as {
          id: number;
          username: string;
          display_name: string;
          created_at: string;
          last_login_at: string | null;
        };
      } else {
        db.prepare("UPDATE admins SET last_login_at = datetime('now') WHERE id = ?").run(adminRow.id);
      }
      const { token, expiresAt } = createAdminSession(adminRow.id);
      res.json({
        token,
        expires_at: expiresAt,
        admin: {
          id: adminRow.id,
          username: adminRow.username,
          display_name: adminRow.display_name,
          created_at: adminRow.created_at,
          last_login_at: adminRow.last_login_at,
        },
      });
      return;
    }
    res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
    return;
  }

  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(username) as
    | {
        id: number;
        username: string;
        display_name: string;
        password_hash: string;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!admin || !verifyPassword(parsed.data.password, admin.password_hash)) {
    res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
    return;
  }

  db.prepare("UPDATE admins SET last_login_at = datetime('now') WHERE id = ?").run(admin.id);
  const { token, expiresAt } = createAdminSession(admin.id);

  res.json({
    token,
    expires_at: expiresAt,
    admin: {
      id: admin.id,
      username: admin.username,
      display_name: admin.display_name,
      created_at: admin.created_at,
      last_login_at: admin.last_login_at,
    },
  });
});

app.post('/api/admin/auth/logout', requireCsrf, requireAdmin, (req: AuthedRequest, res) => {
  if (req.adminTokenHash) {
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(req.adminTokenHash);
  }
  res.json({ ok: true });
});

app.post('/api/admin/auth/change-password', requireCsrf, requireAdmin, (req: AuthedRequest, res) => {
  const schema = z.object({
    current_password: z.string().min(1),
    new_password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.' });
    return;
  }
  const row = db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(req.admin!.id) as {
    password_hash: string;
  };
  if (!verifyPassword(parsed.data.current_password, row.password_hash)) {
    res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
    return;
  }
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(
    hashPassword(parsed.data.new_password),
    req.admin!.id
  );
  res.json({ ok: true });
});

// ---------- ADMIN OVERVIEW ----------
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const totals = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM exams) AS exams_count,
         (SELECT COUNT(*) FROM students) AS students_count,
         (SELECT COUNT(*) FROM attempts WHERE status IN ('submitted', 'timed_out')) AS completed_attempts,
         (SELECT COALESCE(ROUND(AVG(percentage), 1), 0) FROM attempts WHERE status IN ('submitted', 'timed_out')) AS avg_percentage`
    )
    .get() as Record<string, number>;

  const examPerformance = db
    .prepare(
      `SELECT
         e.id, e.title, e.slug,
         COUNT(a.id) AS attempts_count,
         COALESCE(ROUND(AVG(a.percentage), 1), 0) AS avg_percentage,
         COALESCE(SUM(CASE WHEN a.passed = 1 THEN 1 ELSE 0 END), 0) AS passed_count
       FROM exams e
       LEFT JOIN attempts a ON a.exam_id = e.id AND a.status IN ('submitted', 'timed_out')
       GROUP BY e.id
       ORDER BY e.id ASC`
    )
    .all();

  const topStudents = db
    .prepare(
      `SELECT
         s.id, s.student_uid, s.full_name, s.avatar_url,
         COUNT(a.id) AS attempts_count,
         ROUND(AVG(a.percentage), 1) AS avg_percentage,
         ROUND(MAX(a.percentage), 1) AS best_percentage
       FROM students s
       JOIN attempts a ON a.student_id = s.id AND a.status IN ('submitted', 'timed_out')
       GROUP BY s.id
       ORDER BY avg_percentage DESC, best_percentage DESC
       LIMIT 5`
    )
    .all();

  const recentAttempts = db
    .prepare(
      `SELECT
         a.id, a.earned_points, a.total_points, a.percentage, a.passed,
         a.duration_seconds, a.submitted_at,
         s.full_name, s.student_uid,
         e.title AS exam_title, e.slug AS exam_slug
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       JOIN exams e ON e.id = a.exam_id
       WHERE a.status IN ('submitted', 'timed_out')
       ORDER BY a.submitted_at DESC
       LIMIT 8`
    )
    .all();

  res.json({ totals, exam_performance: examPerformance, top_students: topStudents, recent_attempts: recentAttempts });
});

// ---------- ADMIN EXAMS CRUD & EXPORTS ----------
app.get('/api/admin/exams', requireAdmin, (_req, res) => {
  const exams = db
    .prepare(
      `SELECT e.*,
         (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
         (SELECT COALESCE(SUM(q.points), 0) FROM questions q WHERE q.exam_id = e.id) AS total_points,
         (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id AND a.status IN ('submitted', 'timed_out')) AS completed_attempts,
         (SELECT COALESCE(ROUND(AVG(a.percentage), 1), 0) FROM attempts a WHERE a.exam_id = e.id AND a.status IN ('submitted', 'timed_out')) AS avg_percentage
       FROM exams e
       ORDER BY e.id DESC`
    )
    .all();
  res.json({ exams });
});

const examPayloadSchema = z.object({
  title: z.string().min(2).max(160),
  slug: z.string().max(80).optional(),
  description: z.string().max(1000).optional(),
  instructions: z.string().max(2000).optional(),
  cover_image: z.string().max(500).optional().nullable(),
  review_pdf_file_id: z.number().int().positive().optional().nullable(),
  review_pdf_url: z.string().max(500).optional().nullable(),
  duration_minutes: z.number().int().min(1).max(600).default(30),
  pass_percentage: z.number().min(0).max(100).default(50),
  pass_mode: z.enum(['auto', 'manual']).default('auto'),
  starts_at: z.string().optional().nullable(),
  ends_at: z.string().optional().nullable(),
  is_active: z.boolean().default(true),
  allow_multiple_attempts: z.boolean().default(true),
  max_attempts: z.number().int().min(0).max(100).default(0),
  shuffle_questions: z.boolean().default(false),
  shuffle_options: z.boolean().default(false),
  show_explanations: z.boolean().default(true),
  instant_feedback: z.boolean().default(false),
  neutral_mode: z.boolean().default(false),
  show_leaderboard: z.boolean().default(true),
  leaderboard_mode: z.enum(['best_attempt', 'all_attempts']).default('best_attempt'),
  results_visible: z.boolean().default(true),
});

app.post('/api/admin/exams', requireCsrf, requireAdmin, (req, res) => {
  const parsed = examPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الامتحان غير مكتملة أو غير صالحة.' });
    return;
  }
  const d = parsed.data;
  let slug = sanitizeSlug(d.slug || d.title);
  if (db.prepare('SELECT 1 FROM exams WHERE slug = ?').get(slug)) {
    slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const info = db
    .prepare(
      `INSERT INTO exams (
         slug, title, description, instructions, cover_image,
         review_pdf_file_id, review_pdf_url, duration_minutes,
         pass_percentage, pass_mode, starts_at, ends_at,
         is_active, allow_multiple_attempts, max_attempts,
         shuffle_questions, shuffle_options, show_explanations,
         instant_feedback, neutral_mode, show_leaderboard,
         leaderboard_mode, results_visible
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      slug,
      d.title.trim(),
      d.description || '',
      d.instructions || '',
      sanitizeUrl(d.cover_image),
      d.review_pdf_file_id ?? null,
      sanitizeUrl(d.review_pdf_url),
      d.duration_minutes,
      d.pass_mode === 'auto' ? 50 : d.pass_percentage,
      d.pass_mode,
      d.starts_at || null,
      d.ends_at || null,
      d.is_active ? 1 : 0,
      d.allow_multiple_attempts ? 1 : 0,
      d.max_attempts,
      d.shuffle_questions ? 1 : 0,
      d.shuffle_options ? 1 : 0,
      d.show_explanations ? 1 : 0,
      d.instant_feedback ? 1 : 0,
      d.neutral_mode ? 1 : 0,
      d.show_leaderboard ? 1 : 0,
      d.leaderboard_mode,
      d.results_visible ? 1 : 0
    );

  const created = db.prepare('SELECT * FROM exams WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ exam: created });
});

app.get('/api/admin/exams/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(id);
  if (!exam) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }
  const questions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC, id ASC')
    .all(id) as DbQuestionRow[];
  const options = db
    .prepare(
      `SELECT o.* FROM exam_options o
       JOIN questions q ON q.id = o.question_id
       WHERE q.exam_id = ?
       ORDER BY o.order_index ASC, o.id ASC`
    )
    .all(id) as DbOptionRow[];

  const optsByQ = new Map<number, DbOptionRow[]>();
  for (const o of options) {
    const arr = optsByQ.get(o.question_id) || [];
    arr.push(o);
    optsByQ.set(o.question_id, arr);
  }

  res.json({
    exam,
    questions: questions.map((q) => ({
      ...q,
      options: optsByQ.get(q.id) || [],
      accepted_answers: safeJsonParse<string[]>(q.accepted_answers_json, []),
      keywords: safeJsonParse<string[]>(q.keywords_json, []),
      blanks: safeJsonParse<Array<{ label?: string; accepted: string[] }>>(q.blanks_json, []),
      ordering_items: safeJsonParse<string[]>(q.ordering_items_json, []),
      correct_order: safeJsonParse<string[]>(q.correct_order_json, []),
      config: safeJsonParse<Record<string, unknown>>(q.config_json, {}),
    })),
  });
});

app.put('/api/admin/exams/:id', requireCsrf, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }
  const parsed = examPayloadSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'البيانات المرسلة غير صالحة.' });
    return;
  }
  const d = parsed.data;
  const slug = d.slug ? sanitizeSlug(d.slug) : String(existing.slug);
  const passMode = d.pass_mode ?? (existing.pass_mode as 'auto' | 'manual');

  db.prepare(
    `UPDATE exams SET
       slug = ?, title = ?, description = ?, instructions = ?, cover_image = ?,
       review_pdf_file_id = ?, review_pdf_url = ?, duration_minutes = ?,
       pass_percentage = ?, pass_mode = ?, starts_at = ?, ends_at = ?,
       is_active = ?, allow_multiple_attempts = ?, max_attempts = ?,
       shuffle_questions = ?, shuffle_options = ?, show_explanations = ?,
       instant_feedback = ?, neutral_mode = ?, show_leaderboard = ?,
       leaderboard_mode = ?, results_visible = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    slug,
    d.title !== undefined ? d.title.trim() : existing.title,
    d.description !== undefined ? d.description : existing.description,
    d.instructions !== undefined ? d.instructions : existing.instructions,
    d.cover_image !== undefined ? sanitizeUrl(d.cover_image) : existing.cover_image,
    d.review_pdf_file_id !== undefined ? d.review_pdf_file_id : existing.review_pdf_file_id,
    d.review_pdf_url !== undefined ? sanitizeUrl(d.review_pdf_url) : existing.review_pdf_url,
    d.duration_minutes !== undefined ? d.duration_minutes : existing.duration_minutes,
    passMode === 'auto'
      ? 50
      : d.pass_percentage !== undefined
        ? d.pass_percentage
        : existing.pass_percentage,
    passMode,
    d.starts_at !== undefined ? d.starts_at : existing.starts_at,
    d.ends_at !== undefined ? d.ends_at : existing.ends_at,
    d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing.is_active,
    d.allow_multiple_attempts !== undefined
      ? d.allow_multiple_attempts
        ? 1
        : 0
      : existing.allow_multiple_attempts,
    d.max_attempts !== undefined ? d.max_attempts : existing.max_attempts,
    d.shuffle_questions !== undefined ? (d.shuffle_questions ? 1 : 0) : existing.shuffle_questions,
    d.shuffle_options !== undefined ? (d.shuffle_options ? 1 : 0) : existing.shuffle_options,
    d.show_explanations !== undefined ? (d.show_explanations ? 1 : 0) : existing.show_explanations,
    d.instant_feedback !== undefined ? (d.instant_feedback ? 1 : 0) : existing.instant_feedback,
    d.neutral_mode !== undefined ? (d.neutral_mode ? 1 : 0) : existing.neutral_mode,
    d.show_leaderboard !== undefined ? (d.show_leaderboard ? 1 : 0) : existing.show_leaderboard,
    d.leaderboard_mode !== undefined ? d.leaderboard_mode : existing.leaderboard_mode,
    d.results_visible !== undefined ? (d.results_visible ? 1 : 0) : existing.results_visible,
    id
  );

  res.json({ exam: db.prepare('SELECT * FROM exams WHERE id = ?').get(id) });
});

app.delete('/api/admin/exams/:id', requireCsrf, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM exams WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Export Exam Results (CSV with UTF-8 BOM or Excel .xlsx RTL)
app.get('/api/admin/exams/:id/export', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const format = String(req.query.format || 'csv').toLowerCase();
  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as
    | { id: number; slug: string; title: string; leaderboard_mode: 'best_attempt' | 'all_attempts' }
    | undefined;
  if (!exam) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT
         s.student_uid, s.full_name, a.attempt_number,
         a.earned_points, a.total_points, a.percentage,
         a.passed, a.correct_count, a.wrong_count, a.unanswered_count,
         a.duration_seconds, a.submitted_at
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       WHERE a.exam_id = ? AND a.status IN ('submitted', 'timed_out')
       ORDER BY a.earned_points DESC, a.duration_seconds ASC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const headers = [
    'المعرّف',
    'اسم الطالب',
    'رقم المحاولة',
    'الدرجة',
    'الدرجة الكاملة',
    'النسبة المئوية',
    'الحالة',
    'إجابات صحيحة',
    'إجابات خاطئة',
    'غير مجابة',
    'الوقت (ثانية)',
    'تاريخ التسليم',
  ];

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('النتائج', {
      views: [{ rightToLeft: true }],
    });
    ws.addRow(headers);
    ws.getRow(1).font = { bold: true };
    for (const r of rows) {
      ws.addRow([
        r.student_uid,
        r.full_name,
        r.attempt_number,
        r.earned_points,
        r.total_points,
        `${r.percentage}%`,
        r.passed ? 'ناجح' : 'راسب',
        r.correct_count,
        r.wrong_count,
        r.unanswered_count,
        r.duration_seconds,
        r.submitted_at,
      ]);
    }
    ws.columns.forEach((col) => {
      col.width = 18;
    });
    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="exam-results-${exam.slug}.xlsx"`
    );
    res.send(Buffer.from(buffer));
    return;
  }

  // CSV with UTF-8 BOM for proper Arabic rendering in Excel
  const csvLines = [headers.map(normalizeCsvCell).join(',')];
  for (const r of rows) {
    csvLines.push(
      [
        r.student_uid,
        r.full_name,
        r.attempt_number,
        r.earned_points,
        r.total_points,
        `${r.percentage}%`,
        r.passed ? 'ناجح' : 'راسب',
        r.correct_count,
        r.wrong_count,
        r.unanswered_count,
        r.duration_seconds,
        r.submitted_at,
      ]
        .map(normalizeCsvCell)
        .join(',')
    );
  }
  const csvContent = '\uFEFF' + csvLines.join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="exam-results-${exam.slug}.csv"`);
  res.send(csvContent);
});

// ---------- ADMIN QUESTIONS CRUD, REORDER, BULK DELETE, JSON IMPORT ----------
const questionSchema = z.object({
  question_type: z.enum([
    'mcq',
    'true_false',
    'short_answer',
    'long_text',
    'fill_blank',
    'multiple_select',
    'ordering',
    'image_question',
    'code_question',
    'custom',
  ]),
  prompt: z.string().min(2).max(2000),
  points: z.number().min(0.25).max(1000).default(1),
  explanation: z.string().max(2000).optional(),
  image_url: z.string().max(500).optional().nullable(),
  code_snippet: z.string().max(4000).optional().nullable(),
  code_language: z.string().max(40).optional().nullable(),
  options: z
    .array(
      z.object({
        option_text: z.string().min(1).max(500),
        is_correct: z.boolean().default(false),
      })
    )
    .optional(),
  accepted_answers: z.array(z.string()).optional(),
  keywords: z.array(z.string()).optional(),
  blanks: z.array(z.object({ label: z.string().optional(), accepted: z.array(z.string()).min(1) })).optional(),
  ordering_items: z.array(z.string()).optional(),
  correct_order: z.array(z.string()).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

function saveQuestionRecord(
  examId: number,
  data: z.infer<typeof questionSchema>,
  orderIndex: number,
  existingId?: number
): number {
  let qId = existingId;
  if (qId) {
    db.prepare(
      `UPDATE questions SET
         question_type = ?, prompt = ?, points = ?, explanation = ?,
         image_url = ?, code_snippet = ?, code_language = ?,
         accepted_answers_json = ?, keywords_json = ?, blanks_json = ?,
         ordering_items_json = ?, correct_order_json = ?, config_json = ?
       WHERE id = ? AND exam_id = ?`
    ).run(
      data.question_type,
      data.prompt.trim(),
      data.points,
      data.explanation || '',
      sanitizeUrl(data.image_url),
      data.code_snippet || null,
      data.code_language || 'javascript',
      data.accepted_answers ? JSON.stringify(data.accepted_answers) : null,
      data.keywords ? JSON.stringify(data.keywords) : null,
      data.blanks ? JSON.stringify(data.blanks) : null,
      data.ordering_items ? JSON.stringify(data.ordering_items) : null,
      data.correct_order ? JSON.stringify(data.correct_order) : null,
      data.config ? JSON.stringify(data.config) : null,
      qId,
      examId
    );
    db.prepare('DELETE FROM exam_options WHERE question_id = ?').run(qId);
  } else {
    const info = db
      .prepare(
        `INSERT INTO questions (
           exam_id, order_index, question_type, prompt, points, explanation,
           image_url, code_snippet, code_language,
           accepted_answers_json, keywords_json, blanks_json,
           ordering_items_json, correct_order_json, config_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        examId,
        orderIndex,
        data.question_type,
        data.prompt.trim(),
        data.points,
        data.explanation || '',
        sanitizeUrl(data.image_url),
        data.code_snippet || null,
        data.code_language || 'javascript',
        data.accepted_answers ? JSON.stringify(data.accepted_answers) : null,
        data.keywords ? JSON.stringify(data.keywords) : null,
        data.blanks ? JSON.stringify(data.blanks) : null,
        data.ordering_items ? JSON.stringify(data.ordering_items) : null,
        data.correct_order ? JSON.stringify(data.correct_order) : null,
        data.config ? JSON.stringify(data.config) : null
      );
    qId = Number(info.lastInsertRowid);
  }

  if (data.options && data.options.length > 0) {
    const insOpt = db.prepare(
      'INSERT INTO exam_options (question_id, order_index, option_text, is_correct) VALUES (?, ?, ?, ?)'
    );
    data.options.forEach((o, idx) => {
      insOpt.run(qId!, idx, o.option_text.trim(), o.is_correct ? 1 : 0);
    });
  }
  return qId;
}

app.post('/api/admin/exams/:id/questions', requireCsrf, requireAdmin, (req, res) => {
  const examId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM exams WHERE id = ?').get(examId)) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }
  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات السؤال غير صالحة.' });
    return;
  }
  const maxIdx = (
    db.prepare('SELECT COALESCE(MAX(order_index), -1) AS m FROM questions WHERE exam_id = ?').get(
      examId
    ) as { m: number }
  ).m;
  const qId = saveQuestionRecord(examId, parsed.data, maxIdx + 1);
  res.status(201).json({ id: qId });
});

app.put('/api/admin/exams/:id/questions/:qId', requireCsrf, requireAdmin, (req, res) => {
  const examId = Number(req.params.id);
  const qId = Number(req.params.qId);
  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات السؤال غير صالحة.' });
    return;
  }
  saveQuestionRecord(examId, parsed.data, 0, qId);
  res.json({ ok: true });
});

app.post('/api/admin/exams/:id/questions/reorder', requireCsrf, requireAdmin, (req, res) => {
  const schema = z.object({ question_ids: z.array(z.number().int().positive()) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'الترتيب غير صالح.' });
    return;
  }
  const examId = Number(req.params.id);
  const upd = db.prepare('UPDATE questions SET order_index = ? WHERE id = ? AND exam_id = ?');
  const txn = db.transaction(() => {
    parsed.data.question_ids.forEach((qId, idx) => upd.run(idx, qId, examId));
  });
  txn();
  res.json({ ok: true });
});

app.post('/api/admin/exams/:id/questions/bulk-delete', requireCsrf, requireAdmin, (req, res) => {
  const schema = z.object({ question_ids: z.array(z.number().int().positive()).min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'لم يتم تحديد أي أسئلة للحذف.' });
    return;
  }
  const examId = Number(req.params.id);
  const del = db.prepare('DELETE FROM questions WHERE id = ? AND exam_id = ?');
  const txn = db.transaction(() => {
    for (const qId of parsed.data.question_ids) del.run(qId, examId);
  });
  txn();
  res.json({ deleted: parsed.data.question_ids.length });
});

app.post('/api/admin/exams/:id/questions/import-json', requireCsrf, requireAdmin, (req, res) => {
  const examId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM exams WHERE id = ?').get(examId)) {
    res.status(404).json({ error: 'الامتحان غير موجود.' });
    return;
  }
  const listSchema = z.object({
    questions: z.array(questionSchema).min(1).max(200),
  });
  const parsed = listSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'بنية JSON غير صالحة. تحقق من الحقول الإلزامية (question_type, prompt, points).',
    });
    return;
  }

  let startIdx =
    (
      db.prepare('SELECT COALESCE(MAX(order_index), -1) AS m FROM questions WHERE exam_id = ?').get(
        examId
      ) as { m: number }
    ).m + 1;

  const txn = db.transaction(() => {
    for (const q of parsed.data.questions) {
      saveQuestionRecord(examId, q, startIdx++);
    }
  });
  txn();
  res.status(201).json({ imported: parsed.data.questions.length });
});

// ---------- ADMIN STUDENTS ----------
app.get('/api/admin/students', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim();
  const like = `%${q}%`;
  const students = q
    ? db
        .prepare(
          `SELECT DISTINCT
             s.*,
             (SELECT COUNT(*) FROM attempts a WHERE a.student_id = s.id AND a.status IN ('submitted', 'timed_out')) AS attempts_count,
             (SELECT COALESCE(ROUND(AVG(a.percentage), 1), 0) FROM attempts a WHERE a.student_id = s.id AND a.status IN ('submitted', 'timed_out')) AS avg_percentage
           FROM students s
           LEFT JOIN student_name_history h ON h.student_id = s.id
           WHERE s.full_name LIKE ? OR s.student_uid LIKE ? OR h.old_name LIKE ?
           ORDER BY s.updated_at DESC`
        )
        .all(like, like, like)
    : db
        .prepare(
          `SELECT
             s.*,
             (SELECT COUNT(*) FROM attempts a WHERE a.student_id = s.id AND a.status IN ('submitted', 'timed_out')) AS attempts_count,
             (SELECT COALESCE(ROUND(AVG(a.percentage), 1), 0) FROM attempts a WHERE a.student_id = s.id AND a.status IN ('submitted', 'timed_out')) AS avg_percentage
           FROM students s
           ORDER BY s.updated_at DESC`
        )
        .all();

  res.json({ students });
});

app.get('/api/admin/students/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) {
    res.status(404).json({ error: 'الطالب غير موجود.' });
    return;
  }
  const attempts = db
    .prepare(
      `SELECT a.*, e.title AS exam_title, e.slug AS exam_slug
       FROM attempts a JOIN exams e ON e.id = a.exam_id
       WHERE a.student_id = ?
       ORDER BY a.started_at DESC`
    )
    .all(id);
  const nameHistory = db
    .prepare('SELECT * FROM student_name_history WHERE student_id = ? ORDER BY changed_at DESC')
    .all(id);
  const activityLog = db
    .prepare(
      `SELECT l.*, e.title AS exam_title
       FROM student_activity_log l
       LEFT JOIN exams e ON e.id = l.exam_id
       WHERE l.student_id = ?
       ORDER BY l.created_at DESC
       LIMIT 100`
    )
    .all(id);

  res.json({ student, attempts, name_history: nameHistory, activity_log: activityLog });
});

app.post('/api/admin/students/:id/reset-exam', requireCsrf, requireAdmin, (req, res) => {
  const studentId = Number(req.params.id);
  const examId = Number(req.body?.exam_id);
  if (!examId) {
    res.status(400).json({ error: 'يرجى تحديد الامتحان.' });
    return;
  }
  const info = db
    .prepare('DELETE FROM attempts WHERE student_id = ? AND exam_id = ?')
    .run(studentId, examId);
  db.prepare(
    'INSERT INTO student_activity_log (student_id, exam_id, action, details) VALUES (?, ?, ?, ?)'
  ).run(studentId, examId, 'admin_reset_attempts', `إعادة تعيين ${info.changes} محاولة بواسطة الأدمن`);
  res.json({ deleted: info.changes });
});

// ---------- ADMIN ATTEMPTS & MANUAL GRADE OVERRIDE ----------
app.get('/api/admin/attempts', requireAdmin, (req, res) => {
  const examId = req.query.exam_id ? Number(req.query.exam_id) : null;
  const rows = examId
    ? db
        .prepare(
          `SELECT a.*, s.full_name, s.student_uid, e.title AS exam_title, e.slug AS exam_slug
           FROM attempts a
           JOIN students s ON s.id = a.student_id
           JOIN exams e ON e.id = a.exam_id
           WHERE a.exam_id = ?
           ORDER BY a.started_at DESC`
        )
        .all(examId)
    : db
        .prepare(
          `SELECT a.*, s.full_name, s.student_uid, e.title AS exam_title, e.slug AS exam_slug
           FROM attempts a
           JOIN students s ON s.id = a.student_id
           JOIN exams e ON e.id = a.exam_id
           ORDER BY a.started_at DESC
           LIMIT 200`
        )
        .all();
  res.json({ attempts: rows });
});

app.get('/api/admin/attempts/:id', requireAdmin, (req, res) => {
  const attemptId = Number(req.params.id);
  const attempt = db
    .prepare(
      `SELECT a.*, s.full_name, s.student_uid, s.avatar_url, e.title AS exam_title
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       JOIN exams e ON e.id = a.exam_id
       WHERE a.id = ?`
    )
    .get(attemptId) as Record<string, unknown> | undefined;
  if (!attempt) {
    res.status(404).json({ error: 'المحاولة غير موجودة.' });
    return;
  }

  const questions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(Number(attempt.exam_id)) as DbQuestionRow[];
  const options = db
    .prepare(
      `SELECT o.* FROM exam_options o
       JOIN questions q ON q.id = o.question_id
       WHERE q.exam_id = ?
       ORDER BY o.order_index ASC`
    )
    .all(Number(attempt.exam_id)) as DbOptionRow[];
  const optsByQ = new Map<number, DbOptionRow[]>();
  for (const o of options) {
    const arr = optsByQ.get(o.question_id) || [];
    arr.push(o);
    optsByQ.set(o.question_id, arr);
  }

  const answers = db
    .prepare('SELECT * FROM answers WHERE attempt_id = ?')
    .all(attemptId) as Array<Record<string, unknown>>;
  const ansMap = new Map(answers.map((a) => [Number(a.question_id), a]));

  res.json({
    attempt,
    items: questions.map((q) => {
      const a = ansMap.get(q.id);
      return {
        question: serializeQuestionForReview(q, optsByQ.get(q.id) || [], true),
        answer: a
          ? {
              ...a,
              parsed_answer: safeJsonParse(a.answer_json as string, null),
            }
          : {
              question_id: q.id,
              parsed_answer: null,
              is_correct: null,
              awarded_points: 0,
              max_points: q.points,
              manual_override: 0,
              grader_note: '',
            },
      };
    }),
  });
});

app.put('/api/admin/attempts/:id/grade-answer', requireCsrf, requireAdmin, (req, res) => {
  const schema = z.object({
    question_id: z.number().int().positive(),
    awarded_points: z.number().min(0).max(1000),
    is_correct: z.boolean().optional(),
    grader_note: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'قيمة الدرجة غير صالحة.' });
    return;
  }

  const attemptId = Number(req.params.id);
  const q = db
    .prepare('SELECT id, points FROM questions WHERE id = ?')
    .get(parsed.data.question_id) as { id: number; points: number } | undefined;
  if (!q) {
    res.status(404).json({ error: 'السؤال غير موجود.' });
    return;
  }

  const capped = Math.min(Number(q.points), parsed.data.awarded_points);
  const isCorrect =
    parsed.data.is_correct !== undefined
      ? parsed.data.is_correct
        ? 1
        : 0
      : capped >= Number(q.points)
        ? 1
        : 0;

  db.prepare(
    `INSERT INTO answers (attempt_id, question_id, is_correct, awarded_points, max_points, manual_override, grader_note, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, datetime('now'))
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       is_correct = excluded.is_correct,
       awarded_points = excluded.awarded_points,
       max_points = excluded.max_points,
       manual_override = 1,
       grader_note = excluded.grader_note,
       updated_at = datetime('now')`
  ).run(attemptId, q.id, isCorrect, capped, q.points, parsed.data.grader_note || '');

  const updatedTotals = recalculateAttemptTotals(attemptId);
  res.json({ totals: updatedTotals });
});

// ---------- ADMIN FILES ----------
app.get('/api/admin/files', requireAdmin, (_req, res) => {
  const files = db.prepare('SELECT * FROM exam_files ORDER BY created_at DESC').all();
  res.json({ files });
});

app.post('/api/admin/files', requireCsrf, requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'لم يتم إرفاق أي ملف.' });
    return;
  }
  try {
    const saved = storeVerifiedUpload(req.file, ['image', 'pdf']);
    res.status(201).json({ file: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'فشل رفع الملف.' });
  }
});

app.delete('/api/admin/files/:id', requireCsrf, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const file = db.prepare('SELECT * FROM exam_files WHERE id = ?').get(id) as
    | { id: number; stored_name: string }
    | undefined;
  if (!file) {
    res.status(404).json({ error: 'الملف غير موجود.' });
    return;
  }
  const safePath = resolveSafeUploadPath(file.stored_name);
  if (safePath && fs.existsSync(safePath)) {
    fs.unlinkSync(safePath);
  }
  if (isSupabaseConfigured()) {
    void deleteFileFromSupabase(file.stored_name);
  }
  db.prepare('DELETE FROM exam_files WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ---------- ADMIN NOTIFICATION LINKS ----------
app.get('/api/admin/notifications', requireAdmin, (_req, res) => {
  const notifications = db
    .prepare(
      `SELECT n.*, e.title AS exam_title
       FROM notification_links n
       JOIN exams e ON e.id = n.exam_id
       ORDER BY n.created_at DESC`
    )
    .all();
  res.json({ notifications });
});

app.post('/api/admin/notifications', requireCsrf, requireAdmin, (req, res) => {
  const schema = z.object({
    exam_id: z.number().int().positive(),
    title: z.string().min(2).max(160),
    description: z.string().max(600).optional(),
    link_url: z.string().max(500).optional().nullable(),
    link_label: z.string().max(60).optional(),
    tone: z.enum(['info', 'success', 'warning']).default('info'),
    is_active: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الإشعار غير صالحة.' });
    return;
  }
  const d = parsed.data;
  const info = db
    .prepare(
      `INSERT INTO notification_links (exam_id, title, description, link_url, link_label, tone, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.exam_id,
      d.title.trim(),
      d.description || '',
      sanitizeUrl(d.link_url),
      d.link_label || 'فتح الرابط',
      d.tone,
      d.is_active ? 1 : 0
    );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.delete('/api/admin/notifications/:id', requireCsrf, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM notification_links WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---------- ADMIN FEEDBACK ----------
app.get('/api/admin/feedback', requireAdmin, (_req, res) => {
  const items = db
    .prepare(
      `SELECT f.*, s.full_name, s.student_uid, e.title AS exam_title
       FROM platform_feedback f
       LEFT JOIN students s ON s.id = f.student_id
       LEFT JOIN exams e ON e.id = f.exam_id
       ORDER BY f.created_at DESC`
    )
    .all();
  res.json({ feedback: items });
});

app.delete('/api/admin/feedback/:id', requireCsrf, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM platform_feedback WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---------- ADMIN SETTINGS ----------
app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
});

app.put('/api/admin/settings', requireCsrf, requireAdmin, (req, res) => {
  const allowed = [
    'platform_name',
    'platform_tagline',
    'allow_avatar_upload',
    'show_feedback_form',
    'default_pass_percentage',
  ];
  const upd = db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );
  const txn = db.transaction(() => {
    for (const key of allowed) {
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, key)) {
        upd.run(key, String(req.body[key] ?? '').slice(0, 300));
      }
    }
  });
  txn();
  res.json({ ok: true });
});

// ---------- SUPABASE INTEGRATION (ADMIN-ONLY) ----------
app.get('/api/admin/supabase/status', requireAdmin, async (_req, res) => {
  try {
    const status = await checkSupabaseStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذر فحص حالة الاتصال بـ Supabase.',
    });
  }
});

app.post('/api/admin/supabase/setup-bucket', requireCsrf, requireAdmin, async (_req, res) => {
  try {
    const result = await ensureSupabaseStorageBucket();
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'تعذر إنشاء حاوية التخزين في Supabase.' });
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'خطأ أثناء تهيئة Supabase Storage.',
    });
  }
});

app.post('/api/admin/supabase/sync', requireCsrf, requireAdmin, async (_req, res) => {
  try {
    const report = await syncLocalToSupabase();
    if (!report.ok) {
      res.status(400).json(report);
      return;
    }
    res.json(report);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'فشلت مزامنة البيانات مع Supabase.',
    });
  }
});

// Verify a Supabase Auth JWT against SUPABASE_JWKS_URL (strictly requires valid signature & issuer)
app.post('/api/admin/supabase/verify-jwt', requireCsrf, requireAdmin, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    res.status(400).json({ error: 'يلزم إرسال رمز JWT للتحقق.' });
    return;
  }
  const payload = await verifySupabaseJwt(token);
  if (!payload) {
    res.status(401).json({ valid: false, error: 'رمز JWT غير صالح أو منتهي الصلاحية.' });
    return;
  }
  res.json({
    valid: true,
    sub: payload.sub ?? null,
    role: payload.role ?? null,
    exp: payload.exp ?? null,
  });
});

// ---------- STATIC / VITE MIDDLEWARE ----------
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

if (isProduction) {
  const distDir = path.resolve(__dirname);
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'المسار غير موجود.' });
      return;
    }
    res.sendFile(path.resolve(distDir, 'index.html'));
  });
} else {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Smart Exam Platform running on http://localhost:${PORT}`);
});
