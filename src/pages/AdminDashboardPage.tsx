import { useState } from 'react';
import {
  Bell,
  BookOpen,
  ClipboardCheck,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { AdminUser } from '../types';
import { apiRequest, setAdminToken } from '../lib/api';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { AdminOverviewTab } from '../components/admin/AdminOverviewTab';
import { AdminExamsTab } from '../components/admin/AdminExamsTab';
import { AdminQuestionsEditor } from '../components/admin/AdminQuestionsEditor';
import {
  AdminAttemptsTab,
  AdminStudentsTab,
} from '../components/admin/AdminStudentsAttemptsTabs';
import {
  AdminFeedbackTab,
  AdminFilesTab,
  AdminNotificationsTab,
  AdminSettingsTab,
} from '../components/admin/AdminExtraTabs';

type AdminTab =
  | 'overview'
  | 'exams'
  | 'students'
  | 'attempts'
  | 'leaderboards'
  | 'files'
  | 'notifications'
  | 'feedback'
  | 'settings';

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard },
  { id: 'exams', label: 'الامتحانات', icon: BookOpen },
  { id: 'students', label: 'الطلاب', icon: Users },
  { id: 'attempts', label: 'المحاولات والنتائج', icon: ClipboardCheck },
  { id: 'leaderboards', label: 'لوحات الشرف', icon: Trophy },
  { id: 'files', label: 'الملفات المرفوعة', icon: FolderOpen },
  { id: 'notifications', label: 'الإشعارات', icon: Bell },
  { id: 'feedback', label: 'التقييمات', icon: MessageSquare },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
];

export function AdminDashboardPage({
  admin,
  onLogout,
  navigate,
}: {
  admin: AdminUser;
  onLogout: () => void;
  navigate: (path: string) => void;
}) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingQuestions, setEditingQuestions] = useState<{
    examId: number;
    title: string;
  } | null>(null);
  const [inspectAttemptId, setInspectAttemptId] = useState<number | null>(null);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/admin/auth/logout', { method: 'POST', admin: true });
    } catch {
      // ignore
    }
    setAdminToken(null);
    onLogout();
  };

  const selectTab = (next: AdminTab) => {
    setTab(next);
    setEditingQuestions(null);
    setDrawerOpen(false);
  };

  const SidebarList = () => (
    <nav className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => selectTab(item.id)}
            className={`w-full min-h-[42px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
              active
                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Icon className="w-[18px] h-[18px] shrink-0" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-dvh flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sticky top-0 h-dvh">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="font-display font-extrabold text-base text-right px-3 py-2 mb-4 hover:text-blue-600 transition-colors cursor-pointer"
        >
          منصة الامتحانات الذكية
        </button>

        <div className="flex-1 overflow-y-auto">
          <SidebarList />
        </div>

        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="px-3 text-xs text-slate-500 truncate">{admin.display_name}</div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] px-3 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 safe-top">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="فتح القائمة"
              className="lg:hidden min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display font-bold text-base truncate">
              {NAV_ITEMS.find((i) => i.id === tab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              عرض المنصة
            </button>
            <ThemeToggle className="min-h-[38px] min-w-[38px]" />
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-20 lg:pb-10">
          {tab === 'overview' && (
            <AdminOverviewTab
              onInspectAttempt={(id) => {
                setInspectAttemptId(id);
                setTab('attempts');
              }}
            />
          )}

          {tab === 'exams' &&
            (editingQuestions ? (
              <AdminQuestionsEditor
                examId={editingQuestions.examId}
                examTitle={editingQuestions.title}
                onBack={() => setEditingQuestions(null)}
              />
            ) : (
              <AdminExamsTab
                onManageQuestions={(examId, title) => setEditingQuestions({ examId, title })}
              />
            ))}

          {tab === 'students' && <AdminStudentsTab />}

          {tab === 'attempts' && (
            <AdminAttemptsTab
              initialAttemptId={inspectAttemptId}
              onClearInitial={() => setInspectAttemptId(null)}
            />
          )}

          {tab === 'leaderboards' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
              <Trophy className="w-10 h-10 mx-auto text-amber-500" />
              <h2 className="font-display text-lg font-bold">لوحات الشرف المباشرة</h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                انتقل لعرض لوحة الشرف العامة بجميع أوضاع الترتيب والمنصة الثلاثية والبحث السريع.
              </p>
              <button
                type="button"
                onClick={() => navigate('/leaderboard')}
                className="min-h-[44px] px-6 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
              >
                فتح لوحة الشرف
              </button>
            </div>
          )}

          {tab === 'files' && <AdminFilesTab />}
          {tab === 'notifications' && <AdminNotificationsTab />}
          {tab === 'feedback' && <AdminFeedbackTab />}
          {tab === 'settings' && <AdminSettingsTab />}
        </main>
      </div>

      {/* Mobile Navigation Drawer */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] h-full bg-white dark:bg-slate-900 p-4 flex flex-col border-l border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display font-bold text-base">لوحة التحكم</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarList />
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-4 min-h-[42px] px-3 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              تسجيل الخروج
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
