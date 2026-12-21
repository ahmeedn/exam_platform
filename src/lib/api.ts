const STUDENT_UID_KEY = 'smart_exam_student_id';
const STUDENT_NAME_KEY = 'smart_exam_student_name';
const STUDENT_AVATAR_KEY = 'smart_exam_student_avatar';

// Admin session token held strictly in memory (never localStorage/sessionStorage)
let adminTokenMemory: string | null = null;
let csrfTokenMemory: string | null = null;

export function setAdminToken(token: string | null) {
  adminTokenMemory = token;
}

export function getAdminToken(): string | null {
  return adminTokenMemory;
}

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp('(?:^|; )' + escaped + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

function setCookie(name: string, value: string, days = 365) {
  if (typeof document === 'undefined') return;
  const maxAge = days * 86400;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

export function getStoredStudentIdentity(): {
  student_uid: string | null;
  full_name: string;
  avatar_url: string | null;
} {
  let uid = getCookie(STUDENT_UID_KEY);
  let name = '';
  let avatar: string | null = null;
  try {
    if (!uid) uid = localStorage.getItem(STUDENT_UID_KEY);
    if (uid) setCookie(STUDENT_UID_KEY, uid);
    name = localStorage.getItem(STUDENT_NAME_KEY) || '';
    avatar = localStorage.getItem(STUDENT_AVATAR_KEY) || null;
  } catch {
    // ignore storage restrictions
  }
  return { student_uid: uid, full_name: name, avatar_url: avatar };
}

export function saveStoredStudentIdentity(data: {
  student_uid: string;
  full_name: string;
  avatar_url?: string | null;
}) {
  setCookie(STUDENT_UID_KEY, data.student_uid);
  try {
    localStorage.setItem(STUDENT_UID_KEY, data.student_uid);
    localStorage.setItem(STUDENT_NAME_KEY, data.full_name);
    if (data.avatar_url) {
      localStorage.setItem(STUDENT_AVATAR_KEY, data.avatar_url);
    }
  } catch {
    // ignore
  }
}

export async function ensureCsrfToken(forceRefresh = false): Promise<string> {
  if (csrfTokenMemory && !forceRefresh) return csrfTokenMemory;
  const res = await fetch('/api/csrf', { method: 'GET' });
  if (!res.ok) throw new Error('تعذر تهيئة رمز الحماية.');
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('خادم الـ API غير متصل حاليًا.');
  }
  const data = (await res.json()) as { csrfToken?: string };
  if (!data?.csrfToken) throw new Error('تعذر قراءة رمز الحماية من الخادم.');
  csrfTokenMemory = data.csrfToken;
  return csrfTokenMemory;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    formData?: FormData;
    admin?: boolean;
    retryCsrf?: boolean;
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {};

  if (options.admin && adminTokenMemory) {
    headers['Authorization'] = `Bearer ${adminTokenMemory}`;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    headers['X-CSRF-Token'] = await ensureCsrfToken();
  }

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const res = await fetch(url, { method, headers, body });

  // Transparently refresh CSRF once if expired
  if (res.status === 403 && !options.retryCsrf && method !== 'GET') {
    const errClone = await res.clone().json().catch(() => null);
    if (errClone?.error && String(errClone.error).includes('CSRF')) {
      await ensureCsrfToken(true);
      return apiRequest<T>(url, { ...options, retryCsrf: true });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new ApiError(payload?.error || 'حدث خطأ أثناء الاتصال بالخادم.', res.status);
  }
  if (!isJson || payload === null || typeof payload !== 'object') {
    throw new ApiError(
      'خادم البيانات (/api) غير متصل حاليًا. تأكد من تشغيل الخادم الخلفي أو ربط Worker بالمنصة.',
      502
    );
  }
  return payload as T;
}

export async function downloadAdminExport(examId: number, format: 'csv' | 'xlsx', filename: string) {
  const headers: Record<string, string> = {};
  if (adminTokenMemory) {
    headers['Authorization'] = `Bearer ${adminTokenMemory}`;
  }
  const res = await fetch(`/api/admin/exams/${examId}/export?format=${format}`, { headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'تعذر تصدير النتائج.');
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
}
