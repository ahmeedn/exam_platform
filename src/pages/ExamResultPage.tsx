import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  MinusCircle,
  RotateCcw,
  Trophy,
  XCircle,
  EyeOff,
} from 'lucide-react';
import type { NotificationItem, StudentQuestion } from '../types';
import { apiRequest, getStoredStudentIdentity } from '../lib/api';
import { formatDurationArabic, QUESTION_TYPE_LABELS } from '../lib/format';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { FloatingFeedbackButton } from '../components/FloatingFeedbackButton';

interface ResultResponse {
  results_hidden: boolean;
  exam: {
    id: number;
    slug: string;
    title: string;
    pass_percentage?: number;
    show_explanations?: boolean;
    neutral_mode?: boolean;
    show_leaderboard: boolean;
    allow_multiple_attempts?: boolean;
    review_pdf_url?: string | null;
  };
  student?: { student_uid: string; full_name: string; avatar_url: string | null };
  attempt: {
    id: number;
    attempt_number?: number;
    status?: string;
    submitted_at: string;
    duration_seconds: number;
    total_points?: number;
    earned_points?: number;
    percentage?: number;
    passed?: boolean;
    correct_count?: number;
    wrong_count?: number;
    unanswered_count?: number;
    rank?: number | null;
    total_participants?: number;
  };
  review?: Array<{
    question: StudentQuestion;
    student_answer: unknown;
    status: 'correct' | 'wrong' | 'unanswered';
    awarded_points: number;
    max_points: number;
    grader_note: string;
  }>;
  notifications: NotificationItem[];
  submitted_feedback?: { rating: number; message: string } | null;
}

function ResultsDonutChart({
  correct,
  wrong,
  unanswered,
}: {
  correct: number;
  wrong: number;
  unanswered: number;
}) {
  const total = Math.max(1, correct + wrong + unanswered);
  const r = 46;
  const c = 2 * Math.PI * r;
  const correctLen = (correct / total) * c;
  const wrongLen = (wrong / total) * c;
  const unansweredLen = (unanswered / total) * c;

  return (
    <div className="relative w-32 h-32 shrink-0">
      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-label="توزيع الإجابات">
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          className="text-slate-200 dark:text-slate-800"
        />
        {correct > 0 && (
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#059669"
            strokeWidth="12"
            strokeDasharray={`${correctLen} ${c}`}
            strokeDashoffset={0}
          />
        )}
        {wrong > 0 && (
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#DC2626"
            strokeWidth="12"
            strokeDasharray={`${wrongLen} ${c}`}
            strokeDashoffset={-correctLen}
          />
        )}
        {unanswered > 0 && (
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#94A3B8"
            strokeWidth="12"
            strokeDasharray={`${unansweredLen} ${c}`}
            strokeDashoffset={-(correctLen + wrongLen)}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-lg font-extrabold tabular-nums">
          {correct}/{total}
        </span>
        <span className="text-[10px] text-slate-500 dark:text-slate-400">صحيحة</span>
      </div>
    </div>
  );
}

function formatStudentAnswerDisplay(q: StudentQuestion, raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return 'لم تتم الإجابة';
  if (q.options.length > 0 && (typeof raw === 'number' || typeof raw === 'string')) {
    const opt = q.options.find((o) => String(o.id) === String(raw));
    if (opt) return opt.option_text;
  }
  if (Array.isArray(raw)) {
    if (raw.length === 0) return 'لم تتم الإجابة';
    if (q.question_type === 'multiple_select') {
      return raw
        .map((id) => q.options.find((o) => String(o.id) === String(id))?.option_text || String(id))
        .join('، ');
    }
    return raw.map((x) => String(x || '—')).join('  |  ');
  }
  return String(raw);
}

export function ExamResultPage({
  slug,
  attemptId,
  navigate,
}: {
  slug: string;
  attemptId: number;
  navigate: (path: string) => void;
}) {
  const studentUid = getStoredStudentIdentity().student_uid || '';
  const [data, setData] = useState<ResultResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'wrong' | 'correct' | 'unanswered'>('all');

  useEffect(() => {
    let active = true;
    const qs = studentUid ? `?student_uid=${encodeURIComponent(studentUid)}` : '';
    apiRequest<ResultResponse>(`/api/attempts/${attemptId}/result${qs}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل النتيجة.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attemptId, studentUid]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 p-6 flex justify-center">
        <div className="w-full max-w-3xl h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center gap-4">
        <p className="font-display font-bold text-lg text-slate-900 dark:text-white">
          {error || 'النتيجة غير متاحة'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  const filteredReview = (data.review || []).filter((item) =>
    filter === 'all' ? true : item.status === filter
  );

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24">
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-top">
        <div className="max-w-4xl mx-auto h-full px-4 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[40px] inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>الرئيسية</span>
          </button>
          <span className="font-display font-bold text-sm truncate">{data.exam.title}</span>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
        {data.results_hidden ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
            <EyeOff className="w-10 h-10 mx-auto text-slate-400" />
            <h1 className="font-display text-xl font-bold">تم استلام إجاباتك بنجاح</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              قام مسؤول الامتحان بإخفاء النتائج مؤقتًا. سيتم إعلان الدرجات فور اعتمادها.
            </p>
            <div className="text-xs text-slate-500 tabular-nums pt-1">
              وقت الحل: {formatDurationArabic(data.attempt.duration_seconds)}
            </div>
          </div>
        ) : (
          <>
            {/* Summary Score Card */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7">
              <div className="flex flex-col sm:flex-row items-center gap-6">
                <ResultsDonutChart
                  correct={data.attempt.correct_count || 0}
                  wrong={data.attempt.wrong_count || 0}
                  unanswered={data.attempt.unanswered_count || 0}
                />

                <div className="flex-1 text-center sm:text-right space-y-3 w-full">
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {data.student?.full_name}
                      {data.student?.student_uid && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono">{data.student.student_uid}</span>
                        </>
                      )}
                    </div>
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold flex items-center justify-center sm:justify-start gap-2.5">
                      <span>{data.attempt.passed ? 'أحسنت! نتيجة ناجحة' : 'انتهى الامتحان'}</span>
                      <span
                        className={`text-sm font-semibold ${
                          data.attempt.passed
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        ({data.attempt.percentage}%)
                      </span>
                    </h1>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">الدرجة</div>
                      <div className="font-display text-lg font-bold tabular-nums">
                        {data.attempt.earned_points} / {data.attempt.total_points}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">وقت الحل</div>
                      <div className="font-display text-lg font-bold tabular-nums inline-flex items-center gap-1">
                        <Clock className="w-4 h-4 text-slate-400" />
                        {formatDurationArabic(data.attempt.duration_seconds)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">الترتيب</div>
                      <div className="font-display text-lg font-bold tabular-nums">
                        {data.attempt.rank
                          ? `#${data.attempt.rank} من ${data.attempt.total_participants}`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">الحالة</div>
                      <div
                        className={`font-display text-lg font-bold ${
                          data.attempt.passed
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {data.attempt.passed ? 'ناجح' : 'لم يجتز'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Action row */}
              <div className="flex flex-wrap items-center gap-3 mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
                {data.exam.show_leaderboard && (
                  <button
                    type="button"
                    onClick={() => navigate(`/leaderboard/${data.exam.slug}`)}
                    className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Trophy className="w-4 h-4" />
                    عرض لوحة الشرف
                  </button>
                )}
                {data.exam.allow_multiple_attempts && (
                  <button
                    type="button"
                    onClick={() => navigate(`/exam/${data.exam.slug}`)}
                    className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    إعادة المحاولة
                  </button>
                )}
              </div>
            </section>

            {/* Custom Notification Links */}
            {data.notifications.length > 0 && (
              <section className="space-y-2.5">
                {data.notifications.map((n) => (
                  <div
                    key={n.id}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <h3 className="text-sm font-bold">{n.title}</h3>
                      {n.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          {n.description}
                        </p>
                      )}
                    </div>
                    {n.link_url && (
                      <a
                        href={n.link_url}
                        target={n.link_url.startsWith('#') ? undefined : '_blank'}
                        rel={n.link_url.startsWith('#') ? undefined : 'noopener noreferrer'}
                        className="min-h-[38px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap"
                      >
                        {n.link_label}
                      </a>
                    )}
                  </div>
                ))}
              </section>
            )}

            {/* Filterable Answer Review */}
            {data.review && data.review.length > 0 && (
              <section className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-bold">مراجعة الإجابات</h2>
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    {(
                      [
                        ['all', `الكل (${data.review.length})`],
                        ['wrong', `الخاطئة (${data.attempt.wrong_count || 0})`],
                        ['correct', `الصحيحة (${data.attempt.correct_count || 0})`],
                        ['unanswered', `غير المجابة (${data.attempt.unanswered_count || 0})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilter(key)}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          filter === key
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {filteredReview.length === 0 ? (
                    <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm text-slate-500">
                      لا توجد أسئلة ضمن هذا التصنيف.
                    </div>
                  ) : (
                    filteredReview.map((item, idx) => (
                      <article
                        key={item.question.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 font-semibold">
                            {item.status === 'correct' && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-4 h-4" /> صحيحة
                              </span>
                            )}
                            {item.status === 'wrong' && (
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                                <XCircle className="w-4 h-4" /> غير صحيحة
                              </span>
                            )}
                            {item.status === 'unanswered' && (
                              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                <MinusCircle className="w-4 h-4" /> غير مجابة
                              </span>
                            )}
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-slate-500 dark:text-slate-400 font-normal">
                              سؤال {idx + 1} · {QUESTION_TYPE_LABELS[item.question.question_type]}
                            </span>
                          </div>
                          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                            {item.awarded_points} / {item.max_points}
                          </span>
                        </div>

                        <p dir="auto" className="font-display font-bold text-base leading-relaxed">
                          {item.question.prompt}
                        </p>

                        {item.question.code_snippet && (
                          <pre
                            dir="ltr"
                            className="p-3 rounded-xl bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto text-left"
                          >
                            <code>{item.question.code_snippet}</code>
                          </pre>
                        )}

                        <div className="text-sm space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 text-xs">إجابتك: </span>
                            <span dir="auto" className="font-medium">
                              {formatStudentAnswerDisplay(item.question, item.student_answer)}
                            </span>
                          </div>

                          {data.exam.show_explanations && (
                            <>
                              {item.question.options.some((o) => o.is_correct) && (
                                <div className="text-emerald-700 dark:text-emerald-400">
                                  <span className="text-xs">الإجابة الصحيحة: </span>
                                  <span dir="auto" className="font-semibold">
                                    {item.question.options
                                      .filter((o) => o.is_correct)
                                      .map((o) => o.option_text)
                                      .join('، ')}
                                  </span>
                                </div>
                              )}
                              {item.question.correct_order && item.question.correct_order.length > 0 && (
                                <div className="text-emerald-700 dark:text-emerald-400">
                                  <span className="text-xs">الترتيب الصحيح: </span>
                                  <span dir="auto" className="font-semibold">
                                    {item.question.correct_order.join(' ← ')}
                                  </span>
                                </div>
                              )}
                              {item.question.blanks_answers && item.question.blanks_answers.length > 0 && (
                                <div className="text-emerald-700 dark:text-emerald-400">
                                  <span className="text-xs">الإجابات الصحيحة: </span>
                                  <span dir="auto" className="font-semibold">
                                    {item.question.blanks_answers.join(' | ')}
                                  </span>
                                </div>
                              )}
                              {item.question.accepted_answers && item.question.accepted_answers.length > 0 && (
                                <div className="text-emerald-700 dark:text-emerald-400">
                                  <span className="text-xs">الإجابة النموذجية: </span>
                                  <span dir="auto" className="font-semibold">
                                    {item.question.accepted_answers[0]}
                                  </span>
                                </div>
                              )}
                              {item.question.explanation && (
                                <p dir="auto" className="text-xs text-slate-600 dark:text-slate-400 pt-1 leading-relaxed">
                                  الشرح: {item.question.explanation}
                                </p>
                              )}
                            </>
                          )}

                          {item.grader_note && (
                            <p className="text-xs text-blue-700 dark:text-blue-300 pt-1">
                              ملاحظة المصحح: {item.grader_note}
                            </p>
                          )}
                        </div>
                      </article>
                    ))
                  )}
                </div>
              </section>
            )}

          </>
        )}
      </main>

      <FloatingFeedbackButton
        examId={data.exam.id}
        attemptId={attemptId}
        initialFeedback={data.submitted_feedback}
      />
    </div>
  );
}
