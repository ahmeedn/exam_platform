import React, { useState } from 'react';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import type { AdminUser } from '../types';
import { apiRequest, setAdminToken } from '../lib/api';
import { ThemeToggle } from '../components/ui/ThemeToggle';

export function AdminLoginPage({
  needsSetup,
  onAuthenticated,
  navigate,
}: {
  needsSetup: boolean;
  onAuthenticated: (admin: AdminUser) => void;
  navigate: (path: string) => void;
}) {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [displayName, setDisplayName] = useState('مدير المنصة');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (needsSetup) {
        const res = await apiRequest<{ token: string; admin: AdminUser }>(
          '/api/admin/auth/bootstrap',
          {
            method: 'POST',
            body: { username, display_name: displayName, password },
          }
        );
        setAdminToken(res.token);
        onAuthenticated(res.admin);
      } else {
        const res = await apiRequest<{ token: string; admin: AdminUser }>(
          '/api/admin/auth/login',
          {
            method: 'POST',
            body: { username, password },
          }
        );
        setAdminToken(res.token);
        onAuthenticated(res.admin);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 safe-top">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          العودة للمنصة
        </button>
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5"
        >
          <div className="space-y-1.5 text-center">
            <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-3">
              {needsSetup ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <h1 className="font-display text-2xl font-bold">
              {needsSetup ? 'إعداد حساب الأدمن الأول' : 'دخول لوحة التحكم'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {needsSetup
                ? 'أنشئ بيانات الدخول الأولى لمسؤول المنصة. تُحفظ كلمة المرور بتشفير PBKDF2-SHA256 ويُقفل الإعداد تلقائيًا بعد الحفظ.'
                : 'أدخل اسم المستخدم وكلمة المرور للوصول إلى إدارة الامتحانات والنتائج.'}
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                اسم المستخدم (إنجليزي)
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>

            {needsSetup && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  الاسم الظاهر
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                كلمة المرور {needsSetup ? '(8 أحرف على الأقل)' : ''}
              </label>
              <input
                type="password"
                dir="ltr"
                required
                minLength={needsSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {loading
              ? 'جارٍ التحقق...'
              : needsSetup
                ? 'حفظ ودخول لوحة التحكم'
                : 'تسجيل الدخول'}
          </button>
        </form>
      </main>
    </div>
  );
}
