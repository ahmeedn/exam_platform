import { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  ListChecks,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import { apiRequest, downloadAdminExport } from '../../lib/api';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';

export interface AdminExamItem {
  id: number;
  slug: string;
  title: string;
  description: string;
  instructions: string;
  cover_image: string | null;
  review_pdf_file_id: number | null;
  review_pdf_url: string | null;
  duration_minutes: number;
  pass_percentage: number;
  pass_mode: 'auto' | 'manual';
  starts_at: string | null;
  ends_at: string | null;
  is_active: number;
  allow_multiple_attempts: number;
  max_attempts: number;
  shuffle_questions: number;
  shuffle_options: number;
  show_explanations: number;
  instant_feedback: number;
  neutral_mode: number;
  show_leaderboard: number;
  leaderboard_mode: 'best_attempt' | 'all_attempts';
  results_visible: number;
  question_count: number;
  total_points: number;
  completed_attempts: number;
  avg_percentage: number;
}

const emptyForm = {
  title: '',
  slug: '',
  description: '',
  instructions: '',
  cover_image: '',
  review_pdf_url: '',
  duration_minutes: 30,
  pass_mode: 'auto' as 'auto' | 'manual',
  pass_percentage: 50,
  starts_at: '',
  ends_at: '',
  is_active: true,
  allow_multiple_attempts: true,
  max_attempts: 0,
  shuffle_questions: false,
  shuffle_options: false,
  show_explanations: true,
  instant_feedback: false,
  neutral_mode: false,
  show_leaderboard: true,
  leaderboard_mode: 'best_attempt' as 'best_attempt' | 'all_attempts',
  results_visible: true,
};

export function AdminExamsTab({
  onManageQuestions,
}: {
  onManageQuestions: (examId: number, title: string) => void;
}) {
  const { showToast } = useToast();
  const [exams, setExams] = useState<AdminExamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [pdfFiles, setPdfFiles] = useState<Array<{ id: number; original_name: string; url: string }>>([]);

  const loadExams = useCallback(() => {
    setLoading(true);
    apiRequest<{ exams: AdminExamItem[] }>('/api/admin/exams', { admin: true })
      .then((res) => {
        setExams(res.exams);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadExams();
    apiRequest<{ files: Array<{ id: number; original_name: string; url: string; file_type: string }> }>(
      '/api/admin/files',
      { admin: true }
    )
      .then((r) => setPdfFiles(r.files.filter((f) => f.file_type === 'pdf')))
      .catch(() => {});
  }, [loadExams]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (ex: AdminExamItem) => {
    setEditingId(ex.id);
    setForm({
      title: ex.title,
      slug: ex.slug,
      description: ex.description || '',
      instructions: ex.instructions || '',
      cover_image: ex.cover_image || '',
      review_pdf_url: ex.review_pdf_url || '',
      duration_minutes: ex.duration_minutes,
      pass_mode: ex.pass_mode || 'auto',
      pass_percentage: ex.pass_percentage,
      starts_at: ex.starts_at ? ex.starts_at.slice(0, 16) : '',
      ends_at: ex.ends_at ? ex.ends_at.slice(0, 16) : '',
      is_active: Boolean(ex.is_active),
      allow_multiple_attempts: Boolean(ex.allow_multiple_attempts),
      max_attempts: ex.max_attempts || 0,
      shuffle_questions: Boolean(ex.shuffle_questions),
      shuffle_options: Boolean(ex.shuffle_options),
      show_explanations: Boolean(ex.show_explanations),
      instant_feedback: Boolean(ex.instant_feedback),
      neutral_mode: Boolean(ex.neutral_mode),
      show_leaderboard: Boolean(ex.show_leaderboard),
      leaderboard_mode: ex.leaderboard_mode || 'best_attempt',
      results_visible: Boolean(ex.results_visible),
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      showToast('يرجى إدخال عنوان الامتحان', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        slug: form.slug.trim() || undefined,
        cover_image: form.cover_image.trim() || null,
        review_pdf_url: form.review_pdf_url.trim() || null,
        starts_at: form.starts_at || null,
        ends_at: form.ends_at || null,
        duration_minutes: Number(form.duration_minutes) || 30,
        pass_percentage: Number(form.pass_percentage) || 50,
        max_attempts: Number(form.max_attempts) || 0,
      };
      if (editingId) {
        await apiRequest(`/api/admin/exams/${editingId}`, {
          method: 'PUT',
          admin: true,
          body: payload,
        });
        showToast('تم تحديث إعدادات الامتحان', 'success');
      } else {
        await apiRequest('/api/admin/exams', {
          method: 'POST',
          admin: true,
          body: payload,
        });
        showToast('تم إنشاء الامتحان بنجاح', 'success');
      }
      setModalOpen(false);
      loadExams();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل الحفظ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (ex: AdminExamItem, field: 'is_active' | 'results_visible') => {
    try {
      await apiRequest(`/api/admin/exams/${ex.id}`, {
        method: 'PUT',
        admin: true,
        body: { [field]: !Boolean(ex[field]) },
      });
      loadExams();
      showToast('تم تحديث الحالة', 'success');
    } catch {
      showToast('تعذر التحديث', 'error');
    }
  };

  const deleteExam = async (ex: AdminExamItem) => {
    if (!window.confirm(`هل أنت متأكد من حذف امتحان "${ex.title}" وجميع أسئلته ونتائجه؟`)) return;
    try {
      await apiRequest(`/api/admin/exams/${ex.id}`, { method: 'DELETE', admin: true });
      loadExams();
      showToast('تم حذف الامتحان', 'success');
    } catch {
      showToast('تعذر حذف الامتحان', 'error');
    }
  };

  const copyShareUrl = (slug: string) => {
    const url = `${window.location.origin}${window.location.pathname}#/exam/${slug}`;
    navigator.clipboard?.writeText(url).then(
      () => showToast('تم نسخ رابط الامتحان', 'success'),
      () => showToast('تعذر النسخ', 'error')
    );
  };

  const handleExport = async (ex: AdminExamItem, format: 'csv' | 'xlsx') => {
    try {
      await downloadAdminExport(ex.id, format, `results-${ex.slug}.${format}`);
      showToast(`تم تصدير النتائج (${format.toUpperCase()})`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التصدير', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">إدارة الامتحانات</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            إنشاء وتعديل الامتحانات، إدارة الأسئلة، ومشاركة الروابط وتصدير النتائج
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          امتحان جديد
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جارٍ التحميل...</div>
        ) : exams.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">لا توجد امتحانات بعد.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {exams.map((ex) => (
              <div
                key={ex.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display font-bold text-base">{ex.title}</h3>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      ({ex.is_active ? 'مفعّل' : 'مُعطّل'} ·{' '}
                      {ex.results_visible ? 'النتائج ظاهرة' : 'النتائج مخفية'})
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {ex.question_count} سؤال · {ex.duration_minutes} د · {ex.completed_attempts}{' '}
                    محاولة · المتوسط {ex.avg_percentage}%
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onManageQuestions(ex.id, ex.title)}
                    className="min-h-[38px] px-3 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    الأسئلة ({ex.question_count})
                  </button>
                  <button
                    type="button"
                    onClick={() => copyShareUrl(ex.slug)}
                    title="نسخ الرابط"
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">رابط</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(ex)}
                    title="تعديل"
                    className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFlag(ex, 'is_active')}
                    title={ex.is_active ? 'تعطيل' : 'تفعيل'}
                    className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Power
                      className={`w-3.5 h-3.5 ${ex.is_active ? 'text-emerald-600' : 'text-slate-400'}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFlag(ex, 'results_visible')}
                    title={ex.results_visible ? 'إخفاء النتائج' : 'إظهار النتائج'}
                    className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
                  >
                    {ex.results_visible ? (
                      <Eye className="w-3.5 h-3.5 text-blue-600" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ex, 'csv')}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ex, 'xlsx')}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteExam(ex)}
                    title="حذف"
                    className="min-h-[38px] min-w-[38px] rounded-lg border border-rose-200 dark:border-rose-900/70 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create/Edit Exam Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'تعديل إعدادات الامتحان' : 'إنشاء امتحان جديد'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">عنوان الامتحان *</label>
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">الرابط المختصر (Slug)</label>
              <input
                dir="ltr"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                placeholder="exam-slug"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">المدة (بالدقائق)</label>
              <input
                type="number"
                min={1}
                value={form.duration_minutes}
                onChange={(e) => setForm({ ...form, duration_minutes: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">الوصف</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">التعليمات</label>
              <textarea
                rows={2}
                value={form.instructions}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">درجة النجاح</label>
              <select
                value={form.pass_mode}
                onChange={(e) => setForm({ ...form, pass_mode: e.target.value as 'auto' | 'manual' })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              >
                <option value="auto">تلقائية (50%)</option>
                <option value="manual">يدوية</option>
              </select>
            </div>

            {form.pass_mode === 'manual' && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">نسبة النجاح (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.pass_percentage}
                  onChange={(e) => setForm({ ...form, pass_percentage: Number(e.target.value) })}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">وضع لوحة الشرف</label>
              <select
                value={form.leaderboard_mode}
                onChange={(e) =>
                  setForm({ ...form, leaderboard_mode: e.target.value as 'best_attempt' | 'all_attempts' })
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              >
                <option value="best_attempt">أفضل محاولة لكل طالب</option>
                <option value="all_attempts">جميع المحاولات</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">ملف مراجعة PDF</label>
              <select
                value={form.review_pdf_url}
                onChange={(e) => setForm({ ...form, review_pdf_url: e.target.value })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              >
                <option value="">بدون ملف مراجعة</option>
                {pdfFiles.map((f) => (
                  <option key={f.id} value={f.url}>
                    {f.original_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">موعد البدء (اختياري)</label>
              <input
                type="datetime-local"
                value={form.starts_at}
                onChange={(e) => setForm({ ...form, starts_at: e.target.value })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">موعد الانتهاء (اختياري)</label>
              <input
                type="datetime-local"
                value={form.ends_at}
                onChange={(e) => setForm({ ...form, ends_at: e.target.value })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            {(
              [
                ['is_active', 'الامتحان مفعّل للطلاب'],
                ['allow_multiple_attempts', 'السماح بتعدد المحاولات'],
                ['shuffle_questions', 'خلط ترتيب الأسئلة'],
                ['shuffle_options', 'خلط ترتيب الاختيارات'],
                ['show_explanations', 'إظهار التصحيح والشرح'],
                ['instant_feedback', 'تفعيل التصحيح الفوري'],
                ['neutral_mode', 'الوضع المحايد (إخفاء الصحيح أثناء الحل)'],
                ['show_leaderboard', 'إظهار لوحة الشرف'],
                ['results_visible', 'إظهار النتائج للطلاب'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={Boolean(form[key])}
                  onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="flex gap-3 pt-3">
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="flex-1 min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'جارٍ الحفظ...' : editingId ? 'حفظ التعديلات' : 'إنشاء الامتحان'}
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[46px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
