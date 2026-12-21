import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  GripVertical,
  XCircle,
  Sparkles,
} from 'lucide-react';
import type { QuestionFeedback, StudentQuestion } from '../types';
import { QUESTION_TYPE_LABELS } from '../lib/format';

export function QuestionRenderer({
  question,
  index,
  total,
  value,
  onChange,
  instantFeedbackAllowed,
  neutralMode,
  feedback,
  onCheckQuestion,
  checking,
  disabled = false,
}: {
  question: StudentQuestion;
  index: number;
  total: number;
  value: unknown;
  onChange: (nextVal: unknown) => void;
  instantFeedbackAllowed: boolean;
  neutralMode: boolean;
  feedback?: QuestionFeedback;
  onCheckQuestion?: () => void;
  checking?: boolean;
  disabled?: boolean;
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const qType = question.question_type;
  const usesOptions =
    qType === 'mcq' ||
    qType === 'true_false' ||
    ((qType === 'image_question' || qType === 'code_question' || qType === 'custom') &&
      question.options.length > 0 &&
      question.config?.input_mode !== 'text');

  const orderingItems: string[] =
    Array.isArray(value) && value.length === question.ordering_items.length
      ? (value as string[])
      : question.ordering_items;

  const moveOrderItem = (from: number, to: number) => {
    if (disabled || to < 0 || to >= orderingItems.length) return;
    const copy = [...orderingItems];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    onChange(copy);
  };

  const toggleMultiOption = (optId: number) => {
    if (disabled) return;
    const current = Array.isArray(value) ? (value as number[]).map(Number) : [];
    const exists = current.includes(optId);
    const next = exists ? current.filter((id) => id !== optId) : [...current, optId];
    onChange(next);
  };

  const blanksValues: string[] = (() => {
    const count = Math.max(1, question.blanks.length);
    const arr = Array.isArray(value) ? value.map((v) => String(v ?? '')) : [];
    while (arr.length < count) arr.push('');
    return arr.slice(0, count);
  })();

  const hasAnswer =
    value !== undefined &&
    value !== null &&
    !(typeof value === 'string' && value.trim() === '') &&
    !(Array.isArray(value) && value.length === 0);

  return (
    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5">
      {/* Unboxed quiet metadata header */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            سؤال {index + 1} من {total}
          </span>
          <span aria-hidden="true">·</span>
          <span>{QUESTION_TYPE_LABELS[qType]}</span>
        </div>
        <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
          {question.points} {question.points === 1 ? 'درجة' : 'درجات'}
        </span>
      </div>

      {/* Prompt */}
      <h2
        dir="auto"
        className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 leading-relaxed"
      >
        {question.prompt}
      </h2>

      {/* Optional image attachment */}
      {question.image_url && !imgFailed && (
        <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex justify-center p-2">
          <img
            src={question.image_url}
            alt="صورة توضيحية للسؤال"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="max-h-72 w-auto object-contain rounded-lg"
          />
        </div>
      )}

      {/* Optional code snippet (strictly LTR) */}
      {question.code_snippet && (
        <div
          dir="ltr"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 overflow-x-auto text-left"
        >
          <div className="px-4 py-2 border-b border-slate-800 text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>{question.code_language || 'code'}</span>
          </div>
          <pre className="p-4 text-xs sm:text-sm font-mono leading-relaxed overflow-x-auto">
            <code>{question.code_snippet}</code>
          </pre>
        </div>
      )}

      {/* Answer Controls */}
      <div className="space-y-3 pt-1">
        {usesOptions && (
          <div className={qType === 'true_false' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-2.5'}>
            {question.options.map((opt, idx) => {
              const selected = Number(value) === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(opt.id)}
                  className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-right flex items-center gap-3 transition-colors cursor-pointer disabled:cursor-default ${
                    selected
                      ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 dark:border-blue-500 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full border text-xs font-mono tabular-nums inline-flex items-center justify-center shrink-0 transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {selected ? <Check className="w-4 h-4" /> : idx + 1}
                  </span>
                  <span dir="auto" className="text-sm sm:text-base font-medium leading-snug flex-1">
                    {opt.option_text}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {qType === 'multiple_select' && (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يمكنك اختيار أكثر من إجابة صحيحة واحدة.
            </p>
            {question.options.map((opt) => {
              const selectedArr = Array.isArray(value) ? (value as number[]).map(Number) : [];
              const selected = selectedArr.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleMultiOption(opt.id)}
                  className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-right flex items-center gap-3 transition-colors cursor-pointer disabled:cursor-default ${
                    selected
                      ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 dark:border-blue-500 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md border inline-flex items-center justify-center shrink-0 transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span dir="auto" className="text-sm sm:text-base font-medium leading-snug flex-1">
                    {opt.option_text}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {qType === 'fill_blank' && (
          <div className="space-y-3">
            {Array.from({ length: Math.max(1, question.blanks.length) }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  {question.blanks[i]?.label || `الفراغ ${i + 1}`}
                </label>
                <input
                  type="text"
                  dir="auto"
                  disabled={disabled}
                  value={blanksValues[i] || ''}
                  onChange={(e) => {
                    const next = [...blanksValues];
                    next[i] = e.target.value;
                    onChange(next);
                  }}
                  placeholder="اكتب الإجابة هنا..."
                  className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>
            ))}
          </div>
        )}

        {qType === 'ordering' && (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اسحب العناصر أو استخدم أزرار الأعلى والأسفل لترتيبها بالشكل الصحيح.
            </p>
            {orderingItems.map((item, idx) => (
              <div
                key={`${item}-${idx}`}
                draggable={!disabled}
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    moveOrderItem(dragIdx, idx);
                  }
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className={`flex items-center gap-3 px-3.5 py-3 rounded-xl border transition-colors ${
                  dragIdx === idx
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <GripVertical className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block cursor-grab" />
                <span className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-mono tabular-nums inline-flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span dir="auto" className="text-sm font-medium flex-1 leading-snug">
                  {item}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={disabled || idx === 0}
                    onClick={() => moveOrderItem(idx, idx - 1)}
                    aria-label="تحريك للأعلى"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || idx === orderingItems.length - 1}
                    onClick={() => moveOrderItem(idx, idx + 1)}
                    aria-label="تحريك للأسفل"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {(qType === 'short_answer' ||
          ((qType === 'image_question' || qType === 'code_question') && !usesOptions)) && (
          <input
            type="text"
            dir="auto"
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder="اكتب إجابتك المختصرة هنا..."
            className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm sm:text-base focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
        )}

        {(qType === 'long_text' || (qType === 'custom' && !usesOptions)) && (
          <textarea
            rows={5}
            dir="auto"
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder="اكتب إجابتك التفصيلية هنا..."
            className="w-full p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-y"
          />
        )}
      </div>

      {/* Instant feedback trigger & result (only when enabled and not neutral mode) */}
      {instantFeedbackAllowed && !neutralMode && onCheckQuestion && (
        <div className="pt-2 space-y-3">
          {!feedback && (
            <button
              type="button"
              disabled={!hasAnswer || checking}
              onClick={onCheckQuestion}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
            >
              <Sparkles className="w-4 h-4" />
              {checking ? 'جارٍ التحقق...' : 'تحقق من إجابتي الآن'}
            </button>
          )}
          {feedback && (
            <div
              className={`rounded-xl border p-4 space-y-1.5 ${
                feedback.is_correct === 1
                  ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-100'
                  : 'border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                {feedback.is_correct === 1 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                )}
                <span>
                  {feedback.is_correct === 1
                    ? 'إجابة صحيحة'
                    : feedback.awarded_points > 0
                      ? 'إجابة صحيحة جزئيًا'
                      : 'إجابة غير صحيحة'}
                </span>
                <span className="tabular-nums text-xs opacity-80">
                  ({feedback.awarded_points} / {question.points})
                </span>
              </div>
              {feedback.explanation && (
                <p dir="auto" className="text-xs sm:text-sm leading-relaxed opacity-90">
                  {feedback.explanation}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
