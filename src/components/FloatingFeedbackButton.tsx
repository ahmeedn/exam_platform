import { useEffect, useState } from 'react';
import { Check, Star } from 'lucide-react';
import { apiRequest, getStoredStudentIdentity } from '../lib/api';
import { Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

export function FloatingFeedbackButton({
  examId,
  attemptId,
  initialFeedback,
  offsetForBottomNav = false,
}: {
  examId?: number | null;
  attemptId?: number | null;
  initialFeedback?: { rating: number; message: string } | null;
  offsetForBottomNav?: boolean;
}) {
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(initialFeedback?.rating ?? 5);
  const [message, setMessage] = useState(initialFeedback?.message ?? '');
  const [done, setDone] = useState(Boolean(initialFeedback));
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (initialFeedback) {
      setDone(true);
      setRating(initialFeedback.rating);
      setMessage(initialFeedback.message);
    }
  }, [initialFeedback]);

  const handleSubmit = async () => {
    setSending(true);
    try {
      const studentUid = getStoredStudentIdentity().student_uid;
      await apiRequest('/api/feedback', {
        method: 'POST',
        body: {
          student_uid: studentUid || null,
          exam_id: examId ?? null,
          attempt_id: attemptId ?? null,
          rating,
          message: message.trim(),
        },
      });
      setDone(true);
      setOpen(false);
      showToast('شكرًا لك! تم إرسال تقييمك بنجاح.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إرسال التقييم', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="قيّم تجربتك في المنصة"
        className={`fixed left-4 ${
          offsetForBottomNav ? 'bottom-20 md:bottom-6' : 'bottom-6'
        } z-40 min-h-[46px] px-4 rounded-full bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white shadow-lg border border-slate-700/40 dark:border-blue-400/30 inline-flex items-center gap-2 text-xs sm:text-sm font-semibold transition-transform active:scale-[0.97] cursor-pointer safe-bottom whitespace-nowrap`}
      >
        {done ? (
          <Check className="w-4 h-4 text-emerald-400 dark:text-white shrink-0" />
        ) : (
          <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
        )}
        <span>{done ? 'تم التقييم' : 'قيّم تجربتك'}</span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="قيّم تجربتك في المنصة"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            ملاحظاتك تساعدنا في تحسين جودة الامتحانات وتجربة الاستخدام.
          </p>

          <div className="flex items-center justify-center gap-1.5 py-2">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                disabled={done}
                onClick={() => setRating(star)}
                aria-label={`تقييم ${star} من 5`}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:cursor-default"
              >
                <Star
                  className={`w-7 h-7 transition-colors ${
                    star <= rating
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-300 dark:text-slate-700'
                  }`}
                />
              </button>
            ))}
          </div>

          {done ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-sm text-emerald-800 dark:text-emerald-300 text-center space-y-1">
              <p className="font-semibold">تم استلام تقييمك بنجاح ({rating}/5)</p>
              {message && <p className="text-xs opacity-90">{message}</p>}
            </div>
          ) : (
            <>
              <textarea
                rows={3}
                dir="auto"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="رسالة اختيارية للأدمن..."
                className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-none"
              />
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleSubmit}
                  className="flex-1 min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {sending ? 'جارٍ الإرسال...' : 'إرسال التقييم'}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="min-h-[46px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
