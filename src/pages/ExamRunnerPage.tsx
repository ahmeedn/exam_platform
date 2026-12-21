import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Flag,
  Grid,
  Send,
  X,
} from 'lucide-react';
import type { QuestionFeedback, StudentQuestion } from '../types';
import { apiRequest, getStoredStudentIdentity } from '../lib/api';
import { formatClock } from '../lib/format';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { QuestionRenderer } from '../components/QuestionRenderer';
import { PdfViewerDrawer } from '../components/PdfViewerDrawer';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/ui/ToastProvider';

interface SessionResponse {
  status?: string;
  redirect?: string;
  attempt: {
    id: number;
    exam_id: number;
    attempt_number: number;
    status: string;
    started_at: string;
    remaining_seconds: number;
    duration_seconds_limit: number;
    flagged_question_ids: number[];
  };
  exam: {
    id: number;
    slug: string;
    title: string;
    review_pdf_url: string | null;
    duration_minutes: number;
    instant_feedback: boolean;
    neutral_mode: boolean;
    show_explanations: boolean;
  };
  questions: StudentQuestion[];
  answers: Record<string, unknown>;
  feedback: Record<string, QuestionFeedback>;
}

function isAnswered(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0 && val.some((x) => String(x ?? '').trim().length > 0);
  return true;
}

export function ExamRunnerPage({
  slug,
  attemptId,
  navigate,
}: {
  slug: string;
  attemptId: number;
  navigate: (path: string) => void;
}) {
  const { showToast } = useToast();
  const studentUid = getStoredStudentIdentity().student_uid || '';

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [questions, setQuestions] = useState<StudentQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [flagged, setFlagged] = useState<number[]>([]);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, QuestionFeedback>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('saved');
  const [mapDrawerOpen, setMapDrawerOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingQ, setCheckingQ] = useState(false);

  const answersRef = useRef(answers);
  const flaggedRef = useRef(flagged);
  const autosaveTimerRef = useRef<number | null>(null);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    flaggedRef.current = flagged;
  }, [flagged]);

  useEffect(() => {
    if (!studentUid) {
      navigate(`/exam/${slug}`);
      return;
    }
    let active = true;
    apiRequest<SessionResponse>(
      `/api/attempts/${attemptId}/session?student_uid=${encodeURIComponent(studentUid)}`
    )
      .then((data) => {
        if (!active) return;
        if (data.redirect === 'result') {
          navigate(`/exam/${slug}/result/${attemptId}`);
          return;
        }
        setSession(data);
        setQuestions(data.questions);
        setAnswers(data.answers || {});
        setFlagged(data.attempt.flagged_question_ids || []);
        setFeedbackMap(data.feedback || {});
        setRemainingSec(data.attempt.remaining_seconds);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        showToast(err instanceof Error ? err.message : 'تعذر تحميل جلسة الامتحان', 'error');
        navigate(`/exam/${slug}`);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId, slug, studentUid]);

  const flushAutosave = useCallback(
    async (overrideAnswers?: Record<string, unknown>, overrideFlagged?: number[]) => {
      if (!studentUid || autoSubmittedRef.current) return;
      setSaveState('saving');
      try {
        await apiRequest(`/api/attempts/${attemptId}/autosave`, {
          method: 'PUT',
          body: {
            student_uid: studentUid,
            answers: overrideAnswers ?? answersRef.current,
            flagged_question_ids: overrideFlagged ?? flaggedRef.current,
          },
        });
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [attemptId, studentUid]
  );

  const scheduleAutosave = useCallback(() => {
    setSaveState('saving');
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      flushAutosave();
    }, 600);
  }, [flushAutosave]);

  const handleSubmit = useCallback(
    async (timedOut = false) => {
      if (autoSubmittedRef.current) return;
      autoSubmittedRef.current = true;
      setSubmitting(true);
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      try {
        await apiRequest(`/api/attempts/${attemptId}/submit`, {
          method: 'POST',
          body: {
            student_uid: studentUid,
            answers: answersRef.current,
            timed_out: timedOut,
          },
        });
        showToast(
          timedOut ? 'انتهى الوقت وتم تسليم إجاباتك تلقائيًا' : 'تم تسليم الامتحان بنجاح',
          timedOut ? 'info' : 'success'
        );
        navigate(`/exam/${slug}/result/${attemptId}`);
      } catch (err) {
        autoSubmittedRef.current = false;
        setSubmitting(false);
        showToast(err instanceof Error ? err.message : 'تعذر تسليم الامتحان', 'error');
      }
    },
    [attemptId, navigate, showToast, slug, studentUid]
  );

  // Live countdown timer
  useEffect(() => {
    if (loading || !session) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          handleSubmit(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [loading, session, handleSubmit]);

  // Warn before accidental tab close
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!autoSubmittedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const currentQuestion = questions[currentIdx];

  const handleAnswerChange = (val: unknown) => {
    if (!currentQuestion) return;
    const key = String(currentQuestion.id);
    setAnswers((prev) => {
      const next = { ...prev, [key]: val };
      answersRef.current = next;
      return next;
    });
    // Reset prior instant feedback only if unanswered previously
    if (feedbackMap[key]) {
      setFeedbackMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    scheduleAutosave();
  };

  const toggleFlag = () => {
    if (!currentQuestion) return;
    const qId = currentQuestion.id;
    setFlagged((prev) => {
      const next = prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId];
      flaggedRef.current = next;
      flushAutosave(undefined, next);
      return next;
    });
  };

  const handleCheckInstant = async () => {
    if (!currentQuestion || !session) return;
    const key = String(currentQuestion.id);
    setCheckingQ(true);
    try {
      const res = await apiRequest<{
        is_correct: number | null;
        awarded_points: number;
        explanation: string;
      }>(`/api/attempts/${attemptId}/check-question`, {
        method: 'POST',
        body: {
          student_uid: studentUid,
          question_id: currentQuestion.id,
          answer: answers[key],
        },
      });
      setFeedbackMap((prev) => ({
        ...prev,
        [key]: {
          is_correct: res.is_correct,
          awarded_points: res.awarded_points,
          explanation: res.explanation,
        },
      }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التحقق من الإجابة', 'error');
    } finally {
      setCheckingQ(false);
    }
  };

  const openPdf = () => {
    setPdfOpen(true);
    apiRequest(`/api/attempts/${attemptId}/log-pdf`, {
      method: 'POST',
      body: { student_uid: studentUid },
    }).catch(() => {});
  };

  const answeredCount = useMemo(
    () => questions.filter((q) => isAnswered(answers[String(q.id)])).length,
    [questions, answers]
  );

  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const isCriticalTime = remainingSec <= 120;
  const isWarningTime = remainingSec <= 300 && !isCriticalTime;

  if (loading || !session || !currentQuestion) {
    return (
      <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 animate-pulse space-y-4">
          <div className="h-5 w-1/3 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-8 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-12 w-full bg-slate-100 dark:bg-slate-800/70 rounded-xl" />
          <div className="h-12 w-full bg-slate-100 dark:bg-slate-800/70 rounded-xl" />
        </div>
      </div>
    );
  }

  const isCurrentFlagged = flagged.includes(currentQuestion.id);

  const QuestionMapContent = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-5 sm:grid-cols-5 gap-2">
        {questions.map((q, idx) => {
          const ans = isAnswered(answers[String(q.id)]);
          const flg = flagged.includes(q.id);
          const active = idx === currentIdx;
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setCurrentIdx(idx);
                setMapDrawerOpen(false);
              }}
              className={`min-h-[42px] rounded-xl border text-xs font-mono font-semibold tabular-nums relative transition-colors cursor-pointer ${
                active
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : flg
                    ? 'border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : ans
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {idx + 1}
              {flg && !active && (
                <Flag className="w-2.5 h-2.5 absolute top-1 left-1 fill-amber-500 text-amber-500" />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
        <span>تمت الإجابة: <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">{answeredCount}</strong></span>
        <span>متبقٍ: <strong className="tabular-nums">{questions.length - answeredCount}</strong></span>
        <span>للمراجعة: <strong className="text-amber-700 dark:text-amber-400 tabular-nums">{flagged.length}</strong></span>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-safe-nav lg:pb-8">
      {/* Compact single-row sticky top bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-top">
        <div className="max-w-7xl mx-auto h-14 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <h1 className="font-display font-bold text-sm sm:text-base truncate">
              {session.exam.title}
            </h1>
            <span className="hidden md:inline text-xs text-slate-400 whitespace-nowrap">
              {saveState === 'saving'
                ? 'جارٍ الحفظ...'
                : saveState === 'error'
                  ? 'تعذر الحفظ'
                  : 'تم الحفظ تلقائيًا'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`min-h-[36px] px-2.5 sm:px-3 rounded-lg border text-xs sm:text-sm font-mono font-semibold tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap ${
                isCriticalTime
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                  : isWarningTime
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{formatClock(remainingSec)}</span>
              {isCriticalTime && <span className="hidden sm:inline text-[10px]">وقت حرج</span>}
            </div>

            <ThemeToggle className="min-h-[36px] min-w-[36px]" />

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="min-h-[36px] px-3 sm:px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>إنهاء</span>
            </button>
          </div>
        </div>

        {/* Thin Progress Bar */}
        <div className="h-1 w-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Content Split */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-5 py-5 sm:py-7 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Question Area */}
        <div className="lg:col-span-8 space-y-4">
          <QuestionRenderer
            question={currentQuestion}
            index={currentIdx}
            total={questions.length}
            value={answers[String(currentQuestion.id)]}
            onChange={handleAnswerChange}
            instantFeedbackAllowed={session.exam.instant_feedback}
            neutralMode={session.exam.neutral_mode}
            feedback={feedbackMap[String(currentQuestion.id)]}
            onCheckQuestion={handleCheckInstant}
            checking={checkingQ}
          />

          {/* Desktop navigation row */}
          <div className="hidden lg:flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
                السابق
              </button>
              <button
                type="button"
                onClick={toggleFlag}
                className={`min-h-[44px] px-4 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  isCurrentFlagged
                    ? 'border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Flag className={`w-4 h-4 ${isCurrentFlagged ? 'fill-amber-500' : ''}`} />
                {isCurrentFlagged ? 'مُعلّم للمراجعة' : 'تعليم للمراجعة'}
              </button>
            </div>

            {currentIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                className="min-h-[44px] px-6 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                التالي
                <ChevronLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="min-h-[44px] px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                مراجعة وتسليم
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Desktop Side Question Map */}
        <aside className="hidden lg:block lg:col-span-4 space-y-4 sticky top-20">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-sm">خريطة الأسئلة</h2>
              <span className="text-xs text-slate-500 tabular-nums">{progressPct}%</span>
            </div>
            <QuestionMapContent />
          </div>

          {session.exam.review_pdf_url && (
            <button
              type="button"
              onClick={openPdf}
              className="w-full min-h-[48px] px-4 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-950/60 text-blue-800 dark:text-blue-200 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>فتح ملف المراجعة PDF</span>
            </button>
          )}
        </aside>
      </main>

      {/* Floating PDF Button on Mobile */}
      {session.exam.review_pdf_url && (
        <button
          type="button"
          onClick={openPdf}
          aria-label="فتح ملف المراجعة PDF"
          className="lg:hidden fixed left-4 bottom-20 z-30 min-h-[46px] px-4 rounded-full bg-slate-900 dark:bg-blue-600 text-white shadow-lg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <FileText className="w-4 h-4" />
          <span>مراجعة PDF</span>
        </button>
      )}

      {/* Fixed Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 safe-bottom">
        <button
          type="button"
          disabled={currentIdx === 0}
          onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          className="flex flex-col items-center justify-center gap-0.5 text-slate-700 dark:text-slate-200 disabled:opacity-35 cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
          <span className="text-[11px] font-medium">السابق</span>
        </button>

        <button
          type="button"
          onClick={() => setMapDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <Grid className="w-5 h-5" />
          <span className="text-[11px] font-medium">الأسئلة</span>
        </button>

        <button
          type="button"
          onClick={toggleFlag}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            isCurrentFlagged
              ? 'text-amber-600 dark:text-amber-400 font-semibold'
              : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          <Flag className={`w-5 h-5 ${isCurrentFlagged ? 'fill-amber-500' : ''}`} />
          <span className="text-[11px] font-medium">تعليم</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (currentIdx < questions.length - 1) {
              setCurrentIdx((i) => i + 1);
            } else {
              setConfirmOpen(true);
            }
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-blue-600 dark:text-blue-400 font-semibold cursor-pointer"
        >
          {currentIdx < questions.length - 1 ? (
            <>
              <ChevronLeft className="w-5 h-5" />
              <span className="text-[11px]">التالي</span>
            </>
          ) : (
            <>
              <Send className="w-5 h-5" />
              <span className="text-[11px]">تسليم</span>
            </>
          )}
        </button>
      </nav>

      {/* Mobile Question Map Drawer */}
      {mapDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMapDrawerOpen(false);
          }}
        >
          <div className="w-full rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-5 space-y-4 animate-sheet-up safe-bottom max-h-[80dvh] overflow-y-auto">
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto" />
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">خريطة الأسئلة</h3>
              <button
                type="button"
                onClick={() => setMapDrawerOpen(false)}
                aria-label="إغلاق الخريطة"
                className="p-2 rounded-lg text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <QuestionMapContent />
          </div>
        </div>
      )}

      {/* PDF.js Slide-Over Review Panel */}
      <PdfViewerDrawer
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        pdfUrl={session.exam.review_pdf_url}
        title={`ملف مراجعة — ${session.exam.title}`}
      />

      {/* Submit Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="تأكيد تسليم الامتحان"
        maxWidth="max-w-md"
      >
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60">
              <div className="font-display text-xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {answeredCount}
              </div>
              <div className="text-[11px] text-emerald-800 dark:text-emerald-400">مُجاب</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="font-display text-xl font-bold tabular-nums">
                {questions.length - answeredCount}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">غير مجاب</div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
              <div className="font-display text-xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {flagged.length}
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-400">للمراجعة</div>
            </div>
          </div>

          {questions.length - answeredCount > 0 && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                لا يزال لديك {questions.length - answeredCount} سؤال غير مجاب. بعد التسليم لا يمكن تعديل الإجابات.
              </span>
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit(false)}
              className="flex-1 min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'جارٍ التصحيح...' : 'تأكيد التسليم الآن'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="min-h-[46px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold cursor-pointer"
            >
              متابعة الحل
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
