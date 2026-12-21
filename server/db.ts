import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'smart_exam.sqlite');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS csrf_tokens (
      token_hash TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exam_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      file_type TEXT NOT NULL CHECK (file_type IN ('image', 'pdf')),
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      cover_image TEXT,
      review_pdf_file_id INTEGER,
      review_pdf_url TEXT,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      pass_percentage REAL NOT NULL DEFAULT 50,
      pass_mode TEXT NOT NULL DEFAULT 'auto' CHECK (pass_mode IN ('auto', 'manual')),
      starts_at TEXT,
      ends_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      allow_multiple_attempts INTEGER NOT NULL DEFAULT 1,
      max_attempts INTEGER NOT NULL DEFAULT 0,
      shuffle_questions INTEGER NOT NULL DEFAULT 0,
      shuffle_options INTEGER NOT NULL DEFAULT 0,
      show_explanations INTEGER NOT NULL DEFAULT 1,
      instant_feedback INTEGER NOT NULL DEFAULT 0,
      neutral_mode INTEGER NOT NULL DEFAULT 0,
      show_leaderboard INTEGER NOT NULL DEFAULT 1,
      leaderboard_mode TEXT NOT NULL DEFAULT 'best_attempt' CHECK (leaderboard_mode IN ('best_attempt', 'all_attempts')),
      results_visible INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (review_pdf_file_id) REFERENCES exam_files(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      order_index INTEGER NOT NULL DEFAULT 0,
      question_type TEXT NOT NULL CHECK (question_type IN (
        'mcq', 'true_false', 'short_answer', 'long_text', 'fill_blank',
        'multiple_select', 'ordering', 'image_question', 'code_question', 'custom'
      )),
      prompt TEXT NOT NULL,
      points REAL NOT NULL DEFAULT 1,
      explanation TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      code_snippet TEXT,
      code_language TEXT DEFAULT 'javascript',
      accepted_answers_json TEXT,
      keywords_json TEXT,
      blanks_json TEXT,
      ordering_items_json TEXT,
      correct_order_json TEXT,
      config_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL,
      order_index INTEGER NOT NULL DEFAULT 0,
      option_text TEXT NOT NULL,
      is_correct INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_uid TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      avatar_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_name_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      old_name TEXT NOT NULL,
      new_name TEXT NOT NULL,
      changed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      exam_id INTEGER,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'timed_out')),
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      submitted_at TEXT,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      total_points REAL NOT NULL DEFAULT 0,
      earned_points REAL NOT NULL DEFAULT 0,
      percentage REAL NOT NULL DEFAULT 0,
      passed INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      unanswered_count INTEGER NOT NULL DEFAULT 0,
      question_order_json TEXT,
      option_orders_json TEXT,
      flagged_questions_json TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      answer_json TEXT,
      is_flagged INTEGER NOT NULL DEFAULT 0,
      is_checked INTEGER NOT NULL DEFAULT 0,
      is_correct INTEGER,
      awarded_points REAL NOT NULL DEFAULT 0,
      max_points REAL NOT NULL DEFAULT 0,
      manual_override INTEGER NOT NULL DEFAULT 0,
      grader_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(attempt_id, question_id),
      FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER,
      exam_id INTEGER,
      attempt_id INTEGER,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL,
      FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notification_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      link_url TEXT,
      link_label TEXT NOT NULL DEFAULT 'فتح الرابط',
      tone TEXT NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'success', 'warning')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_questions_exam ON questions(exam_id, order_index);
    CREATE INDEX IF NOT EXISTS idx_options_question ON exam_options(question_id, order_index);
    CREATE INDEX IF NOT EXISTS idx_attempts_exam_status ON attempts(exam_id, status);
    CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts(student_id);
    CREATE INDEX IF NOT EXISTS idx_answers_attempt ON answers(attempt_id);
    CREATE INDEX IF NOT EXISTS idx_leaderboard_sort ON attempts(exam_id, status, earned_points DESC, duration_seconds ASC);
    CREATE INDEX IF NOT EXISTS idx_activity_student ON student_activity_log(student_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_name_history_student ON student_name_history(student_id, changed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notif_exam ON notification_links(exam_id, is_active);
  `);

  const defaultSettings: Array<[string, string]> = [
    ['platform_name', 'منصة الامتحانات الذكية'],
    ['platform_tagline', 'أنشئ امتحانات تفاعلية وشاركها برابط واحد مع تصحيح فوري ولوحة شرف'],
    ['allow_avatar_upload', '1'],
    ['show_feedback_form', '1'],
    ['default_pass_percentage', '50'],
  ];

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v);
  }
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
