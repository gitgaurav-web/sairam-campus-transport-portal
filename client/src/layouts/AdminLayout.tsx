import React from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AdminSidebar } from '../components/AdminSidebar';

export const AdminLayout: React.FC = () => {
  const { user, loading, isAdmin, isPrincipal, isExecutive } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] text-slate-500 text-sm">
        Verifying administrator credentials...
      </div>
    );
  }

  if (!user || (!isAdmin && !isPrincipal && !isExecutive)) {
    return <Navigate to="/login?redirect=/admin" replace />;
  }

  // Principal can ONLY access Stage 2 approval queue & trip archive (never Fleet/Driver/Settings)
  if (isPrincipal) {
    const allowedPrincipalPaths = ['/admin/pending', '/admin/bookings'];
    const isAllowed = allowedPrincipalPaths.some((p) => location.pathname.startsWith(p));
    if (!isAllowed) {
      return <Navigate to="/admin/pending" replace />;
    }
  }

  // COO Executive (Read-Only) can ONLY access read-only views (never Pending action queue or mutation pages)
  if (isExecutive) {
    const allowedExecSubpaths = [
      '/admin/bookings',
      '/admin/calendar',
      '/admin/vehicles',
      '/admin/drivers',
      '/admin/reports',
      '/admin/logs',
      '/admin/users',
      '/admin/settings',
    ];
    const isExecAllowed =
      location.pathname === '/admin' ||
      location.pathname === '/admin/' ||
      allowedExecSubpaths.some((p) => location.pathname.startsWith(p));
    if (!isExecAllowed) {
      return <Navigate to="/admin" replace />;
    }
  }

  return (
    <div className="max-w-[1440px] 2xl:max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col md:flex-row gap-6 items-start">
        <AdminSidebar />
        <main className="flex-1 w-full min-w-0 space-y-4">
          {isExecutive && (
            <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-900 dark:text-indigo-200">
              <div className="flex items-center gap-2 font-semibold">
                <span>👁️</span>
                <span>
                  <strong>COO Executive View (Read-Only):</strong> You can inspect all fleet data, trip records, audit logs, and download Gate Pass PDFs / CSV reports. Editing &amp; approvals are locked.
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-200/70 dark:bg-indigo-900 text-[10px] font-bold uppercase tracking-wider">
                View &amp; Download Only
              </span>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
};
