import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { adminApi, setInMemoryAdminToken, type AdminStatusResponse } from './adminApi';
import { AdminDashboardView } from './AdminDashboardView';
import { AdminLoginView } from './AdminLoginView';

interface AdminPortalProps {
  pathname: string;
  onNavigatePath: (path: string, replace?: boolean) => void;
}

export function AdminPortal({ pathname, onNavigatePath }: AdminPortalProps) {
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const normalizedPath = pathname.replace(/\/+$/, '') || '/admin';
  const wantsDashboard = normalizedPath === '/admin/dashboard';

  const checkStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getStatus();
      setStatus(res);

      if (res.authenticated && normalizedPath !== '/admin/dashboard') {
        onNavigatePath('/admin/dashboard', true);
      } else if (!res.authenticated && wantsDashboard) {
        onNavigatePath('/admin', true);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to connect to admin service.'
      );
      if (wantsDashboard) {
        onNavigatePath('/admin', true);
      }
    } finally {
      setLoading(false);
    }
  }, [normalizedPath, onNavigatePath, wantsDashboard]);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  if (loading || !status) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#07070a] px-4 text-gray-300">
        {error ? (
          <div className="max-w-sm rounded-2xl border border-red-500/30 bg-[#101016] p-6 text-center">
            <p className="text-sm text-red-200">{error}</p>
            <button
              type="button"
              onClick={() => void checkStatus()}
              className="glass-red mt-4 cursor-pointer rounded-xl px-5 py-2 text-xs font-bold tracking-wider text-white uppercase"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-[#D81E2F]" />
            <span>Verifying admin session...</span>
          </div>
        )}
      </div>
    );
  }

  if (!status.authenticated || !status.userId) {
    return (
      <AdminLoginView
        configured={status.configured}
        onAuthenticated={(userId) => {
          setStatus({
            configured: true,
            configSource: status.configSource === 'none' ? 'db' : status.configSource,
            authenticated: true,
            userId,
          });
          onNavigatePath('/admin/dashboard', true);
        }}
        onBackToSite={() => onNavigatePath('/')}
      />
    );
  }

  return (
    <AdminDashboardView
      userId={status.userId}
      onLoggedOut={() => {
        setInMemoryAdminToken(null);
        setStatus((prev) =>
          prev
            ? { ...prev, authenticated: false, userId: null }
            : { configured: true, configSource: 'db', authenticated: false, userId: null }
        );
        onNavigatePath('/admin', true);
      }}
      onNavigatePublic={() => onNavigatePath('/')}
    />
  );
}
