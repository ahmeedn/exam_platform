import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatDurationArabic } from '../../lib/format';
import { Avatar } from '../ui/Avatar';

interface OverviewData {
  totals: {
    exams_count: number;
    students_count: number;
    completed_attempts: number;
    avg_percentage: number;
  };
  exam_performance: Array<{
    id: number;
    title: string;
    attempts_count: number;
    avg_percentage: number;
    passed_count: number;
  }>;
  top_students: Array<{
    id: number;
    student_uid: string;
    full_name: string;
    avatar_url: string | null;
    attempts_count: number;
    avg_percentage: number;
    best_percentage: number;
  }>;
  recent_attempts: Array<{
    id: number;
    earned_points: number;
    total_points: number;
    percentage: number;
    passed: number;
    duration_seconds: number;
    submitted_at: string;
    full_name: string;
    student_uid: string;
    exam_title: string;
  }>;
}

export function AdminOverviewTab({
  onInspectAttempt,
}: {
  onInspectAttempt: (attemptId: number) => void;
}) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<OverviewData>('/api/admin/overview', { admin: true })
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (!data) {
    return <p className="text-sm text-slate-500">تعذر تحميل الإحصائيات.</p>;
  }

  const kpis = [
    { label: 'إجمالي الامتحانات', value: data.totals.exams_count },
    { label: 'الطلاب المسجلون', value: data.totals.students_count },
    { label: 'المحاولات المكتملة', value: data.totals.completed_attempts },
    { label: 'متوسط الدرجات', value: `${data.totals.avg_percentage}%` },
  ];

  const chartData = data.exam_performance.map((e) => ({
    name: e.title.length > 18 ? e.title.slice(0, 18) + '…' : e.title,
    avg: Number(e.avg_percentage) || 0,
    attempts: e.attempts_count,
  }));

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Chart + Top Students */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base">متوسط الأداء لكل امتحان</h2>
            <span className="text-xs text-slate-500">النسبة المئوية (%)</span>
          </div>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  formatter={(value) => [`${value}%`, 'المتوسط']}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #cbd5e1',
                    fontSize: 12,
                    direction: 'rtl',
                  }}
                />
                <Bar dataKey="avg" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="font-display font-bold text-base">أفضل الطلاب</h2>
          {data.top_students.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">لا توجد بيانات بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.top_students.map((s, idx) => (
                <div key={s.id} className="py-3 flex items-center gap-3">
                  <span className="font-mono text-xs font-bold text-slate-400 w-5 tabular-nums">
                    #{idx + 1}
                  </span>
                  <Avatar src={s.avatar_url} name={s.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{s.full_name}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {s.attempts_count} محاولة
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {s.avg_percentage}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Submissions */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display font-bold text-base">أحدث المشاركات</h2>
        </div>

        {data.recent_attempts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">لا توجد مشاركات بعد.</div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-semibold">الطالب</th>
                    <th className="py-3 px-4 font-semibold">الامتحان</th>
                    <th className="py-3 px-4 font-semibold">الدرجة</th>
                    <th className="py-3 px-4 font-semibold">الوقت</th>
                    <th className="py-3 px-4 font-semibold">التاريخ</th>
                    <th className="py-3 px-4 font-semibold"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.recent_attempts.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-medium">{a.full_name}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{a.exam_title}</td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {a.earned_points}/{a.total_points} ({a.percentage}%)
                      </td>
                      <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-400">
                        {formatDurationArabic(a.duration_seconds)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                        {formatDateTime(a.submitted_at)}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onInspectAttempt(a.id)}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          مراجعة
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {data.recent_attempts.map((a) => (
                <div key={a.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{a.full_name}</div>
                    <div className="text-xs text-slate-500 truncate">{a.exam_title}</div>
                  </div>
                  <div className="text-left shrink-0">
                    <div className="font-mono text-sm font-bold tabular-nums">{a.percentage}%</div>
                    <button
                      type="button"
                      onClick={() => onInspectAttempt(a.id)}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
                    >
                      مراجعة
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
