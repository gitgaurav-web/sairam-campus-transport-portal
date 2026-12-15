import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import { Booking } from '../types';
import {
  BellRing,
  Bus,
  Calendar,
  MapPin,
  Users,
  Utensils,
  X,
  ArrowRight,
  Clock,
} from 'lucide-react';

const DISMISSED_STORAGE_KEY = 'ssce_dismissed_pending_alert_ids';

function getDismissedIds(): string[] {
  try {
    const raw = sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDismissedIds(ids: string[]) {
  try {
    sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota issues
  }
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export const TransportManagerAlertModal: React.FC = () => {
  const { user, isAdmin, isPrincipal } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [pendingAlerts, setPendingAlerts] = useState<Booking[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const seenInSessionRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user || (!isAdmin && !isPrincipal)) {
      setIsOpen(false);
      setPendingAlerts([]);
      return;
    }

    let cancelled = false;

    const checkPendingRequests = async () => {
      try {
        const todayIso = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());

        const statusFilter = user?.role === 'PRINCIPAL' ? 'PENDING_PRINCIPAL' : 'PENDING';
        const data = await apiRequest<Booking[]>(`/bookings?status=${statusFilter}`);
        if (cancelled || !Array.isArray(data)) return;

        // Only alert for active/upcoming pending requests (not expired past dates)
        const upcomingPending = data.filter((b) => {
          const effectiveEnd = b.endDate && b.endDate >= b.bookingDate ? b.endDate : b.bookingDate;
          return effectiveEnd >= todayIso;
        });

        setPendingAlerts(upcomingPending);

        if (upcomingPending.length === 0) {
          setIsOpen(false);
          return;
        }

        const dismissed = new Set(getDismissedIds());
        const newUnseen = upcomingPending.filter((b) => !dismissed.has(b.id));

        if (newUnseen.length > 0 && !location.pathname.startsWith('/admin/pending')) {
          const hasBrandNew = newUnseen.some((b) => !seenInSessionRef.current.has(b.id));
          newUnseen.forEach((b) => seenInSessionRef.current.add(b.id));
          setIsOpen(true);
          if (hasBrandNew) {
            playNotificationChime();
          }
        }
      } catch {
        // Ignore transient polling failures
      }
    };

    checkPendingRequests();
    const interval = setInterval(checkPendingRequests, 15000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user, isAdmin, isPrincipal, location.pathname]);

  if (!user || (!isAdmin && !isPrincipal) || !isOpen || pendingAlerts.length === 0) {
    return null;
  }

  const isPrincipalUser = user.role === 'PRINCIPAL';
  const latest = pendingAlerts[0];

  const handleDismiss = () => {
    const existing = new Set(getDismissedIds());
    pendingAlerts.forEach((b) => existing.add(b.id));
    saveDismissedIds(Array.from(existing));
    setIsOpen(false);
  };

  const handleReviewNow = () => {
    const existing = new Set(getDismissedIds());
    pendingAlerts.forEach((b) => existing.add(b.id));
    saveDismissedIds(Array.from(existing));
    setIsOpen(false);
    navigate('/admin/pending');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-amber-400 dark:border-amber-500/80 shadow-2xl max-w-lg w-full overflow-hidden">
        {/* Alert Header */}
        <div className="bg-gradient-to-r from-amber-500 to-orange-600 px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white p-0.5 shadow-sm shrink-0 flex items-center justify-center overflow-hidden">
              <img
                src="/images/sairam-seal.png"
                alt="Sri Sairam College Seal"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center animate-pulse">
              <BellRing className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-100 block">
                {isPrincipalUser ? 'Principal Final Approval Required' : 'Transport Manager Action Required'}
              </span>
              <h3 className="text-base font-extrabold leading-tight">
                {pendingAlerts.length} {isPrincipalUser ? 'Allocated' : 'New'} Transport {pendingAlerts.length === 1 ? 'Request' : 'Requests'} {isPrincipalUser ? 'Awaiting Principal' : 'Pending'}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            className="p-1.5 rounded-full hover:bg-white/20 text-white transition cursor-pointer"
            title="Dismiss alert"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {isPrincipalUser
              ? 'Transport Manager has assigned a vehicle & driver to this trip. Review details and grant final Approval or Reject.'
              : 'A faculty requisition is waiting for you to check available vehicles & drivers, allocate a fleet unit, and forward to the Principal.'}
          </p>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-black text-blue-600 dark:text-amber-400">
                {latest.bookingId}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                {latest.purpose?.replace(/_/g, ' ') || 'TRIP REQUEST'}
              </span>
            </div>

            <h4 className="font-bold text-sm text-slate-900 dark:text-white leading-snug">
              {latest.eventName}
            </h4>

            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span>{latest.bookingDate}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>{latest.startTime} - {latest.endTime}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{latest.passengerCount || latest.participantCount || 1} Passengers</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Bus className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>
                  {latest.vehicle?.name || `Hint: ${latest.preferredVehicleType || 'Any Vehicle'}`}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
              <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
              <span>
                {latest.pickupLocation || 'Campus Gate 1'} ➔ <strong>{latest.dropLocation || 'Destination'}</strong>
              </span>
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Requested by: <strong className="text-slate-800 dark:text-slate-200">{latest.coordinatorName || latest.requestedBy}</strong> ({latest.department?.name || 'Department'})
            </div>

            {latest.foodRequired && latest.foodDetails && (
              <div className="p-2.5 rounded-xl bg-amber-100/70 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px]">
                <span className="font-bold flex items-center gap-1">
                  <Utensils className="w-3.5 h-3.5 text-amber-600" />
                  <span>Food / Mess Requested (Mess Manager Copy upon Approval):</span>
                </span>
                <p className="mt-0.5 whitespace-pre-wrap">{latest.foodDetails}</p>
              </div>
            )}
          </div>

          {pendingAlerts.length > 1 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center font-medium">
              + {pendingAlerts.length - 1} more pending {pendingAlerts.length - 1 === 1 ? 'requisition' : 'requisitions'}{' '}
              {isPrincipalUser ? 'awaiting Principal decision' : 'awaiting allocation'}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleDismiss}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition cursor-pointer"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={handleReviewNow}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 text-white font-bold text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer"
            >
              <span>{isPrincipalUser ? 'Review & Approve / Reject' : 'Check Fleet & Assign Vehicle'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
