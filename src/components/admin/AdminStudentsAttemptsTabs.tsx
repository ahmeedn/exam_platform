import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Search, UserCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatDurationArabic, QUESTION_TYPE_LABELS } from '../../lib/format';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';
import type { StudentQuestion } from '../../types';

export function AdminStudentsTab() {
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<
    Array<{
      id: number;
      student_uid: string;
      full_name: string;
      avatar_url: string | null;
      attempts_count: number;
      avg_percentage: number;
    }>
  >([]);
  const [exams, setExams] = useState<Array<{ id: number; title: string }>>([]);
  const [resetExamId, setResetExamId] = useState<string>('');
  const [profile, setProfile] = useState<{
    student: { id: number; student_uid: string; full_name: string; avatar_url: string | null };
    attempts: Array<{ id: number; exam_title: string; percentage: number; earned_points: number; total_points: number; submitted_at: string }>;
    name_history: Array<{ id: number; old_name: string; new_name: string; changed_at: string }>;
    activity_log: Array<{ id: number; action: string; details: string; exam_title: string | null; created_at: string }>;
  } | null>(null);

  const load = useCallback((q: string) => {
    apiRequest<{ students: typeof students }>(
      `/api/admin/students${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      { admin: true }
    )
      .then((res) => setStudents(res.students))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load(query);
  }, [query, load]);

  useEffect(() => {
    apiRequest<{ exams: Array<{ id: number; title: string }> }>('/api/admin/exams', { admin: true })
      .then((res) => setExams(res.exams))
      .catch(() => {});
  }, []);

  const openProfile = async (id: number) => {
    try {
      const data = await apiRequest<NonNullable<typeof profile>>(`/api/admin/students/${id}`, {
        admin: true,
      });
      setProfile(data);
    } catch {
      showToast('تعذر تحميل ملف الطالب', 'error');
    }
  };

  const resetAttempts = async () => {
    if (!profile || !resetExamId) return;
    if (!window.confirm('هل تريد حذف جميع محاولات هذا الطالب لهذا الامتحان؟')) return;
    try {
      await apiRequest(`/api/admin/students/${profile.student.id}/reset-exam`, {
        method: 'POST',
        admin: true,
        body: { exam_id: Number(resetExamId) },
      });
      showToast('تمت إعادة تعيين المحاولات', 'success');
      openProfile(profile.student.id);
      load(query);
    } catch {
      showToast('فشل إعادة التعيين', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">إدارة الطلاب</h2>
          <p className="text-xs text-slate-500">ابحث بالاسم الحالي أو السابق أو المعرّف الفريد STU</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم أو المعرّف..."
            className="w-full min-h-[42px] pr-9 pl-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {students.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">لا توجد نتائج مطابقة.</div>
        ) : (
          students.map((s) => (
            <div key={s.id} className="p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={s.avatar_url} name={s.full_name} size="md" />
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{s.full_name}</div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    {s.student_uid} · {s.attempts_count} محاولة · متوسط {s.avg_percentage}%
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openProfile(s.id)}
                className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <UserCheck className="w-3.5 h-3.5" />
                الملف
              </button>
            </div>
          ))
        )}
      </div>

      <Modal
        open={Boolean(profile)}
        onClose={() => setProfile(null)}
        title={profile ? `ملف الطالب: ${profile.student.full_name}` : ''}
        maxWidth="max-w-2xl"
      >
        {profile && (
          <div className="space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <Avatar src={profile.student.avatar_url} name={profile.student.full_name} size="lg" />
              <div>
                <div className="font-display font-bold text-lg">{profile.student.full_name}</div>
                <div className="font-mono text-xs text-slate-500">{profile.student.student_uid}</div>
              </div>
            </div>

            {/* Reset attempts control */}
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={resetExamId}
                onChange={(e) => setResetExamId(e.target.value)}
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              >
                <option value="">اختر امتحانًا لإعادة تعيين محاولات الطالب...</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!resetExamId}
                onClick={resetAttempts}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                إعادة تعيين
              </button>
            </div>

            {profile.name_history.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-500">سجل تغيير الأسماء</h4>
                <div className="space-y-1.5 text-xs">
                  {profile.name_history.map((h) => (
                    <div key={h.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      من <strong>{h.old_name}</strong> إلى <strong>{h.new_name}</strong> ·{' '}
                      <span className="text-slate-400">{formatDateTime(h.changed_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-500">المحاولات ({profile.attempts.length})</h4>
              <div className="space-y-1.5 text-xs">
                {profile.attempts.map((a) => (
                  <div key={a.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span>{a.exam_title}</span>
                    <span className="font-mono tabular-nums">
                      {a.earned_points}/{a.total_points} ({a.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-500">سجل النشاط</h4>
              <div className="space-y-1 text-xs max-h-48 overflow-y-auto">
                {profile.activity_log.map((l) => (
                  <div key={l.id} className="py-1.5 border-b border-slate-100 dark:border-slate-800 flex justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300">{l.details}</span>
                    <span className="text-slate-400 whitespace-nowrap">{formatDateTime(l.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function AdminAttemptsTab({
  initialAttemptId,
  onClearInitial,
}: {
  initialAttemptId?: number | null;
  onClearInitial?: () => void;
}) {
  const { showToast } = useToast();
  const [exams, setExams] = useState<Array<{ id: number; title: string }>>([]);
  const [filterExamId, setFilterExamId] = useState<string>('');
  const [attempts, setAttempts] = useState<
    Array<{
      id: number;
      full_name: string;
      student_uid: string;
      exam_title: string;
      earned_points: number;
      total_points: number;
      percentage: number;
      passed: number;
      duration_seconds: number;
      status: string;
      submitted_at: string | null;
    }>
  >([]);
  const [inspectData, setInspectData] = useState<{
    attempt: { id: number; full_name: string; student_uid: string; exam_title: string; earned_points: number; total_points: number; percentage: number };
    items: Array<{
      question: StudentQuestion;
      answer: { question_id: number; parsed_answer: unknown; awarded_points: number; max_points: number; grader_note: string };
    }>;
  } | null>(null);
  const [gradeDrafts, setGradeDrafts] = useState<Record<number, { points: string; note: string }>>({});

  useEffect(() => {
    apiRequest<{ exams: Array<{ id: number; title: string }> }>('/api/admin/exams', { admin: true })
      .then((res) => setExams(res.exams))
      .catch(() => {});
  }, []);

  const loadAttempts = useCallback(() => {
    const qs = filterExamId ? `?exam_id=${filterExamId}` : '';
    apiRequest<{ attempts: typeof attempts }>(`/api/admin/attempts${qs}`, { admin: true })
      .then((res) => setAttempts(res.attempts))
      .catch(() => {});
  }, [filterExamId]);

  useEffect(() => {
    loadAttempts();
  }, [loadAttempts]);

  const openInspect = useCallback(
    async (attemptId: number) => {
      try {
        const res = await apiRequest<NonNullable<typeof inspectData>>(
          `/api/admin/attempts/${attemptId}`,
          { admin: true }
        );
        setInspectData(res);
        const drafts: Record<number, { points: string; note: string }> = {};
        for (const item of res.items) {
          drafts[item.question.id] = {
            points: String(item.answer.awarded_points ?? 0),
            note: item.answer.grader_note || '',
          };
        }
        setGradeDrafts(drafts);
      } catch {
        showToast('تعذر تحميل تفاصيل المحاولة', 'error');
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (initialAttemptId) {
      openInspect(initialAttemptId);
      onClearInitial?.();
    }
  }, [initialAttemptId, openInspect, onClearInitial]);

  const saveOverride = async (qId: number, maxPoints: number) => {
    if (!inspectData) return;
    const d = gradeDrafts[qId];
    if (!d) return;
    const val = Math.max(0, Math.min(maxPoints, Number(d.points) || 0));
    try {
      const res = await apiRequest<{
        totals: { earned_points: number; total_points: number; percentage: number };
      }>(`/api/admin/attempts/${inspectData.attempt.id}/grade-answer`, {
        method: 'PUT',
        admin: true,
        body: {
          question_id: qId,
          awarded_points: val,
          grader_note: d.note,
        },
      });
      setInspectData({
        ...inspectData,
        attempt: { ...inspectData.attempt, ...res.totals },
      });
      loadAttempts();
      showToast('تم تعديل الدرجة وإعادة حساب المجموع تلقائيًا', 'success');
    } catch {
      showToast('تعذر حفظ الدرجة', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">المحاولات والنتائج</h2>
          <p className="text-xs text-slate-500">راجع إجابات أي طالب وعدّل درجات الأسئلة المقالية أو المخصصة</p>
        </div>
        <select
          value={filterExamId}
          onChange={(e) => setFilterExamId(e.target.value)}
          className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="">جميع الامتحانات</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.title}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {attempts.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">لا توجد محاولات مسجلة.</div>
        ) : (
          attempts.map((a) => (
            <div key={a.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold text-sm truncate">
                  {a.full_name} <span className="text-xs font-mono text-slate-400">({a.student_uid})</span>
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {a.exam_title} · {formatDurationArabic(a.duration_seconds)} · {a.status === 'in_progress' ? 'جارية' : a.passed ? 'ناجح' : 'لم يجتز'}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-sm font-bold tabular-nums">
                  {a.earned_points}/{a.total_points} ({a.percentage}%)
                </span>
                <button
                  type="button"
                  onClick={() => openInspect(a.id)}
                  className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                >
                  مراجعة وتعديل
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <Modal
        open={Boolean(inspectData)}
        onClose={() => setInspectData(null)}
        title={inspectData ? `تصحيح محاولة: ${inspectData.attempt.full_name}` : ''}
        maxWidth="max-w-3xl"
      >
        {inspectData && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold">{inspectData.attempt.exam_title}</span>
              <span className="font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
                المجموع الحالي: {inspectData.attempt.earned_points} / {inspectData.attempt.total_points} ({inspectData.attempt.percentage}%)
              </span>
            </div>

            {inspectData.items.map((item, idx) => {
              const draft = gradeDrafts[item.question.id] || { points: '0', note: '' };
              const ansStr =
                item.answer.parsed_answer === null || item.answer.parsed_answer === undefined
                  ? 'غير مجابة'
                  : Array.isArray(item.answer.parsed_answer)
                    ? item.answer.parsed_answer.join(' | ')
                    : item.question.options.find(
                        (o) => String(o.id) === String(item.answer.parsed_answer)
                      )?.option_text || String(item.answer.parsed_answer);
              return (
                <div
                  key={item.question.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="text-xs text-slate-500">
                    سؤال {idx + 1} · {QUESTION_TYPE_LABELS[item.question.question_type]} · الدرجة القصوى {item.question.points}
                  </div>
                  <p dir="auto" className="text-sm font-bold">
                    {item.question.prompt}
                  </p>
                  <div className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                    <strong>إجابة الطالب: </strong>
                    <span dir="auto">{ansStr}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max={item.question.points}
                      value={draft.points}
                      onChange={(e) =>
                        setGradeDrafts({
                          ...gradeDrafts,
                          [item.question.id]: { ...draft, points: e.target.value },
                        })
                      }
                      className="w-28 min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                    />
                    <input
                      value={draft.note}
                      onChange={(e) =>
                        setGradeDrafts({
                          ...gradeDrafts,
                          [item.question.id]: { ...draft, note: e.target.value },
                        })
                      }
                      placeholder="ملاحظة للطالب (اختياري)..."
                      className="flex-1 min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => saveOverride(item.question.id, item.question.points)}
                      className="min-h-[38px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      حفظ الدرجة
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
}
