import { useCallback, useState } from 'react';
import { api, setAuthToken } from './lib/api.ts';
import type { AuthSession, DashboardPayload } from './types/domain.ts';
import { AuthView } from './components/AuthView.tsx';
import { TeacherWorkspace } from './components/TeacherWorkspace.tsx';
import { ParentWorkspace } from './components/ParentWorkspace.tsx';
import { StudentWorkspace } from './components/StudentWorkspace.tsx';

export default function App() {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const payload = await api.getDashboard();
      setDashboard(payload);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Məlumatlar yüklənə bilmədi.');
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleAuthenticated(_session: AuthSession) {
    await loadDashboard();
  }

  function handleLogout() {
    setAuthToken(null);
    setDashboard(null);
    setLoadError('');
  }

  if (!dashboard && !loading && !loadError) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  if (loading && !dashboard) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 w-full max-w-md space-y-4">
          <div className="h-5 w-40 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
          <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
          <p className="text-xs text-slate-500 pt-2">Panel məlumatları yüklənir...</p>
        </div>
      </div>
    );
  }

  if (loadError && !dashboard) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-rose-200 rounded-xl p-6 max-w-md w-full space-y-4">
          <h1 className="text-base font-bold text-slate-900">Məlumatlar yüklənmədi</h1>
          <p className="text-sm text-rose-700">{loadError}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={loadDashboard}
              className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              Yenidən cəhd et
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Giriş səhifəsinə qayıt
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!dashboard) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  if (dashboard.user.role === 'teacher') {
    return (
      <TeacherWorkspace data={dashboard} onRefresh={loadDashboard} onLogout={handleLogout} />
    );
  }

  if (dashboard.user.role === 'parent') {
    return (
      <ParentWorkspace data={dashboard} onRefresh={loadDashboard} onLogout={handleLogout} />
    );
  }

  return (
    <StudentWorkspace data={dashboard} onRefresh={loadDashboard} onLogout={handleLogout} />
  );
}
