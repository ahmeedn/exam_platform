import type { QuestionType } from '../types';

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationArabic(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s} ث`;
  if (s === 0) return `${m} د`;
  return `${m} د ${s} ث`;
}

export function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ط';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[parts.length - 1][0]}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(normalized));
  } catch {
    return String(iso);
  }
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'اختيار من متعدد',
  true_false: 'صح أو خطأ',
  short_answer: 'إجابة قصيرة',
  long_text: 'سؤال مقالي',
  fill_blank: 'إكمال الفراغات',
  multiple_select: 'اختيار متعدد الإجابات',
  ordering: 'ترتيب العناصر',
  image_question: 'سؤال بصورة',
  code_question: 'سؤال برمجي',
  custom: 'سؤال مخصص',
};

export const EXAM_STATUS_LABELS: Record<'open' | 'upcoming' | 'closed' | 'inactive', string> = {
  open: 'متاح الآن',
  upcoming: 'يبدأ قريبًا',
  closed: 'منتهي',
  inactive: 'غير مفعّل',
};

export function isValidArabicEnglishName(name: string): boolean {
  const cleaned = name.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 3) return false;
  return /^[\u0621-\u064A\u0671\u067E\u0686\u0698\u06AF\u06CCa-zA-Z\s]+$/.test(cleaned);
}
