import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Calendar,
  Car,
  Clock,
  Layers,
  Ban,
  Wrench,
  CalendarDays,
  Users,
  Building,
  BarChart3,
  ScrollText,
  Settings,
  ShieldCheck,
  Compass,
} from 'lucide-react';

import { useAuth } from '../contexts/AuthContext';

export const AdminSidebar: React.FC = () => {
  const { isPrincipal, isExecutive } = useAuth();

  const principalLinks: Array<{ label: string; path: string; icon: any; exact?: boolean }> = [
    { label: 'Principal Approval Queue', path: '/admin/pending', icon: Clock },
    { label: 'Data & PDF Oversight', path: '/track-status?tab=data', icon: BarChart3 },
    { label: 'All Trip Approvals Log', path: '/admin/bookings', icon: Layers },
  ];

  const executiveLinks: Array<{ label: string; path: string; icon: any; exact?: boolean }> = [
    { label: 'Executive Dashboard', path: '/admin', icon: LayoutDashboard, exact: true },
    { label: 'Data & PDF Oversight', path: '/track-status?tab=data', icon: BarChart3 },
    { label: 'Trip Ledger & PDF Passes', path: '/admin/bookings', icon: Layers },
    { label: 'Fleet Schedule Calendar', path: '/admin/calendar', icon: Calendar },
    { label: 'Campus Fleet (View Only)', path: '/admin/vehicles', icon: Car },
    { label: 'Driver Roster (View Only)', path: '/admin/drivers', icon: ShieldCheck },
    { label: 'Reports & CSV Exports', path: '/admin/reports', icon: BarChart3 },
    { label: 'Audit & Activity Logs', path: '/admin/logs', icon: ScrollText },
    { label: 'Users Directory (View Only)', path: '/admin/users', icon: Users },
    { label: 'Settings & Food Menu', path: '/admin/settings', icon: Settings },
  ];

  const managerGroups: Array<{ title: string; items: Array<{ label: string; path: string; icon: any; exact?: boolean }> }> = [
    {
      title: 'Operations & Approvals',
      items: [
        { label: 'Transport Dashboard', path: '/admin', icon: LayoutDashboard, exact: true },
        { label: 'Pending Requisitions', path: '/admin/pending', icon: Clock },
        { label: 'Trip Management', path: '/admin/bookings', icon: Layers },
        { label: 'Fleet Schedule Calendar', path: '/admin/calendar', icon: Calendar },
      ],
    },
    {
      title: 'Fleet & Campus Network',
      items: [
        { label: 'Vehicle Management', path: '/admin/vehicles', icon: Car },
        { label: 'Driver Master', path: '/admin/drivers', icon: ShieldCheck },
        { label: 'Bus Routes & Stops', path: '/admin/routes', icon: Compass },
        { label: 'Garage & RTO Maintenance', path: '/admin/maintenance', icon: Wrench },
      ],
    },
    {
      title: 'Governance & Control',
      items: [
        { label: 'Users & Faculty', path: '/admin/users', icon: Users },
        { label: 'Departments', path: '/admin/departments', icon: Building },
        { label: 'Academic Holidays', path: '/admin/holidays', icon: CalendarDays },
        { label: 'Campus Blocked Dates', path: '/admin/blocked-dates', icon: Ban },
        { label: 'Fleet Utilization Reports', path: '/admin/reports', icon: BarChart3 },
        { label: 'Security & Audit Logs', path: '/admin/logs', icon: ScrollText },
        { label: 'System Settings', path: '/admin/settings', icon: Settings },
      ],
    },
  ];

  const simpleGroups = isPrincipal
    ? [{ title: 'Principal Approval Desk', items: principalLinks }]
    : isExecutive
    ? [{ title: 'COO Executive Desk (Read-Only)', items: executiveLinks }]
    : managerGroups;

  return (
    <aside className="w-full md:w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shrink-0 p-4 space-y-5">
      <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
        <div className="w-8 h-8 rounded-full bg-white p-0.5 border border-slate-200 dark:border-slate-600 shadow-xs shrink-0 flex items-center justify-center overflow-hidden">
          <img
            src="/images/sairam-seal.png"
            alt="Sri Sairam College Seal"
            className="w-full h-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
            Sri Sairam College
          </p>
          <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 truncate uppercase tracking-wider">
            Fleet Control Desk
          </p>
        </div>
      </div>

      {simpleGroups.map((group) => (
        <div key={group.title} className="space-y-1">
          <div className="px-3 pb-1">
            <span className="text-[10px] font-extrabold text-slate-400 dark:text-slate-500 uppercase tracking-widest block">
              {group.title}
            </span>
          </div>

          <nav className="space-y-0.5">
            {group.items.map((link) => {
              const Icon = link.icon;
              return (
                <NavLink
                  key={link.path}
                  to={link.path}
                  end={link.exact}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                      isActive
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{link.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      ))}
    </aside>
  );
};
