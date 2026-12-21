import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  FileText,
  Play,
  RotateCcw,
  Share2,
  Trophy,
  AlertCircle,
} from 'lucide-react';
import type { ExamDetail, NotificationItem } from '../types';
import {
  apiRequest,
  getStoredStudentIdentity,
  saveStoredStudentIdentity,
} from '../lib/api';
import { EXAM_STATUS_LABELS, isValidArabicEnglishName } from '../lib/format';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Avatar } from '../components/ui/Avatar';
import { useToast } from '../components/ui/ToastProvider';

interface StudentStatusInfo {
  student_uid: string;
  full_name: string;
  avatar_url: string | null;
  in_progress_attempt: { id: number; attempt_number: number; started_at: string } | null;
  completed_attempts: number;
  last_completed_attempt: {
    id: number;
    earned_points: number;
    total_points: number;
    percentage: number;
    passed: number;
  } | null;
}

export function ExamStartPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: (path: string) => void;
}) {
  const { showToast } = useToast();
  const stored = getStoredStudentIdentity();

  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [studentStatus, setStudentStatus] = useState<StudentStatusInfo | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState(stored.full_name || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(stored.avatar_url);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const uid = stored.student_uid ? `?student_uid=${encodeURIComponent(stored.student_uid)}` : '';
    apiRequest<{
      exam: ExamDetail;
      student: StudentStatusInfo | null;
      notifications: NotificationItem[];
    }>(`/api/exams/${encodeURIComponent(slug)}${uid}`)
      .then((data) => {
        if (!active) return;
        setExam(data.exam);
        setStudentStatus(data.student);
        setNotifications(data.notifications);
        if (data.student) {
          setFullName(data.student.full_name);
          if (data.student.avatar_url) setAvatarUrl(data.student.avatar_url);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل الامتحان.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ url: string }>('/api/students/avatar', {
        method: 'POST',
        formData: fd,
      });
      setAvatarUrl(res.url);
      showToast('تم رفع الصورة الشخصية بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل رفع الصورة', 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleStart = async (resumeId?: number) => {
    if (!exam) return;
    setNameError(null);
    const cleaned = fullName.replace(/\s+/g, ' ').trim();
    if (!isValidArabicEnglishName(cleaned)) {
      setNameError('يجب أن يتكون الاسم الكامل من حروف عربية أو إنجليزية فقط (3 أحرف على الأقل) دون أرقام أو رموز.');
      return;
    }

    setSubmitting(true);
    try {
      const ident = await apiRequest<{
        student: { student_uid: string; full_name: string; avatar_url: string | null };
      }>('/api/students/identify', {
        method: 'POST',
        body: {
          student_uid: stored.student_uid,
          full_name: cleaned,
          avatar_url: avatarUrl,
          exam_id: exam.id,
        },
      });
      saveStoredStudentIdentity(ident.student);

      if (resumeId) {
        navigate(`/exam/${exam.slug}/run/${resumeId}`);
        return;
      }

      const start = await apiRequest<{ attempt_id: number; resumed: boolean }>(
        `/api/exams/${encodeURIComponent(exam.slug)}/attempts/start`,
        {
          method: 'POST',
          body: { student_uid: ident.student.student_uid },
        }
      );
      navigate(`/exam/${exam.slug}/run/${start.attempt_id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر بدء الامتحان', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const shareLink = () => {
    const url = `${window.location.origin}${window.location.pathname}#/exam/${slug}`;
    navigator.clipboard?.writeText(url).then(
      () => showToast('تم نسخ رابط الامتحان', 'success'),
      () => showToast('تعذر نسخ الرابط تلقائيًا', 'error')
    );
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-top">
        <div className="max-w-4xl mx-auto h-full px-4 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[40px] inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للرئيسية</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={shareLink}
              aria-label="نسخ رابط الامتحان"
              className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">مشاركة الرابط</span>
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 sm:py-10">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 animate-pulse space-y-4">
            <div className="h-44 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-7 w-2/3 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
          </div>
        ) : error || !exam ? (
          <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
            <AlertCircle className="w-9 h-9 mx-auto text-rose-500" />
            <p className="font-display font-bold text-lg">{error || 'الامتحان غير موجود'}</p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
            >
              العودة للامتحانات
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {exam.cover_image && (
                <div className="aspect-[21/9] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img
                    src={exam.cover_image}
                    alt={exam.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="p-5 sm:p-7 space-y-6">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span
                      className={`font-semibold ${
                        exam.status === 'open'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {EXAM_STATUS_LABELS[exam.status]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{exam.participant_count} مشارك</span>
                    {exam.instant_feedback && !exam.neutral_mode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>تصحيح فوري متاح</span>
                      </>
                    )}
                    {exam.review_pdf_url && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <FileText className="w-3.5 h-3.5" />
                          ملف مراجعة PDF
                        </span>
                      </>
                    )}
                  </div>

                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-snug">
                    {exam.title}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                    {exam.description}
                  </p>
                </div>

                {/* Summary grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-4 border-y border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">الأسئلة</div>
                    <div className="font-display text-xl font-bold tabular-nums mt-0.5">
                      {exam.question_count}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">المدة</div>
                    <div className="font-display text-xl font-bold tabular-nums mt-0.5">
                      {exam.duration_minutes} د
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي الدرجات</div>
                    <div className="font-display text-xl font-bold tabular-nums mt-0.5">
                      {exam.total_points}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">درجة النجاح</div>
                    <div className="font-display text-xl font-bold tabular-nums mt-0.5">
                      {exam.pass_percentage}%
                    </div>
                  </div>
                </div>

                {/* Instructions */}
                {exam.instructions && (
                  <div className="space-y-1.5">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      التعليمات
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line">
                      {exam.instructions}
                    </p>
                  </div>
                )}

                {/* Resume / Last completed summary */}
                {studentStatus?.in_progress_attempt && (
                  <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-sm text-amber-900 dark:text-amber-100">
                      لديك محاولة جارية (المحاولة رقم{' '}
                      <span className="font-bold tabular-nums">
                        {studentStatus.in_progress_attempt.attempt_number}
                      </span>
                      ). يمكنك استكمالها من حيث توقفت.
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStart(studentStatus.in_progress_attempt!.id)}
                      className="min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      استكمال المحاولة
                    </button>
                  </div>
                )}

                {studentStatus?.last_completed_attempt && (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                    <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                      آخر نتيجة: <strong>{studentStatus.last_completed_attempt.earned_points}</strong> /{' '}
                      {studentStatus.last_completed_attempt.total_points} ({studentStatus.last_completed_attempt.percentage}%)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/exam/${exam.slug}/result/${studentStatus.last_completed_attempt!.id}`)
                      }
                      className="text-blue-600 dark:text-blue-400 font-semibold text-xs hover:underline cursor-pointer"
                    >
                      عرض تفاصيل النتيجة
                    </button>
                  </div>
                )}

                {/* Student Identity Form */}
                <div className="space-y-4 pt-2">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display font-bold text-base">بيانات الطالب</h2>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {stored.student_uid || 'يُنشأ المعرّف تلقائيًا'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    <div className="relative shrink-0">
                      <Avatar src={avatarUrl} name={fullName || 'طالب'} size="lg" />
                      <label
                        title="رفع صورة شخصية اختيارية"
                        className="absolute -bottom-1 -left-1 w-7 h-7 rounded-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Camera className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="sr-only"
                          onChange={handleAvatarChange}
                          disabled={uploadingAvatar}
                        />
                      </label>
                    </div>

                    <div className="w-full flex-1 space-y-1.5">
                      <label
                        htmlFor="student-full-name"
                        className="text-xs font-medium text-slate-600 dark:text-slate-400"
                      >
                        الاسم الكامل (حروف عربية أو إنجليزية فقط)
                      </label>
                      <input
                        id="student-full-name"
                        type="text"
                        dir="auto"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          if (nameError) setNameError(null);
                        }}
                        placeholder="مثال: أحمد عبد الله المنصور"
                        className={`w-full min-h-[48px] px-4 rounded-xl border bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm sm:text-base focus:outline-none focus:ring-2 ${
                          nameError
                            ? 'border-rose-500 focus:ring-rose-500/30'
                            : 'border-slate-300 dark:border-slate-700 focus:border-blue-600 focus:ring-blue-600/30'
                        }`}
                      />
                      {nameError && (
                        <p className="text-xs text-rose-600 dark:text-rose-400">{nameError}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <button
                      type="button"
                      disabled={submitting || uploadingAvatar || exam.status !== 'open'}
                      onClick={() => handleStart()}
                      className="flex-1 min-h-[48px] px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>
                        {submitting
                          ? 'جارٍ التجهيز...'
                          : studentStatus?.completed_attempts
                            ? 'بدء محاولة جديدة'
                            : 'ابدأ الامتحان الآن'}
                      </span>
                    </button>

                    {exam.show_leaderboard && (
                      <button
                        type="button"
                        onClick={() => navigate(`/leaderboard/${exam.slug}`)}
                        className="min-h-[48px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Trophy className="w-4 h-4" />
                        <span>لوحة الشرف</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>

            {notifications.length > 0 && (
              <section className="space-y-2.5">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</h3>
                      {n.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-400">{n.description}</p>
                      )}
                    </div>
                    {n.link_url && (
                      <a
                        href={n.link_url}
                        target={n.link_url.startsWith('#') ? undefined : '_blank'}
                        rel={n.link_url.startsWith('#') ? undefined : 'noopener noreferrer'}
                        className="min-h-[38px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap"
                      >
                        {n.link_label}
                      </a>
                    )}
                  </div>
                ))}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
