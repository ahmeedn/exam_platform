import { useCallback, useEffect, useState } from 'react';
import type { AdminUser } from './types';
import { apiRequest } from './lib/api';
import { ToastProvider } from './components/ui/ToastProvider';
import { HomePage } from './pages/HomePage';
import { ExamStartPage } from './pages/ExamStartPage';
import { ExamRunnerPage } from './pages/ExamRunnerPage';
import { ExamResultPage } from './pages/ExamResultPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';

function parseHashRoute(): string {
  if (typeof window === 'undefined') return '/';
  const raw = window.location.hash.replace(/^#/, '');
  return raw.startsWith('/') ? raw : '/';
}

function AdminGate({ navigate }: { navigate: (path: string) => void }) {
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [admin, setAdmin] = useState<AdminUser | null>(null);

  useEffect(() => {
    apiRequest<{
      needs_setup: boolean;
      authenticated: boolean;
      admin: AdminUser | null;
    }>('/api/admin/auth/status', { admin: true })
      .then((res) => {
        setNeedsSetup(res.needs_setup);
        setAdmin(res.authenticated ? res.admin : null);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm">
        جارٍ التحقق من الجلسة...
      </div>
    );
  }

  if (!admin) {
    return (
      <AdminLoginPage
        needsSetup={needsSetup}
        onAuthenticated={(u) => setAdmin(u)}
        navigate={navigate}
      />
    );
  }

  return (
    <AdminDashboardPage
      admin={admin}
      onLogout={() => {
        setAdmin(null);
        setNeedsSetup(false);
      }}
      navigate={navigate}
    />
  );
}

function RouterView() {
  const [route, setRoute] = useState<string>(() => parseHashRoute());

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((path: string) => {
    const clean = path.startsWith('/') ? path : `/${path}`;
    window.location.hash = `#${clean}`;
    setRoute(clean);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Route matching
  const runMatch = route.match(/^\/exam\/([^/]+)\/run\/(\d+)$/);
  if (runMatch) {
    return (
      <ExamRunnerPage
        slug={decodeURIComponent(runMatch[1])}
        attemptId={Number(runMatch[2])}
        navigate={navigate}
      />
    );
  }

  const resultMatch = route.match(/^\/exam\/([^/]+)\/result\/(\d+)$/);
  if (resultMatch) {
    return (
      <ExamResultPage
        slug={decodeURIComponent(resultMatch[1])}
        attemptId={Number(resultMatch[2])}
        navigate={navigate}
      />
    );
  }

  const examMatch = route.match(/^\/exam\/([^/]+)$/);
  if (examMatch) {
    return <ExamStartPage slug={decodeURIComponent(examMatch[1])} navigate={navigate} />;
  }

  const lbSlugMatch = route.match(/^\/leaderboard\/([^/]+)$/);
  if (lbSlugMatch) {
    return <LeaderboardPage slug={decodeURIComponent(lbSlugMatch[1])} navigate={navigate} />;
  }

  if (route === '/leaderboard') {
    return <LeaderboardPage navigate={navigate} />;
  }

  if (route.startsWith('/admin')) {
    return <AdminGate navigate={navigate} />;
  }

  return <HomePage navigate={navigate} />;
}

export default function App() {
  return (
    <ToastProvider>
      <RouterView />
    </ToastProvider>
  );
}
