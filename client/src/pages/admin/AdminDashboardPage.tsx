import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, downloadCsvFile } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  Building2,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Ban,
  XCircle,
  TrendingUp,
  Plus,
  ArrowRight,
  Layers,
  Car,
  Bus,
  Server,
  Mail,
  FileSpreadsheet,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

export const AdminDashboardPage: React.FC = () => {
  const { isAdmin, isExecutive, user } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSummary();
  }, []);

  const loadSummary = async () => {
    try {
      setLoading(true);
      const [res, healthRes] = await Promise.all([
        apiRequest('/reports/summary'),
        apiRequest('/reports/system-health').catch(() => null),
      ]);
      setData(res);
      setHealth(healthRes);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleTestSmtpEmail = async () => {
    try {
      setTestingEmail(true);
      setTestEmailResult(null);
      const res = await apiRequest<{ message?: string }>('/settings/test-email', {
        method: 'POST',
        body: JSON.stringify({ to: user?.email }),
      });
      setTestEmailResult(res.message || 'SMTP test completed.');
    } catch (err: any) {
      setTestEmailResult(err.message || 'SMTP test failed.');
    } finally {
      setTestingEmail(false);
    }
  };

  if (loading || !data) {
    return <div className="p-12 text-center text-slate-500 text-sm">Loading admin dashboard...</div>;
  }

  const { metrics, hallUsage, deptUsage, statusDistribution } = data;

  const statCards = [
    { label: 'Campus Fleet Vehicles', value: metrics.totalVehicles || metrics.totalHalls, icon: Bus, color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-950/60' },
    { label: 'Available Today', value: metrics.availableToday, icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-950/60' },
    { label: 'Booked Today', value: metrics.bookedToday, icon: Calendar, color: 'text-rose-600', bg: 'bg-rose-50 dark:bg-rose-950/60' },
    { label: 'Stage 1 Pending', value: metrics.pendingBookings, icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-950/60', highlight: metrics.pendingBookings > 0 },
    { label: 'Awaiting Principal', value: metrics.pendingPrincipalBookings || 0, icon: Clock, color: 'text-indigo-600', bg: 'bg-indigo-50 dark:bg-indigo-950/60', highlight: (metrics.pendingPrincipalBookings || 0) > 0 },
    { label: 'Upcoming Bookings', value: metrics.upcomingBookings, icon: TrendingUp, color: 'text-sky-600', bg: 'bg-sky-50 dark:bg-sky-950/60' },
    { label: 'Blocked Periods', value: metrics.blockedDatesCount, icon: Ban, color: 'text-slate-600', bg: 'bg-slate-100 dark:bg-slate-800' },
    { label: 'Cancelled Bookings', value: metrics.cancelledBookings, icon: XCircle, color: 'text-red-500', bg: 'bg-red-50 dark:bg-red-950/60' },
  ];

  const PIE_COLORS = ['#10B981', '#F59E0B', '#6366F1', '#EF4444', '#64748B'];

  return (
    <div className="space-y-8">
      {/* Top Banner & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            Admin Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live fleet availability, pending approvals, and email health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <Link
                to="/admin/pending"
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs shadow-xs transition flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Pending ({metrics.pendingBookings})</span>
              </Link>
              <Link
                to="/book"
                className="px-3.5 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Book Vehicle</span>
              </Link>
              <Link
                to="/admin/blocked-dates"
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs shadow-xs transition flex items-center gap-1.5"
              >
                <Ban className="w-3.5 h-3.5 text-rose-500" />
                <span>Block Date</span>
              </Link>
            </>
          )}
          <button
            type="button"
            onClick={() => downloadCsvFile('/reports/export-csv', 'sairam_trips_register.csv').catch((e) => toast.error(e.message))}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Trips CSV</span>
          </button>
          <button
            type="button"
            onClick={() => downloadCsvFile('/reports/export-logs-csv', 'sairam_audit_logs.csv').catch((e) => toast.error(e.message))}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
            <span>Audit CSV</span>
          </button>
        </div>
      </div>

      {/* System Handover Health & Live Email Diagnostics */}
      {health && (
        <div className="p-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Server className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  System Health &amp; Email Dispatch Status {isExecutive ? '(COO Read-Only)' : '(College Handover Monitor)'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  DB: <strong className="text-emerald-600">{health.dbProvider || 'Connected'}</strong> ({health.counts?.usersCount || 0} Users, {health.counts?.bookingsCount || 0} Trips, {health.counts?.driversCount || 0} Drivers) • Email Engine:{' '}
                  <strong className={health.anyConfigured || health.smtpConfigured ? 'text-emerald-600' : 'text-amber-600'}>
                    {health.brevoConfigured
                      ? `Brevo HTTPS Active (${health.smtpUser || 'Free 300/day'})`
                      : health.smtpConfigured
                      ? `Gmail SMTP (${health.smtpUser})`
                      : 'Simulation Mode'}
                  </strong>{' '}
                  • 24h/12h SLA Alerts: <strong>{health.slaRemindersEnabled ? 'Active' : 'Paused'}</strong>
                </p>
              </div>
            </div>

            {isAdmin && (
              <button
                type="button"
                onClick={handleTestSmtpEmail}
                disabled={testingEmail}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition cursor-pointer shrink-0"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{testingEmail ? 'Sending Test...' : 'Send Test Email'}</span>
              </button>
            )}
          </div>

          {testEmailResult && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 font-medium">
              {testEmailResult}
            </div>
          )}
        </div>
      )}

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {statCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <div
              key={idx}
              className={`p-5 rounded-2xl border transition-all ${
                card.highlight
                  ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {card.label}
                </span>
                <div className={`p-2 rounded-xl ${card.bg} ${card.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-black text-slate-900 dark:text-white mt-3">
                {card.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Hall Usage Comparison */}
        <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Fleet Vehicle Utilization (Total Confirmed Requisitions)
            </h3>
            <span className="text-xs text-slate-400">Lifetime</span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hallUsage}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="name" fontSize={11} stroke="#94a3b8" />
                <YAxis fontSize={11} stroke="#94a3b8" allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1e293b',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    color: '#fff',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="bookingsCount" name="Approved Bookings" fill="#3B82F6" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Booking Status Distribution */}
        <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Booking Status Distribution
            </h3>
            <span className="text-xs text-slate-400">All Time</span>
          </div>

          <div className="h-64 w-full flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusDistribution}
                  dataKey="count"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  innerRadius={45}
                  paddingAngle={4}
                >
                  {statusDistribution.map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1e293b',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    color: '#fff',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 text-xs">
            {statusDistribution.map((item: any, idx: number) => (
              <div key={item.name} className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                />
                <span className="text-slate-600 dark:text-slate-400">
                  {item.name}: <strong className="text-slate-900 dark:text-white">{item.count}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
