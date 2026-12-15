import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Car,
  User,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Bell,
  Shield,
  Layers,
  Lock,
  Calendar,
  Fuel,
  Compass,
  Home,
  FileText,
  Bus,
  CheckCircle2,
  KeyRound,
  Mail,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useSettings } from '../contexts/SettingsContext';
import { apiRequest } from '../services/api';
import { NotificationItem } from '../types';
import { validatePortalEmail } from '../utils/emailValidation';

export const Navbar: React.FC = () => {
  const { user, logout, updateSessionUser, isAdmin, isPrincipal, isExecutive } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const getUserInitials = (fullName?: string) => {
    if (!fullName) return 'U';
    const cleaned = fullName
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b(dr|prof|mr|mrs|ms)\.?\b/gi, ' ')
      .trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
    }
    if (parts.length === 1) {
      return parts[0].charAt(0).toUpperCase();
    }
    return fullName.trim().charAt(0).toUpperCase() || 'U';
  };

  // Account Security Modal (Change Password without OTP + Change Email with 6-Digit OTP)
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [securityTab, setSecurityTab] = useState<'PASSWORD' | 'EMAIL'>('PASSWORD');
  const [curPassword, setCurPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailOtpStep, setEmailOtpStep] = useState<'REQUEST' | 'VERIFY'>('REQUEST');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [secBusy, setSecBusy] = useState(false);
  const [secMsg, setSecMsg] = useState<string | null>(null);
  const [secErr, setSecErr] = useState<string | null>(null);

  const openSecurityModal = (tab: 'PASSWORD' | 'EMAIL' = 'PASSWORD') => {
    setSecurityTab(tab);
    setCurPassword('');
    setNextPassword('');
    setConfirmPassword('');
    setNewEmailInput('');
    setEmailOtpStep('REQUEST');
    setEmailOtpCode('');
    setSecMsg(null);
    setSecErr(null);
    setSecurityModalOpen(true);
  };

  const handleSelfPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecErr(null);
    setSecMsg(null);
    if (nextPassword !== confirmPassword) {
      setSecErr('New password and Confirm password do not match.');
      return;
    }
    try {
      setSecBusy(true);
      const res = await apiRequest<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPassword, newPassword: nextPassword }),
      });
      setSecMsg(res.message);
      setCurPassword('');
      setNextPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setSecErr(err.message || 'Failed to update password.');
    } finally {
      setSecBusy(false);
    }
  };

  const requestChangeEmailOtp = async () => {
    setSecErr(null);
    setSecMsg(null);
    try {
      setSecBusy(true);
      const res = await apiRequest<{ message: string; simulatedOtpPreview?: string }>('/auth/change-email/send-otp', {
        method: 'POST',
        body: JSON.stringify({ newEmail: newEmailInput.trim().toLowerCase(), currentPassword: curPassword }),
      });
      setSecMsg(
        res.simulatedOtpPreview
          ? `${res.message} (Dev OTP Preview: ${res.simulatedOtpPreview})`
          : res.message
      );
      setEmailOtpStep('VERIFY');
    } catch (err: any) {
      setSecErr(err.message || 'Could not send email verification OTP.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleSendChangeEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestChangeEmailOtp();
  };

  const handleVerifyChangeEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecErr(null);
    setSecMsg(null);
    try {
      setSecBusy(true);
      const res = await apiRequest<{ message: string; token: string; user: any }>('/auth/change-email/verify', {
        method: 'POST',
        body: JSON.stringify({ newEmail: newEmailInput.trim().toLowerCase(), otp: emailOtpCode.trim() }),
      });
      updateSessionUser(res.token, res.user);
      setSecMsg(res.message);
      setEmailOtpStep('REQUEST');
      setCurPassword('');
      setEmailOtpCode('');
    } catch (err: any) {
      setSecErr(err.message || 'OTP verification failed.');
    } finally {
      setSecBusy(false);
    }
  };

  const notificationRef = useRef<HTMLDivElement>(null);
  const mobileNotificationRef = useRef<HTMLButtonElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    loadNotifications();
    const intervalId = window.setInterval(() => {
      loadNotifications();
    }, 30000);
    const handleFocus = () => {
      loadNotifications();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [user]);

  // Close notifications & profile menu on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        notificationRef.current &&
        !notificationRef.current.contains(target) &&
        (!mobileNotificationRef.current || !mobileNotificationRef.current.contains(target))
      ) {
        setNotificationsOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
        setProfileMenuOpen(false);
        setSecurityModalOpen(false);
      }
    };

    if (notificationsOpen || profileMenuOpen || securityModalOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notificationsOpen, profileMenuOpen, securityModalOpen]);

  // Close menus on route change
  useEffect(() => {
    setNotificationsOpen(false);
    setProfileMenuOpen(false);
    setMobileMenuOpen(false);
    setSecurityModalOpen(false);
  }, [location.pathname]);

  const loadNotifications = async () => {
    try {
      const data = await apiRequest<NotificationItem[]>('/notifications');
      setNotifications(data);
      setUnreadCount(data.filter((n) => !n.isRead).length);
    } catch {
      // Ignored
    }
  };

  const markSingleRead = async (id: string) => {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // Ignored
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Ignored
    }
  };

  const handleNotificationClick = (n: NotificationItem) => {
    markSingleRead(n.id);
    setNotificationsOpen(false);

    const match = n.message.match(/(?:REQ|BUS|CAR|VAN|AMB|HB)-[A-Z0-9]+(?:-[A-Z0-9]+)*/i);
    const bookingId = match ? match[0] : '';
    const text = (n.title + ' ' + n.message).toLowerCase();

    if (text.includes('booking') || text.includes('requisition') || text.includes('trip') || bookingId) {
      if (isPrincipal) {
        navigate('/admin/pending');
      } else if (isExecutive) {
        navigate(bookingId ? `/admin/bookings?search=${encodeURIComponent(bookingId)}` : '/admin/bookings');
      } else if (isAdmin) {
        if (
          text.includes('new request') ||
          text.includes('new booking request') ||
          text.includes('awaiting approval') ||
          text.includes('pending')
        ) {
          navigate('/admin/pending');
        } else {
          navigate(bookingId ? `/admin/bookings?search=${encodeURIComponent(bookingId)}` : '/admin/bookings');
        }
      } else {
        navigate(bookingId ? `/track-status?booking=${encodeURIComponent(bookingId)}` : '/user/bookings');
      }
      return;
    }

    if (text.includes('maintenance') || text.includes('service')) {
      navigate(isAdmin ? '/admin/maintenance' : '/user/bookings');
      return;
    }

    if (text.includes('holiday') || text.includes('blocked')) {
      navigate(isAdmin ? '/admin/blocked-dates' : '/user/bookings');
      return;
    }

    if (isAdmin) {
      navigate('/admin/bookings');
    } else {
      navigate('/user/bookings');
    }
  };

  const navLinks = [
    { label: 'Home', path: '/', icon: Home },
    { label: 'Bus Routes', path: '/routes', icon: Compass },
    { label: 'Track Status', path: '/track-status', icon: CheckCircle2 },
    ...(isAdmin || isExecutive
      ? [
          { label: 'Fleet', path: '/vehicles', icon: Bus },
          { label: 'Schedule', path: '/calendar', icon: Calendar },
        ]
      : []),
    { label: 'Guidelines', path: '/how-it-works', icon: FileText },
  ];

  const isActive = (path: string) => {
    if (path === '/' && location.pathname !== '/') return false;
    return location.pathname.startsWith(path);
  };

  return (
    <>
    <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 shadow-xs">
      {/* Top Academic Banner */}
      <div className="border-b border-blue-950/40 bg-gradient-to-r from-blue-950 via-slate-900 to-blue-950 text-white">
        <div className="mx-auto flex h-8 max-w-7xl items-center justify-between px-4 text-[10px] font-semibold tracking-wider sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <img src="/images/sairam-seal.png" alt="Sairam Seal" className="h-4 w-4 rounded-full bg-white object-contain p-[0.5px] shadow-xs" />
            <span className="uppercase tracking-[.18em] text-amber-300/90 font-medium">
              {settings.institutionName || 'Sri Sairam College of Engineering, Bengaluru'}
            </span>
            {settings.accreditationText && (
              <>
                <span className="hidden md:inline text-slate-400">|</span>
                <span className="hidden md:inline text-slate-300 font-normal">
                  {settings.accreditationText}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-4 text-slate-300">
            <span className="hidden sm:inline">Central Transport Logistics Desk</span>
            <span className="text-amber-400/90 font-bold">
              {settings.academicSession || 'Academic Session 2026-27'}
            </span>
          </div>
        </div>
      </div>

      <div className="w-full max-w-7xl mx-auto px-3 sm:px-4 lg:px-6">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Logo with Authentic Sairam Branding */}
          <Link to={user ? '/' : '/login'} className="flex items-center gap-2.5 group shrink-0">
            <div className="flex items-center">
              <img
                src="/images/sairam-logo-light.png"
                alt="Sri Sairam College of Engineering"
                className="block dark:hidden h-9 sm:h-10 lg:h-11 w-auto object-contain transition-transform duration-200 group-hover:scale-[1.02]"
              />
              <img
                src="/images/sairam-logo-dark.png"
                alt="Sri Sairam College of Engineering"
                className="hidden dark:block h-9 sm:h-10 lg:h-11 w-auto object-contain transition-transform duration-200 group-hover:scale-[1.02]"
              />
            </div>
            <div className="hidden 2xl:flex flex-col justify-center border-l border-slate-200/80 dark:border-slate-800 pl-2.5">
              <div className="flex items-center gap-1">
                <span className="font-crest text-xs font-bold tracking-tight text-slate-900 dark:text-white uppercase leading-none">
                  Transport Portal
                </span>
              </div>
              <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5">
                Central Fleet Desk
              </span>
            </div>
          </Link>

          {/* Desktop Navigation - Only visible when logged in */}
          {user && (
            <nav className="hidden lg:flex items-center gap-0.5 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 shrink-0">
              {navLinks.map((link) => {
                const Icon = link.icon;
                const active = isActive(link.path);
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all select-none ${
                      active
                        ? 'bg-blue-900 text-white dark:bg-amber-400 dark:text-slate-950 font-bold shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-blue-950 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-amber-300 dark:text-slate-950' : 'text-slate-400'}`} />
                    <span>{link.label}</span>
                  </Link>
                );
              })}
            </nav>
          )}

          {/* Right Action Icons & Auth */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            {/* Dark / Light Toggle */}
            <button
              onClick={toggleTheme}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <>
                {/* Notification Bell */}
                <div className="relative" ref={notificationRef}>
                  <button
                    onClick={() => setNotificationsOpen(!notificationsOpen)}
                    className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 relative transition-colors"
                    title="Notifications"
                    aria-label="Notifications"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
                    )}
                  </button>

                  {/* Dropdown */}
                  {notificationsOpen && (
                    <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl z-50 overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                          Notifications ({unreadCount} new)
                        </span>
                        {unreadCount > 0 && (
                          <button
                            onClick={markAllRead}
                            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Mark all as read
                          </button>
                        )}
                      </div>

                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {notifications.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-400">
                            No notifications yet.
                          </div>
                        ) : (
                          notifications.map((n) => (
                            <button
                              key={n.id}
                              onClick={() => handleNotificationClick(n)}
                              className={`w-full text-left p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition ${
                                !n.isRead ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                  {n.title}
                                </span>
                                <span className="text-[10px] text-slate-400 whitespace-nowrap">
                                  {new Date(n.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                                {n.message}
                              </p>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* My Trips */}
                <Link
                  to="/user/bookings"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition whitespace-nowrap shrink-0"
                >
                  My Trips
                </Link>

                {/* Admin Portal Button */}
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-900 bg-blue-50 hover:bg-blue-100 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700 border border-blue-200 dark:border-slate-700 transition shadow-2xs whitespace-nowrap shrink-0"
                  >
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    <span>Admin Desk</span>
                  </Link>
                )}

                {/* COO Read-Only Executive Portal Button */}
                {isExecutive && (
                  <Link
                    to="/admin"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-900 bg-blue-50 hover:bg-blue-100 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700 border border-blue-200 dark:border-slate-700 transition shadow-2xs whitespace-nowrap shrink-0"
                  >
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    <span>COO View</span>
                  </Link>
                )}

                {/* Principal Stage 2 Queue Button */}
                {isPrincipal && (
                  <Link
                    to="/admin/pending"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-900 bg-blue-50 hover:bg-blue-100 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700 border border-blue-200 dark:border-slate-700 transition shadow-2xs whitespace-nowrap shrink-0"
                  >
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    <span>Approvals</span>
                  </Link>
                )}

                {/* Book Vehicle CTA */}
                <Link
                  to="/book"
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 shadow-sm transition active:scale-95 whitespace-nowrap shrink-0"
                >
                  + Book Vehicle
                </Link>

                {/* Compact 1-2 Initials Avatar & Dropdown Menu */}
                <div className="relative pl-1.5 border-l border-slate-200 dark:border-slate-800 shrink-0" ref={profileMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationsOpen(false);
                      setProfileMenuOpen((prev) => !prev);
                    }}
                    title={`${user.name} (${user.role === 'SUPER_ADMIN' ? 'ADMIN' : user.role})`}
                    aria-label="Open account menu"
                    className={`w-9 h-9 rounded-full bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-extrabold flex items-center justify-center shadow-sm transition cursor-pointer select-none ${
                      profileMenuOpen ? 'ring-2 ring-blue-500 dark:ring-amber-400 ring-offset-2 ring-offset-white dark:ring-offset-slate-900' : ''
                    }`}
                  >
                    {getUserInitials(user.name)}
                  </button>

                  {profileMenuOpen && (
                    <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl z-50 overflow-hidden">
                      <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3 bg-slate-50/70 dark:bg-slate-800/40">
                        <div className="w-10 h-10 rounded-full bg-blue-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-extrabold flex items-center justify-center shrink-0 shadow-xs">
                          {getUserInitials(user.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{user.name}</p>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate font-mono">{user.email}</p>
                          <span className="inline-block mt-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 uppercase">
                            {user.role === 'SUPER_ADMIN' ? 'ADMIN' : user.role === 'EXECUTIVE' ? 'COO' : user.role}
                          </span>
                        </div>
                      </div>

                      <div className="p-1.5 space-y-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            openSecurityModal('PASSWORD');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl flex items-center gap-2.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Change Password</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            openSecurityModal('EMAIL');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl flex items-center gap-2.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span>Change Email (OTP)</span>
                        </button>

                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            logout();
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl flex items-center gap-2.5 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5 shrink-0" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <Link
                to="/login"
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-sm transition"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Portal Login</span>
              </Link>
            )}
          </div>

          {/* Mobile Menu Button */}
          <div className="flex lg:hidden items-center gap-2">
            <button
              onClick={toggleTheme}
              className="p-2 text-slate-500 dark:text-slate-400"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user && (
              <button
                ref={mobileNotificationRef}
                onClick={() => setNotificationsOpen(!notificationsOpen)}
                className="p-2 text-slate-500 dark:text-slate-400 relative"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full" />
                )}
              </button>
            )}

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 text-slate-600 dark:text-slate-300"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 pt-3 pb-6 space-y-3">
          {user ? (
            <>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{user.name}</p>
                  <p className="text-xs text-slate-500">{user.email}</p>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                  {user.role}
                </span>
              </div>

              <div className="space-y-1">
                {navLinks.map((link) => {
                  const Icon = link.icon;
                  const active = isActive(link.path);
                  return (
                    <Link
                      key={link.path}
                      to={link.path}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                        active
                          ? 'bg-blue-900 text-white dark:bg-amber-400 dark:text-slate-950 font-bold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-300 dark:text-slate-950' : 'text-slate-400'}`} />
                      <span>{link.label}</span>
                    </Link>
                  );
                })}
                <Link
                  to="/user/bookings"
                  className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <Car className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>My Vehicle Requisitions</span>
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="block px-3 py-2 rounded-lg text-sm font-bold text-blue-900 dark:text-amber-300 bg-blue-50 dark:bg-slate-800"
                  >
                    Admin Control Desk
                  </Link>
                )}
                {isExecutive && (
                  <Link
                    to="/admin"
                    className="block px-3 py-2 rounded-lg text-sm font-bold text-blue-900 dark:text-amber-300 bg-blue-50 dark:bg-slate-800"
                  >
                    COO Executive View
                  </Link>
                )}
                {isPrincipal && (
                  <Link
                    to="/admin/pending"
                    className="block px-3 py-2 rounded-lg text-sm font-bold text-blue-900 dark:text-amber-300 bg-blue-50 dark:bg-slate-800"
                  >
                    Principal Approvals
                  </Link>
                )}
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openSecurityModal('PASSWORD');
                  }}
                  className="w-full py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5 text-blue-900 dark:text-amber-400" />
                  <span>Change Password / Email</span>
                </button>
                <Link
                  to="/book"
                  className="w-full text-center py-2.5 rounded-xl text-xs font-bold text-white bg-blue-900 dark:bg-amber-500 dark:text-slate-950 shadow-sm"
                >
                  + Book Vehicle
                </Link>
                <button
                  onClick={logout}
                  className="w-full py-2 text-center text-xs font-semibold text-rose-600 dark:text-rose-400"
                >
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <Link
                to="/login"
                className="w-full block text-center py-3 rounded-xl text-xs font-bold text-white bg-blue-900 dark:bg-amber-500 dark:text-slate-950"
              >
                Portal Login
              </Link>
            </div>
          )}
        </div>
      )}

      </header>

      {/* Account Security Modal rendered via Portal outside sticky/blur header so it always centers properly */}
      {securityModalOpen && user && typeof document !== 'undefined' && createPortal(
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSecurityModalOpen(false);
          }}
          className="fixed inset-0 z-[200] flex items-start sm:items-center justify-center p-4 sm:p-6 overflow-y-auto bg-slate-950/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-md my-auto max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Account Security Settings
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setSecurityModalOpen(false)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">
              <button
                type="button"
                onClick={() => { setSecurityTab('PASSWORD'); setSecErr(null); setSecMsg(null); }}
                className={`py-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  securityTab === 'PASSWORD'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Password (Instant)</span>
              </button>
              <button
                type="button"
                onClick={() => { setSecurityTab('EMAIL'); setSecErr(null); setSecMsg(null); }}
                className={`py-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  securityTab === 'EMAIL'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email (OTP)</span>
              </button>
            </div>

            {secErr && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {secErr}
              </div>
            )}
            {secMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
                {secMsg}
              </div>
            )}

            {securityTab === 'PASSWORD' ? (
              <form onSubmit={handleSelfPasswordChange} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Current Password</label>
                  <input
                    type="password"
                    required
                    value={curPassword}
                    onChange={(e) => setCurPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">New Password (Min 8 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={nextPassword}
                    onChange={(e) => setNextPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSecurityModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    disabled={secBusy}
                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    {secBusy ? 'Updating...' : 'Update Password Now'}
                  </button>
                </div>
              </form>
            ) : emailOtpStep === 'REQUEST' ? (
              <form onSubmit={handleSendChangeEmailOtp} className="space-y-3 text-xs">
                {(() => {
                  const v = newEmailInput.trim() ? validatePortalEmail(newEmailInput, true) : null;
                  return (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        New Email (@sairamce.edu.in or @gmail.com)
                      </label>
                      <input
                        type="email"
                        required
                        value={newEmailInput}
                        onChange={(e) => setNewEmailInput(e.target.value)}
                        placeholder="new.email@sairamce.edu.in"
                        className={`w-full px-3 py-2 rounded-xl border bg-white dark:bg-slate-800 ${
                          v?.state === 'valid'
                            ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                            : v?.state === 'invalid'
                            ? 'border-rose-500 ring-2 ring-rose-500/20'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      />
                      {v && (
                        <p className={`text-[10.5px] font-semibold mt-1 ${v.state === 'valid' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {v.state === 'valid' ? '✓' : '✕'} {v.hint}
                        </p>
                      )}
                    </div>
                  );
                })()}
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Confirm Current Password</label>
                  <input
                    type="password"
                    required
                    value={curPassword}
                    onChange={(e) => setCurPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSecurityModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    disabled={secBusy}
                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    {secBusy ? 'Sending OTP...' : 'Send Verification OTP'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyChangeEmailOtp} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Enter 6-Digit OTP sent to {newEmailInput}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={emailOtpCode}
                    onChange={(e) => setEmailOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tracking-widest"
                  />
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px] text-slate-500">Didn&apos;t receive code?</span>
                  <button
                    type="button"
                    disabled={secBusy}
                    onClick={requestChangeEmailOtp}
                    className="text-[11px] font-bold text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {secBusy ? 'Sending...' : 'Resend OTP'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEmailOtpStep('REQUEST')}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={secBusy}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    {secBusy ? 'Verifying...' : 'Verify OTP & Update Email'}
                  </button>
                </div>
              </form>
            )}
          </div>
      </div>,
      document.body
      )}
    </>
  );
};
