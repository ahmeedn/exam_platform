import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Award,
  Search,
  Trophy,
} from 'lucide-react';
import type { LeaderboardEntry, PublicExamCard } from '../types';
import { apiRequest, getStoredStudentIdentity } from '../lib/api';
import { formatDurationArabic } from '../lib/format';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Avatar } from '../components/ui/Avatar';
import { TableSkeleton } from '../components/ui/Skeletons';

interface LeaderboardPayload {
  exam: {
    id: number;
    slug: string;
    title: string;
    leaderboard_mode: 'best_attempt' | 'all_attempts';
    show_leaderboard: boolean;
    total_points: number;
  };
  participant_count: number;
  entries_count: number;
  current_student_entry: LeaderboardEntry | null;
  entries: LeaderboardEntry[];
}

export function LeaderboardPage({
  slug,
  navigate,
}: {
  slug?: string;
  navigate: (path: string) => void;
}) {
  const currentStudentUid = getStoredStudentIdentity().student_uid || '';
  const [exams, setExams] = useState<PublicExamCard[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>(slug || '');
  const [data, setData] = useState<LeaderboardPayload | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const myRowRef = useRef<HTMLTableRowElement | null>(null);
  const myCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    apiRequest<{ exams: PublicExamCard[] }>('/api/public/bootstrap')
      .then((res) => {
        const list = Array.isArray(res?.exams) ? res.exams : [];
        setExams(list);
        if (!selectedSlug && list[0]) {
          setSelectedSlug(list[0].slug);
        }
        if (list.length === 0) setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, [selectedSlug]);

  useEffect(() => {
    if (slug && slug !== selectedSlug) {
      setSelectedSlug(slug);
    }
  }, [slug, selectedSlug]);

  useEffect(() => {
    if (!selectedSlug) return;
    let active = true;
    setLoading(true);
    const qs = currentStudentUid ? `?student_uid=${encodeURIComponent(currentStudentUid)}` : '';
    apiRequest<LeaderboardPayload>(
      `/api/exams/${encodeURIComponent(selectedSlug)}/leaderboard${qs}`
    )
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setData(null);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSlug, currentStudentUid]);

  const filteredEntries = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.entries;
    return data.entries.filter(
      (e) =>
        e.full_name.toLowerCase().includes(q) || e.student_uid.toLowerCase().includes(q)
    );
  }, [data, search]);

  const top3 = data ? data.entries.slice(0, 3) : [];
  // Visual podium order: 2nd (right in RTL or left), 1st (center elevated), 3rd
  const podiumOrder =
    top3.length >= 3 ? [top3[1], top3[0], top3[2]] : top3;

  const scrollToCurrentStudent = () => {
    setSearch('');
    setTimeout(() => {
      if (window.innerWidth >= 768 && myRowRef.current) {
        myRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (myCardRef.current) {
        myCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-14">
      {/* Simple calm top bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-top">
        <div className="max-w-5xl mx-auto h-full px-4 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[40px] inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
            <span>الرئيسية</span>
          </button>

          <div className="text-center min-w-0 flex-1">
            <h1 className="font-display font-bold text-sm sm:text-base truncate">
              {data?.exam.title || 'لوحة الشرف'}
            </h1>
          </div>

          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 sm:py-8 space-y-6">
        {/* Clean metadata & exam picker strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-white">لوحة الشرف</span>
            {data && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{data.participant_count} مشارك</span>
                <span aria-hidden="true">·</span>
                <span>
                  {data.exam.leaderboard_mode === 'best_attempt'
                    ? 'أفضل محاولة'
                    : 'جميع المحاولات'}
                </span>
              </>
            )}
          </div>

          {exams.length > 1 && (
            <select
              value={selectedSlug}
              onChange={(e) => {
                setSelectedSlug(e.target.value);
                navigate(`/leaderboard/${e.target.value}`);
              }}
              aria-label="اختيار الامتحان"
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.slug}>
                  {ex.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Light bar showing current student's rank + quick jump */}
        {data?.current_student_entry && (
          <div className="px-4 py-3 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/30 flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <Award className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">
                ترتيبك الحالي:{' '}
                <strong className="tabular-nums">#{data.current_student_entry.rank}</strong>
                {' · '}
                <span className="tabular-nums">
                  {data.current_student_entry.earned_points} / {data.current_student_entry.total_points} ({data.current_student_entry.percentage}%)
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={scrollToCurrentStudent}
              className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>الانتقال لموقعي</span>
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Clean 3-place Podium */}
        {!loading && top3.length > 0 && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end pt-2">
            {podiumOrder.map((entry) => {
              const isFirst = entry.rank === 1;
              const isSecond = entry.rank === 2;
              const accentClass = isFirst
                ? 'border-amber-300 dark:border-amber-700/80 md:order-2 md:py-7'
                : isSecond
                  ? 'border-slate-300 dark:border-slate-700 md:order-1 md:py-5'
                  : 'border-orange-200 dark:border-orange-900/70 md:order-3 md:py-5';

              return (
                <div
                  key={entry.attempt_id}
                  className={`rounded-2xl border bg-white dark:bg-slate-900 p-5 text-center space-y-2.5 ${accentClass}`}
                >
                  <div className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                    {isFirst ? 'المركز الأول' : isSecond ? 'المركز الثاني' : 'المركز الثالث'}
                  </div>
                  <div className="flex justify-center">
                    <Avatar
                      src={entry.avatar_url}
                      name={entry.full_name}
                      size={isFirst ? 'xl' : 'lg'}
                    />
                  </div>
                  <h2 className="font-display font-bold text-base truncate" dir="auto">
                    {entry.full_name}
                  </h2>
                  <div className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {entry.earned_points}
                    <span className="text-xs font-normal text-slate-400">
                      {' '}
                      / {entry.total_points}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {entry.percentage}% · {entry.attempts_count} محاولة ·{' '}
                    {formatDurationArabic(entry.duration_seconds)}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Single-Card Ranking Table with Quick Search (6 exact columns) */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display font-bold text-base">الترتيب الكامل</h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم الطالب..."
                className="w-full min-h-[40px] pr-9 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : filteredEntries.length === 0 ? (
            <div className="py-14 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
              {search ? 'لا توجد نتائج مطابقة للبحث.' : 'لا توجد مشاركات مكتملة بعد.'}
            </div>
          ) : (
            <>
              {/* Desktop 6-Column Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-semibold w-20">المركز</th>
                      <th className="py-3 px-4 font-semibold">الطالب</th>
                      <th className="py-3 px-4 font-semibold">الدرجة</th>
                      <th className="py-3 px-4 font-semibold">النسبة المئوية</th>
                      <th className="py-3 px-4 font-semibold">المحاولات</th>
                      <th className="py-3 px-4 font-semibold">وقت الحل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredEntries.map((entry) => {
                      const isMe = Boolean(
                        currentStudentUid && entry.student_uid === currentStudentUid
                      );
                      return (
                        <tr
                          key={entry.attempt_id}
                          ref={isMe ? myRowRef : null}
                          className={`transition-colors ${
                            isMe
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3.5 px-4 font-mono font-bold tabular-nums text-slate-700 dark:text-slate-200">
                            #{entry.rank}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <Avatar src={entry.avatar_url} name={entry.full_name} size="sm" />
                              <span dir="auto" className="font-semibold">
                                {entry.full_name}
                                {isMe && (
                                  <span className="mr-2 text-[11px] font-normal text-blue-600 dark:text-blue-400">
                                    (أنت)
                                  </span>
                                )}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono font-semibold tabular-nums">
                            {entry.earned_points} / {entry.total_points}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {entry.percentage}%
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {entry.attempts_count}
                          </td>
                          <td className="py-3.5 px-4 tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {formatDurationArabic(entry.duration_seconds)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEntries.map((entry) => {
                  const isMe = Boolean(
                    currentStudentUid && entry.student_uid === currentStudentUid
                  );
                  return (
                    <div
                      key={entry.attempt_id}
                      ref={isMe ? myCardRef : null}
                      className={`p-4 space-y-2.5 ${
                        isMe ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums w-7 shrink-0">
                            #{entry.rank}
                          </span>
                          <Avatar src={entry.avatar_url} name={entry.full_name} size="sm" />
                          <span dir="auto" className="font-semibold text-sm truncate">
                            {entry.full_name}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-sm tabular-nums shrink-0">
                          {entry.earned_points}/{entry.total_points}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pr-10 tabular-nums">
                        <span>النسبة: {entry.percentage}%</span>
                        <span>المحاولات: {entry.attempts_count}</span>
                        <span>{formatDurationArabic(entry.duration_seconds)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
