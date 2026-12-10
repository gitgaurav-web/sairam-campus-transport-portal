import React from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AdminSidebar } from '../components/AdminSidebar';

export const AdminLayout: React.FC = () => {
  const { user, loading, isAdmin, isPrincipal } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] text-slate-500 text-sm">
        Verifying administrator credentials...
      </div>
    );
  }

  if (!user || (!isAdmin && !isPrincipal)) {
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

  return (
    <div className="max-w-[1440px] 2xl:max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col md:flex-row gap-6 items-start">
        <AdminSidebar />
        <main className="flex-1 w-full min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
