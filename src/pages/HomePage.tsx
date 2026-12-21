import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Home,
  LayoutDashboard,
  Trophy,
} from 'lucide-react';
import type { PublicExamCard } from '../types';
import { apiRequest } from '../lib/api';
import { EXAM_STATUS_LABELS } from '../lib/format';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { CardSkeleton } from '../components/ui/Skeletons';

export function HomePage({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const [exams, setExams] = useState<PublicExamCard[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ settings: Record<string, string>; exams: PublicExamCard[] }>(
      '/api/public/bootstrap'
    )
      .then((data) => {
        if (!active) return;
        setSettings(data?.settings && typeof data.settings === 'object' ? data.settings : {});
        setExams(Array.isArray(data?.exams) ? data.exams : []);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل الامتحانات.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const brandName = settings?.platform_name || 'منصة الامتحانات الذكية';

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-safe-nav md:pb-0">
      {/* 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-top">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="font-display text-lg font-extrabold text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {brandName}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#exams-list"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              الامتحانات
            </a>
            <button
              type="button"
              onClick={() => navigate('/leaderboard')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              لوحة الشرف
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              لوحة التحكم
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="hidden sm:inline-flex min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              إدارة المنصة
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
        {/* Clean Editorial Hero */}
        <section className="max-w-3xl space-y-5">
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-slate-900 dark:text-white leading-[1.25] text-balance">
            امتحانات تفاعلية بتصحيح فوري ولوحة شرف واضحة
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            {settings?.platform_tagline ||
              'ادخل مباشرة باسمك الكامل دون الحاجة لتسجيل حساب، استعن بملف المراجعة PDF أثناء الحل، واحصل على نتيجتك وترتيبك فور التسليم.'}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {exams[0] ? (
              <button
                type="button"
                onClick={() => navigate(`/exam/${exams[0].slug}`)}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>ابدأ الامتحان الأول</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>إنشاء أول امتحان</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/leaderboard')}
              className="min-h-[46px] px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trophy className="w-4 h-4" />
              <span>لوحة الشرف</span>
            </button>
          </div>
        </section>

        {/* Exams Directory */}
        <section id="exams-list" className="space-y-6">
          <div className="flex items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                الامتحانات المتاحة
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                اختر امتحانًا لبدء الحل مباشرة أو استعراض ترتيب المشاركين
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {exams.length} امتحانات
            </span>
          </div>

          {error && (
            <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <CardSkeleton />
              <CardSkeleton />
              <CardSkeleton />
            </div>
          ) : exams.length === 0 ? (
            <div className="text-center py-16 px-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <BookOpen className="w-10 h-10 mx-auto text-slate-400 mb-3" />
              <p className="font-display font-bold text-lg">لا توجد امتحانات متاحة حاليًا</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
                يمكنك إضافة امتحان جديد من لوحة تحكم الأدمن.
              </p>
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
              >
                فتح لوحة التحكم
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {exams.map((exam) => (
                <article
                  key={exam.id}
                  className="group flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700"
                >
                  <button
                    type="button"
                    onClick={() => navigate(`/exam/${exam.slug}`)}
                    className="relative aspect-[16/9] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 block cursor-pointer"
                  >
                    {exam.cover_image ? (
                      <img
                        src={exam.cover_image}
                        alt={exam.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                        <BookOpen className="w-10 h-10" />
                      </div>
                    )}
                  </button>

                  <div className="p-5 flex-1 flex flex-col gap-3">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{EXAM_STATUS_LABELS[exam.status]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{exam.question_count} أسئلة</span>
                      <span aria-hidden="true">·</span>
                      <span>{exam.duration_minutes} دقيقة</span>
                    </div>

                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white leading-snug">
                      {exam.title}
                    </h3>

                    <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed flex-1">
                      {exam.description}
                    </p>

                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1 tabular-nums">
                      <span>{exam.participant_count} مشارك</span>
                      {exam.review_pdf_url && (
                        <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400">
                          <FileText className="w-3.5 h-3.5" />
                          <span>مرفق PDF</span>
                        </span>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/exam/${exam.slug}`)}
                        className="flex-1 min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        دخول الامتحان
                      </button>
                      {exam.show_leaderboard && (
                        <button
                          type="button"
                          onClick={() => navigate(`/leaderboard/${exam.slug}`)}
                          aria-label="عرض لوحة الشرف"
                          className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Trophy className="w-4 h-4" />
                          <span>الترتيب</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-6 px-4 sm:px-6 hidden md:block">
        <div className="max-w-6xl mx-auto flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{brandName}</span>
          <span>تصحيح فوري على الخادم · دعم كامل للهواتف · وضع ليلي ونهاري</span>
        </div>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 safe-bottom">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex flex-col items-center justify-center gap-1 text-blue-600 dark:text-blue-400 font-semibold cursor-pointer"
        >
          <Home className="w-5 h-5" />
          <span className="text-[11px]">الرئيسية</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/leaderboard')}
          className="flex flex-col items-center justify-center gap-1 text-slate-500 dark:text-slate-400 cursor-pointer"
        >
          <Trophy className="w-5 h-5" />
          <span className="text-[11px]">لوحة الشرف</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="flex flex-col items-center justify-center gap-1 text-slate-500 dark:text-slate-400 cursor-pointer"
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-[11px]">الإدارة</span>
        </button>
      </nav>
    </div>
  );
}
