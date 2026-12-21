import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Edit3,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { QuestionType } from '../../types';
import { apiRequest } from '../../lib/api';
import { QUESTION_TYPE_LABELS } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';

interface AdminQuestion {
  id: number;
  order_index: number;
  question_type: QuestionType;
  prompt: string;
  points: number;
  explanation: string;
  image_url: string | null;
  code_snippet: string | null;
  code_language: string | null;
  options: Array<{ id?: number; option_text: string; is_correct: number | boolean }>;
  accepted_answers: string[];
  keywords: string[];
  blanks: Array<{ label?: string; accepted: string[] }>;
  ordering_items: string[];
  correct_order: string[];
}

const SAMPLE_JSON = JSON.stringify(
  {
    questions: [
      {
        question_type: 'mcq',
        prompt: 'ما هي وحدة قياس التردد؟',
        points: 5,
        explanation: 'التردد يقاس بوحدة الهرتز (Hz).',
        options: [
          { option_text: 'هرتز (Hz)', is_correct: true },
          { option_text: 'نيوتن (N)', is_correct: false },
          { option_text: 'جول (J)', is_correct: false },
        ],
      },
      {
        question_type: 'true_false',
        prompt: 'يدور كوكب الأرض حول الشمس مرة كل 365 يومًا تقريبًا.',
        points: 5,
        options: [
          { option_text: 'صح', is_correct: true },
          { option_text: 'خطأ', is_correct: false },
        ],
      },
    ],
  },
  null,
  2
);

export function AdminQuestionsEditor({
  examId,
  examTitle,
  onBack,
}: {
  examId: number;
  examTitle: string;
  onBack: () => void;
}) {
  const { showToast } = useToast();
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingQId, setEditingQId] = useState<number | null>(null);
  const [qType, setQType] = useState<QuestionType>('mcq');
  const [prompt, setPrompt] = useState('');
  const [points, setPoints] = useState(10);
  const [explanation, setExplanation] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [codeSnippet, setCodeSnippet] = useState('');
  const [codeLanguage, setCodeLanguage] = useState('javascript');
  const [options, setOptions] = useState<Array<{ option_text: string; is_correct: boolean }>>([
    { option_text: '', is_correct: true },
    { option_text: '', is_correct: false },
  ]);
  const [textList, setTextList] = useState('');
  const [orderingText, setOrderingText] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState(SAMPLE_JSON);
  const [previewList, setPreviewList] = useState<Array<{ question_type: string; prompt: string; points: number }> | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  const loadQuestions = useCallback(() => {
    setLoading(true);
    apiRequest<{ questions: AdminQuestion[] }>(`/api/admin/exams/${examId}`, { admin: true })
      .then((res) => {
        setQuestions(res.questions);
        setSelectedIds([]);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [examId]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const openAdd = () => {
    setEditingQId(null);
    setQType('mcq');
    setPrompt('');
    setPoints(10);
    setExplanation('');
    setImageUrl('');
    setCodeSnippet('');
    setCodeLanguage('javascript');
    setOptions([
      { option_text: '', is_correct: true },
      { option_text: '', is_correct: false },
    ]);
    setTextList('');
    setOrderingText('');
    setEditModalOpen(true);
  };

  const openEdit = (q: AdminQuestion) => {
    setEditingQId(q.id);
    setQType(q.question_type);
    setPrompt(q.prompt);
    setPoints(q.points);
    setExplanation(q.explanation || '');
    setImageUrl(q.image_url || '');
    setCodeSnippet(q.code_snippet || '');
    setCodeLanguage(q.code_language || 'javascript');
    setOptions(
      q.options?.length
        ? q.options.map((o) => ({ option_text: o.option_text, is_correct: Boolean(o.is_correct) }))
        : [
            { option_text: '', is_correct: true },
            { option_text: '', is_correct: false },
          ]
    );
    if (q.question_type === 'short_answer') setTextList((q.accepted_answers || []).join('\n'));
    else if (q.question_type === 'long_text' || q.question_type === 'custom')
      setTextList((q.keywords || []).join('\n'));
    else if (q.question_type === 'fill_blank')
      setTextList((q.blanks || []).map((b) => b.accepted.join(',')).join('\n'));
    else setTextList('');
    setOrderingText((q.correct_order || []).join('\n'));
    setEditModalOpen(true);
  };

  const saveQuestion = async () => {
    if (!prompt.trim()) {
      showToast('يرجى كتابة نص السؤال', 'error');
      return;
    }
    const usesOptions =
      qType === 'mcq' ||
      qType === 'true_false' ||
      qType === 'multiple_select' ||
      qType === 'image_question' ||
      qType === 'code_question';

    const payload: Record<string, unknown> = {
      question_type: qType,
      prompt: prompt.trim(),
      points: Number(points) || 1,
      explanation: explanation.trim(),
      image_url: imageUrl.trim() || null,
      code_snippet: codeSnippet.trim() || null,
      code_language: codeLanguage,
    };

    if (usesOptions) {
      const cleanOpts = options.filter((o) => o.option_text.trim().length > 0);
      if (cleanOpts.length < 2) {
        showToast('أضف خيارين على الأقل لهذا النوع من الأسئلة', 'error');
        return;
      }
      payload.options = cleanOpts;
    }
    if (qType === 'short_answer') {
      payload.accepted_answers = textList
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (qType === 'long_text' || qType === 'custom') {
      payload.keywords = textList
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (qType === 'fill_blank') {
      payload.blanks = textList
        .split('\n')
        .map((line, i) => ({
          label: `الفراغ ${i + 1}`,
          accepted: line
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        }))
        .filter((b) => b.accepted.length > 0);
    }
    if (qType === 'ordering') {
      const items = orderingText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      payload.correct_order = items;
      payload.ordering_items = [...items].reverse();
    }

    try {
      if (editingQId) {
        await apiRequest(`/api/admin/exams/${examId}/questions/${editingQId}`, {
          method: 'PUT',
          admin: true,
          body: payload,
        });
        showToast('تم تحديث السؤال', 'success');
      } else {
        await apiRequest(`/api/admin/exams/${examId}/questions`, {
          method: 'POST',
          admin: true,
          body: payload,
        });
        showToast('تمت إضافة السؤال', 'success');
      }
      setEditModalOpen(false);
      loadQuestions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل حفظ السؤال', 'error');
    }
  };

  const moveQuestion = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const copy = [...questions];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setQuestions(copy);
    await apiRequest(`/api/admin/exams/${examId}/questions/reorder`, {
      method: 'POST',
      admin: true,
      body: { question_ids: copy.map((q) => q.id) },
    }).catch(() => showToast('تعذر حفظ الترتيب', 'error'));
  };

  const bulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`حذف ${selectedIds.length} سؤال محدد؟`)) return;
    try {
      await apiRequest(`/api/admin/exams/${examId}/questions/bulk-delete`, {
        method: 'POST',
        admin: true,
        body: { question_ids: selectedIds },
      });
      showToast('تم حذف الأسئلة المحددة', 'success');
      loadQuestions();
    } catch {
      showToast('فشل الحذف', 'error');
    }
  };

  const validateJsonPreview = () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(jsonInput);
      const list = Array.isArray(parsed) ? parsed : parsed.questions;
      if (!Array.isArray(list) || list.length === 0) {
        setJsonError('يجب أن يحتوي JSON على مصفوفة questions غير فارغة.');
        setPreviewList(null);
        return;
      }
      setPreviewList(list);
    } catch {
      setJsonError('صيغة JSON غير صحيحة. راجع الأقواس والفواصل.');
      setPreviewList(null);
    }
  };

  const confirmImport = async () => {
    if (!previewList) return;
    try {
      const res = await apiRequest<{ imported: number }>(
        `/api/admin/exams/${examId}/questions/import-json`,
        {
          method: 'POST',
          admin: true,
          body: { questions: previewList },
        }
      );
      showToast(`تم استيراد ${res.imported} سؤال بنجاح`, 'success');
      setImportOpen(false);
      loadQuestions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل الاستيراد', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            الامتحانات
          </button>
          <h2 className="font-display text-lg font-bold truncate">أسئلة: {examTitle}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={bulkDelete}
              className="min-h-[38px] px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف المحدد ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPreviewList(null);
              setJsonError(null);
              setImportOpen(true);
            }}
            className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            استيراد JSON
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            إضافة سؤال
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جارٍ التحميل...</div>
        ) : questions.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            لا توجد أسئلة بعد. أضف سؤالًا يدويًا أو استورد دفعة بصيغة JSON.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {questions.map((q, idx) => {
              const checked = selectedIds.includes(q.id);
              return (
                <div key={q.id} className="p-4 flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedIds((prev) =>
                        e.target.checked ? [...prev, q.id] : prev.filter((id) => id !== q.id)
                      )
                    }
                    className="mt-1.5 w-4 h-4 accent-blue-600 shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      #{idx + 1} · {QUESTION_TYPE_LABELS[q.question_type]} · {q.points} درجة
                    </div>
                    <p dir="auto" className="text-sm font-semibold leading-snug">
                      {q.prompt}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveQuestion(idx, -1)}
                      className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === questions.length - 1}
                      onClick={() => moveQuestion(idx, 1)}
                      className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(q)}
                      className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Question Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={editingQId ? 'تعديل السؤال' : 'إضافة سؤال جديد'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">نوع السؤال</label>
              <select
                value={qType}
                onChange={(e) => {
                  const next = e.target.value as QuestionType;
                  setQType(next);
                  if (next === 'true_false') {
                    setOptions([
                      { option_text: 'صح', is_correct: true },
                      { option_text: 'خطأ', is_correct: false },
                    ]);
                  }
                }}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              >
                {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">الدرجة</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">نص السؤال *</label>
            <textarea
              rows={3}
              dir="auto"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          {qType === 'image_question' && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">رابط الصورة</label>
              <input
                dir="ltr"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="/api/uploads/..."
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          )}

          {qType === 'code_question' && (
            <div className="space-y-2">
              <input
                dir="ltr"
                value={codeLanguage}
                onChange={(e) => setCodeLanguage(e.target.value)}
                placeholder="javascript / python"
                className="w-40 min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
              <textarea
                rows={4}
                dir="ltr"
                value={codeSnippet}
                onChange={(e) => setCodeSnippet(e.target.value)}
                placeholder="console.log('Hello');"
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 text-slate-100 text-xs font-mono"
              />
            </div>
          )}

          {(qType === 'mcq' ||
            qType === 'true_false' ||
            qType === 'multiple_select' ||
            qType === 'image_question' ||
            qType === 'code_question') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold">الاختيارات (حدّد الإجابة الصحيحة)</label>
                {qType !== 'true_false' && (
                  <button
                    type="button"
                    onClick={() => setOptions([...options, { option_text: '', is_correct: false }])}
                    className="text-xs text-blue-600 dark:text-blue-400 font-semibold cursor-pointer"
                  >
                    + خيار إضافي
                  </button>
                )}
              </div>
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type={qType === 'multiple_select' ? 'checkbox' : 'radio'}
                    name="correct_option"
                    checked={opt.is_correct}
                    onChange={() => {
                      if (qType === 'multiple_select') {
                        setOptions(
                          options.map((o, i) => (i === idx ? { ...o, is_correct: !o.is_correct } : o))
                        );
                      } else {
                        setOptions(options.map((o, i) => ({ ...o, is_correct: i === idx })));
                      }
                    }}
                    className="w-4 h-4 accent-emerald-600 shrink-0"
                  />
                  <input
                    dir="auto"
                    value={opt.option_text}
                    onChange={(e) =>
                      setOptions(
                        options.map((o, i) =>
                          i === idx ? { ...o, option_text: e.target.value } : o
                        )
                      )
                    }
                    placeholder={`الخيار ${idx + 1}`}
                    className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                  {qType !== 'true_false' && options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                      className="p-2 text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {(qType === 'short_answer' || qType === 'long_text' || qType === 'custom' || qType === 'fill_blank') && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {qType === 'short_answer'
                  ? 'الإجابات المقبولة (سطر لكل إجابة)'
                  : qType === 'fill_blank'
                    ? 'إجابات كل فراغ (سطر لكل فراغ، افصل البدائل بفاصلة)'
                    : 'الكلمات المفتاحية للتقييم المبدئي (سطر لكل كلمة)'}
              </label>
              <textarea
                rows={3}
                dir="auto"
                value={textList}
                onChange={(e) => setTextList(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          )}

          {qType === 'ordering' && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                العناصر بالترتيب الصحيح (سطر لكل عنصر)
              </label>
              <textarea
                rows={4}
                dir="auto"
                value={orderingText}
                onChange={(e) => setOrderingText(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">شرح الإجابة (اختياري)</label>
            <textarea
              rows={2}
              dir="auto"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={saveQuestion}
              className="flex-1 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
            >
              حفظ السؤال
            </button>
            <button
              type="button"
              onClick={() => setEditModalOpen(false)}
              className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </Modal>

      {/* JSON Bulk Import Modal with Live Preview */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="استيراد الأسئلة دفعة واحدة (JSON)"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <textarea
            rows={10}
            dir="ltr"
            value={jsonInput}
            onChange={(e) => {
              setJsonInput(e.target.value);
              setPreviewList(null);
            }}
            className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 text-slate-100 text-xs font-mono"
          />

          {jsonError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {jsonError}
            </div>
          )}

          {previewList && (
            <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2">
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                معاينة صالحة: {previewList.length} سؤال جاهز للاستيراد
              </div>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 max-h-36 overflow-y-auto">
                {previewList.map((q, i) => (
                  <li key={i} className="truncate">
                    {i + 1}. [{q.question_type}] {q.prompt} ({q.points || 1} درجة)
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex gap-3">
            {!previewList ? (
              <button
                type="button"
                onClick={validateJsonPreview}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold cursor-pointer"
              >
                تحقق ومعاينة
              </button>
            ) : (
              <button
                type="button"
                onClick={confirmImport}
                className="flex-1 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
              >
                تأكيد الاستيراد ({previewList.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
