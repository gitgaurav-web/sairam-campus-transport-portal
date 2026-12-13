import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  Check,
  CheckCircle2,
  Clock,
  XCircle,
  PauseCircle,
  Bus,
  MapPin,
  Calendar,
  Users,
  Utensils,
  Package,
  FileText,
  Mail,
  MessageSquare,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  ExternalLink,
  Download,
  BarChart3,
  ListChecks,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { Booking } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { buildTripGoogleMapsUrl } from '../utils/mapLink';
import { downloadOfficialBookingPdf } from '../utils/bookingPdfDownload';
import { useToast } from '../contexts/ToastContext';
import { RequisitionFoodStoreSummary } from '../components/RequisitionFoodStoreSummary';

type StepState = 'DONE' | 'WAITING' | 'UPCOMING' | 'REJECTED' | 'SKIPPED';

const formatIst = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const StepIcon: React.FC<{ state: StepState }> = ({ state }) => {
  switch (state) {
    case 'DONE':
      return (
        <div className="w-9 h-9 rounded-full bg-emerald-500 border-2 border-emerald-400 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/30">
          <Check className="w-5 h-5 stroke-[2.75]" />
        </div>
      );
    case 'WAITING':
      return (
        <div className="w-9 h-9 rounded-full bg-rose-500/15 dark:bg-rose-950/70 border-2 border-rose-500 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 ring-4 ring-rose-500/15 animate-pulse shadow-xs">
          <Clock className="w-4 h-4" />
        </div>
      );
    case 'REJECTED':
      return (
        <div className="w-9 h-9 rounded-full bg-rose-600 border-2 border-rose-400 text-white flex items-center justify-center shrink-0 shadow-md shadow-rose-500/30">
          <XCircle className="w-5 h-5" />
        </div>
      );
    default:
      return (
        <div className="w-9 h-9 rounded-full bg-rose-500/10 dark:bg-rose-950/40 border-2 border-rose-500/70 text-rose-500 dark:text-rose-400 flex items-center justify-center shrink-0">
          <PauseCircle className="w-4 h-4" />
        </div>
      );
  }
};

const StepConnector: React.FC<{ completed: boolean }> = ({ completed }) => (
  <div
    className={`w-0.5 flex-1 min-h-[20px] my-1 rounded-full transition-colors duration-300 ${
      completed
        ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.45)]'
        : 'bg-rose-500/75 dark:bg-rose-500/60'
    }`}
  />
);

const getStepCardClass = (state: StepState) => {
  if (state === 'DONE') {
    return 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/50 dark:bg-emerald-950/20';
  }
  if (state === 'WAITING') {
    return 'border-rose-400 dark:border-rose-700 bg-rose-50/50 dark:bg-rose-950/20 ring-1 ring-rose-500/20';
  }
  return 'border-rose-300/80 dark:border-rose-900/70 bg-rose-50/30 dark:bg-rose-950/10';
};

const stepBadge = (state: StepState, customLabel?: string) => {
  switch (state) {
    case 'DONE':
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
          <Check className="w-3 h-3 stroke-[2.75]" />
          <span>{customLabel || 'Approved / Completed'}</span>
        </span>
      );
    case 'WAITING':
      return (
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 dark:border-rose-700">
          ⏳ {customLabel || 'Pending Action'}
        </span>
      );
    case 'REJECTED':
      return (
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-600 text-white border border-rose-500">
          ✕ {customLabel || 'Not Approved / Rejected'}
        </span>
      );
    case 'SKIPPED':
      return (
        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
          ➖ {customLabel || 'Not Applicable'}
        </span>
      );
    default:
      return (
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100/80 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
          ⏳ {customLabel || 'Waiting for Previous Stage'}
        </span>
      );
  }
};

export const TrackStatusPage: React.FC = () => {
  const { isAdmin, isPrincipal, isExecutive } = useAuth();
  const canViewAllTrips = isAdmin || isPrincipal || isExecutive;
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQueryId = searchParams.get('booking') || searchParams.get('id') || '';
  const initialTabParam = searchParams.get('tab') === 'data' ? 'DATA' : 'TRACKER';

  const [activeTab, setActiveTab] = useState<'TRACKER' | 'DATA'>(initialTabParam);
  const [dataFilter, setDataFilter] = useState<'ALL' | 'PENDING' | 'UPCOMING' | 'PREVIOUS' | 'APPROVED' | 'REJECTED'>('ALL');
  const [dataSearch, setDataSearch] = useState('');
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [searchInput, setSearchInput] = useState(initialQueryId);
  const [loadingList, setLoadingList] = useState(true);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    loadBookings();
  }, [canViewAllTrips]);

  useEffect(() => {
    if (searchParams.get('tab') === 'data' && canViewAllTrips) {
      setActiveTab('DATA');
    }
  }, [searchParams, canViewAllTrips]);

  const handleDownloadPdf = async (b: Booking) => {
    try {
      setDownloadingPdfId(b.id);
      await downloadOfficialBookingPdf(b);
      setBookings((prev) =>
        prev.map((item) =>
          item.id === b.id
            ? { ...item, pdfDownloadCount: (item.pdfDownloadCount || 0) + 1 }
            : item
        )
      );
      setSelectedBooking((prev) =>
        prev && prev.id === b.id
          ? { ...prev, pdfDownloadCount: (prev.pdfDownloadCount || 0) + 1 }
          : prev
      );
      toast.success(`Official PDF downloaded for ${b.bookingId}`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download PDF.');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const switchTab = (tab: 'TRACKER' | 'DATA') => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    if (tab === 'DATA') {
      next.set('tab', 'data');
    } else {
      next.delete('tab');
    }
    setSearchParams(next, { replace: true });
  };

  const loadBookings = async () => {
    try {
      setLoadingList(true);
      setErrorMsg(null);
      const endpoint = canViewAllTrips ? '/bookings' : '/bookings/my-bookings';
      const data = await apiRequest<Booking[]>(endpoint);
      const list = Array.isArray(data) ? data : [];
      setBookings(list);

      if (initialQueryId) {
        const match = list.find(
          (b) =>
            b.bookingId.toLowerCase() === initialQueryId.toLowerCase() ||
            b.id.toLowerCase() === initialQueryId.toLowerCase()
        );
        if (match) {
          setSelectedBooking(match);
        } else {
          await lookupByBookingId(initialQueryId);
        }
      } else if (list.length > 0 && !selectedBooking) {
        setSelectedBooking(list[0]);
        setSearchInput(list[0].bookingId);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to load bookings.');
    } finally {
      setLoadingList(false);
    }
  };

  const lookupByBookingId = async (rawId: string) => {
    const clean = rawId.trim();
    if (!clean) {
      setErrorMsg('Please type a Booking Voucher ID (e.g. BUS-DEC26-001) or pick a booking from the list.');
      return;
    }
    try {
      setSearching(true);
      setErrorMsg(null);
      const found = await apiRequest<Booking>(`/bookings/track/${encodeURIComponent(clean)}`);
      setSelectedBooking(found);
      setSearchParams({ booking: found.bookingId }, { replace: true });
    } catch (err: any) {
      setErrorMsg(err.message || `No requisition found for "${clean}".`);
    } finally {
      setSearching(false);
    }
  };

  const handleSelectFromList = (b: Booking) => {
    setSelectedBooking(b);
    setSearchInput(b.bookingId);
    setErrorMsg(null);
    setSearchParams({ booking: b.bookingId }, { replace: true });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    lookupByBookingId(searchInput);
  };

  // Derive 4-Stage Timeline States for selectedBooking
  const getTimeline = (b: Booking) => {
    const status = b.status?.toUpperCase() || 'PENDING';
    const hasManagerAllocated = Boolean(
      b.allocatedAt ||
        b.vehicleId ||
        status === 'PENDING_PRINCIPAL' ||
        status === 'APPROVED'
    );

    // Stage 1: Submission
    const stage1State: StepState = 'DONE';

    // Stage 2: Transport Manager Allocation
    let stage2State: StepState = 'WAITING';
    let stage2Label = 'Waiting for Transport Manager';
    if (status === 'PENDING') {
      stage2State = 'WAITING';
      stage2Label = 'Waiting for Transport Manager';
    } else if (status === 'CANCELLED' && !hasManagerAllocated) {
      stage2State = 'REJECTED';
      stage2Label = 'Cancelled Before Allocation';
    } else if (hasManagerAllocated) {
      stage2State = 'DONE';
      stage2Label = 'Vehicle & Driver Allocated';
    }

    // Stage 3: Principal Decision
    let stage3State: StepState = 'UPCOMING';
    let stage3Label = 'Waiting for Transport Manager';
    if (status === 'PENDING') {
      stage3State = 'UPCOMING';
      stage3Label = 'Waiting for Stage 1 Allocation';
    } else if (status === 'PENDING_PRINCIPAL') {
      stage3State = 'WAITING';
      stage3Label = 'Waiting for Principal Approval';
    } else if (status === 'APPROVED') {
      stage3State = 'DONE';
      stage3Label = 'Approved by Principal';
    } else if (status === 'REJECTED') {
      stage3State = 'REJECTED';
      stage3Label = 'Rejected by Principal';
    } else if (status === 'CANCELLED') {
      stage3State = 'REJECTED';
      stage3Label = 'Cancelled';
    }

    // Stage 4: Dispatch & Gate Pass PDFs
    let stage4State: StepState = 'UPCOMING';
    let stage4Label = 'Pending Final Sanction';
    if (status === 'APPROVED') {
      stage4State = 'DONE';
      stage4Label = 'PDFs & Alerts Dispatched';
    } else if (status === 'REJECTED' || status === 'CANCELLED') {
      stage4State = 'REJECTED';
      stage4Label = status === 'REJECTED' ? 'Closed (Rejected — Vehicle Freed)' : 'Closed (Cancelled)';
    }

    return {
      stage1State,
      stage2State,
      stage2Label,
      stage3State,
      stage3Label,
      stage4State,
      stage4Label,
    };
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header + Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
            <img
              src="/images/sairam-seal.png"
              alt="Sri Sairam College Seal"
              className="w-6 h-6 rounded-full bg-white p-0.5 border border-slate-200 dark:border-slate-700 object-contain shadow-xs"
            />
            <ShieldCheck className="w-4 h-4" />
            <span>Live Requisition Application Tracker</span>
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            Track Booking Status
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Check live approval status — <strong>Transport Manager</strong> → <strong>Principal</strong> → <strong>Gate Pass PDF</strong>.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Enter Booking ID (e.g. BUS-DEC26-001)"
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition cursor-pointer shrink-0"
          >
            {searching ? 'Checking...' : 'Check Status'}
          </button>
          <button
            type="button"
            onClick={loadBookings}
            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            title="Refresh latest status"
          >
            <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Principal / COO / Admin Oversight Tab Switcher */}
      {canViewAllTrips && !loadingList && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => switchTab('TRACKER')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeTab === 'TRACKER'
                  ? 'bg-white dark:bg-slate-800 text-blue-900 dark:text-amber-400 shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ListChecks className="w-4 h-4" />
              <span>Live Application Tracker</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('DATA')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeTab === 'DATA'
                  ? 'bg-blue-900 dark:bg-amber-500 text-white dark:text-slate-950 shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800/70'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>
                {isPrincipal ? 'Principal' : isExecutive ? 'COO / CEO' : 'Admin'} Data &amp; PDF Oversight
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  activeTab === 'DATA'
                    ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                    : 'bg-blue-100 dark:bg-slate-800 text-blue-800 dark:text-amber-300'
                }`}
              >
                {bookings.length}
              </span>
            </button>
          </div>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-3 hidden sm:inline">
            Going / Previous Pax • Pending • Approvals &amp; Rejections • Mail PDF Downloads
          </span>
        </div>
      )}

      {loadingList ? (
        <div className="p-12 text-center text-slate-500 text-sm">Loading submitted bookings...</div>
      ) : canViewAllTrips && activeTab === 'DATA' ? (
        (() => {
          const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
          const isPastTrip = (b: Booking) => (b.endDate || b.bookingDate) < todayIso;

          const pendingTm = bookings.filter((b) => b.status === 'PENDING');
          const pendingPrincipal = bookings.filter((b) => b.status === 'PENDING_PRINCIPAL');
          const pendingAll = bookings.filter((b) => b.status === 'PENDING' || b.status === 'PENDING_PRINCIPAL');
          const approvedAll = bookings.filter((b) => b.status === 'APPROVED');
          const rejectedAll = bookings.filter((b) => b.status === 'REJECTED');
          const upcomingGoing = approvedAll.filter((b) => !isPastTrip(b));
          const previousCompleted = approvedAll.filter((b) => isPastTrip(b));
          const previousAll = bookings.filter((b) => isPastTrip(b));

          const sumPax = (arr: Booking[]) => arr.reduce((acc, item) => acc + (Number(item.passengerCount) || 0), 0);
          const goingPax = sumPax(upcomingGoing);
          const completedPax = sumPax(previousCompleted);
          const pendingPax = sumPax(pendingAll);
          const totalDownloads = bookings.reduce((acc, item) => acc + (item.pdfDownloadCount || 0), 0);

          // Route headcount summary ("From -> To: Going vs Went vs Pending")
          const routeSummaryMap = new Map<
            string,
            {
              pickup: string;
              drop: string;
              mapHref: string | null;
              goingPax: number;
              goingTrips: number;
              wentPax: number;
              wentTrips: number;
              pendingPax: number;
              pendingTrips: number;
            }
          >();
          for (const b of bookings) {
            const pickup = (b.pickupLocation || 'Campus Gate 1').trim();
            const drop = (b.dropLocation || 'Destination').trim();
            const key = `${pickup.toLowerCase()}__${drop.toLowerCase()}`;
            if (!routeSummaryMap.has(key)) {
              routeSummaryMap.set(key, {
                pickup,
                drop,
                mapHref: buildTripGoogleMapsUrl(b.googleMapUrl, pickup, drop),
                goingPax: 0,
                goingTrips: 0,
                wentPax: 0,
                wentTrips: 0,
                pendingPax: 0,
                pendingTrips: 0,
              });
            }
            const entry = routeSummaryMap.get(key)!;
            if (!entry.mapHref && b.googleMapUrl) {
              entry.mapHref = buildTripGoogleMapsUrl(b.googleMapUrl, pickup, drop);
            }
            const pax = Number(b.passengerCount) || 0;
            if (b.status === 'APPROVED') {
              if (isPastTrip(b)) {
                entry.wentPax += pax;
                entry.wentTrips += 1;
              } else {
                entry.goingPax += pax;
                entry.goingTrips += 1;
              }
            } else if (b.status === 'PENDING' || b.status === 'PENDING_PRINCIPAL') {
              entry.pendingPax += pax;
              entry.pendingTrips += 1;
            }
          }
          const routeSummaries = Array.from(routeSummaryMap.values()).slice(0, 8);

          const filteredRows = bookings.filter((b) => {
            if (dataFilter === 'PENDING' && b.status !== 'PENDING' && b.status !== 'PENDING_PRINCIPAL') return false;
            if (dataFilter === 'UPCOMING' && !(b.status === 'APPROVED' && !isPastTrip(b))) return false;
            if (dataFilter === 'PREVIOUS' && !isPastTrip(b)) return false;
            if (dataFilter === 'APPROVED' && b.status !== 'APPROVED') return false;
            if (dataFilter === 'REJECTED' && b.status !== 'REJECTED') return false;

            const q = dataSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              b.bookingId.toLowerCase().includes(q) ||
              (b.eventName || '').toLowerCase().includes(q) ||
              (b.coordinatorName || b.requestedBy || '').toLowerCase().includes(q) ||
              (b.pickupLocation || '').toLowerCase().includes(q) ||
              (b.dropLocation || '').toLowerCase().includes(q) ||
              (b.rejectionReason || '').toLowerCase().includes(q) ||
              (b.vehicle?.name || '').toLowerCase().includes(q)
            );
          });

          return (
            <div className="space-y-6 animate-fadeIn">
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 shadow-xs space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Going / Upcoming Trips
                  </span>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-black text-slate-900 dark:text-white">{goingPax} Pax</span>
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                      {upcomingGoing.length} Approved
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Passengers scheduled to depart today or later
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/60 shadow-xs space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                    Previous / Completed Data
                  </span>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-black text-slate-900 dark:text-white">{completedPax} Pax</span>
                    <span className="text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-0.5 rounded-full">
                      {previousCompleted.length} Completed ({previousAll.length} Past)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Total passengers traveled in previous trips
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 shadow-xs space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Pending Queue Data
                  </span>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-black text-slate-900 dark:text-white">{pendingAll.length} Trips</span>
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-full">
                      {pendingPax} Pax
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Transport Mgr: <strong>{pendingTm.length}</strong> • Awaiting Principal: <strong>{pendingPrincipal.length}</strong>
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/60 shadow-xs space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                    Decisions &amp; Mail PDFs
                  </span>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-black text-slate-900 dark:text-white">{totalDownloads} PDFs</span>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                        {approvedAll.length} Approved
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                        {rejectedAll.length} Rejected
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Official Gate Pass &amp; Rejection PDF downloads tracked
                  </p>
                </div>
              </div>

              {/* Route Headcount Matrix ("Where -> Where: How Many Going & Went") */}
              {routeSummaries.length > 0 && (
                <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-rose-500" />
                      <span>Route-Wise Passenger Movement (Going vs Previous Completed)</span>
                    </h2>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Pickup ➔ Destination Breakdown
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                    {routeSummaries.map((rt, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug min-w-0">
                            <span className="text-slate-500 dark:text-slate-400 font-semibold block truncate">
                              From: {rt.pickup}
                            </span>
                            <span className="truncate block">To: {rt.drop}</span>
                          </div>
                          {rt.mapHref && (
                            <a
                              href={rt.mapHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] font-bold text-blue-700 dark:text-amber-400 hover:underline shrink-0 inline-flex items-center gap-0.5"
                            >
                              <span>Map</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300">
                            Going: {rt.goingPax} Pax ({rt.goingTrips})
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300">
                            Went: {rt.wentPax} Pax ({rt.wentTrips})
                          </span>
                          {rt.pendingTrips > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300">
                              Pending: {rt.pendingPax} Pax ({rt.pendingTrips})
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Filter Pills, Search & Official PDF Records Table */}
              <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'ALL', label: `All (${bookings.length})` },
                        { id: 'PENDING', label: `Pending (${pendingAll.length})` },
                        { id: 'UPCOMING', label: `Going / Upcoming (${upcomingGoing.length})` },
                        { id: 'PREVIOUS', label: `Previous Data (${previousAll.length})` },
                        { id: 'APPROVED', label: `Approved (${approvedAll.length})` },
                        { id: 'REJECTED', label: `Rejected (${rejectedAll.length})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setDataFilter(f.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          dataFilter === f.id
                            ? 'bg-blue-900 dark:bg-amber-500 text-white dark:text-slate-950 shadow-2xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full lg:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={dataSearch}
                      onChange={(e) => setDataSearch(e.target.value)}
                      placeholder="Filter ID, route, name, or reason..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>
                </div>

                {filteredRows.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No applications match the current filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-3 px-4">Application &amp; Route</th>
                          <th className="py-3 px-4">Schedule &amp; Headcount</th>
                          <th className="py-3 px-4">Status, Remarks &amp; Rejection Reason</th>
                          <th className="py-3 px-4 text-right">Official Mail PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {filteredRows.map((b) => {
                          const mapHref = buildTripGoogleMapsUrl(b.googleMapUrl, b.pickupLocation, b.dropLocation);
                          const past = isPastTrip(b);
                          const dlCount = b.pdfDownloadCount || 0;
                          return (
                            <tr key={b.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition">
                              <td className="py-3.5 px-4 align-top space-y-1 max-w-xs">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono text-[11px] font-black text-blue-700 dark:text-amber-400">
                                    {b.bookingId}
                                  </span>
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      past
                                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                        : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    }`}
                                  >
                                    {past ? 'Previous' : 'Upcoming'}
                                  </span>
                                </div>
                                <div className="font-bold text-slate-900 dark:text-white leading-snug">
                                  {b.tripTitle || b.eventName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                                  <span>
                                    {b.pickupLocation || 'Campus Gate 1'} ➔ <strong>{b.dropLocation || 'Destination'}</strong>
                                  </span>
                                  {mapHref && (
                                    <a
                                      href={mapHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 text-[10px] font-bold text-blue-700 dark:text-amber-400 hover:underline"
                                    >
                                      <span>Map</span>
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Coordinator: <strong>{b.coordinatorName || b.requestedBy}</strong>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 align-top space-y-1 whitespace-nowrap">
                                <div className="font-bold text-slate-900 dark:text-white">
                                  {b.bookingDate}
                                  {b.endDate && b.endDate !== b.bookingDate ? ` to ${b.endDate}` : ''}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {b.startTime} – {b.endTime}
                                </div>
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-[11px]">
                                  <Users className="w-3 h-3 text-emerald-500" />
                                  <span>{b.passengerCount || 1} Passengers</span>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 align-top space-y-1.5 max-w-sm">
                                <StatusBadge status={b.status} size="sm" />
                                {b.vehicle && (
                                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                    🚌 <strong>{b.vehicle.name}</strong> ({b.vehicle.registrationNo})
                                    {b.assignedDriverName ? ` • ${b.assignedDriverName}` : ''}
                                  </div>
                                )}
                                {b.status === 'REJECTED' && (
                                  <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-[11px] text-rose-800 dark:text-rose-200 font-semibold">
                                    Rejection Reason: {b.rejectionReason || 'No reason recorded'}
                                  </div>
                                )}
                                {b.adminNotes && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    <strong>Remarks:</strong> {b.adminNotes}
                                  </div>
                                )}
                              </td>

                              <td className="py-3.5 px-4 align-top text-right space-y-1.5 whitespace-nowrap">
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadPdf(b)}
                                    disabled={downloadingPdfId === b.id}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 disabled:opacity-50 text-white text-[11px] font-bold shadow-xs transition cursor-pointer"
                                    title="Download the exact official Gate Pass / Decision PDF sent via email"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>{downloadingPdfId === b.id ? 'Generating...' : 'Download PDF'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleSelectFromList(b);
                                      setActiveTab('TRACKER');
                                    }}
                                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    Track
                                  </button>
                                </div>
                                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                  Downloaded: <strong>{dlCount}</strong> {dlCount === 1 ? 'time' : 'times'}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()
      ) : bookings.length === 0 && !selectedBooking ? (
        <div className="p-12 rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
          <Bus className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
            No Bookings Found Yet
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Once you submit a vehicle booking request, it will appear here automatically so you can track every approval stage live.
          </p>
          <Link
            to="/book"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white font-bold text-xs mt-2"
          >
            <span>Book a Vehicle</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Booking Picker ("कौन सा बुक देखना चाहता है") */}
          <div className="lg:col-span-4 space-y-3 lg:sticky lg:top-24">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {canViewAllTrips ? `All Applications (${bookings.length})` : `My Bookings (${bookings.length})`}
              </h2>
              <span className="text-[11px] text-slate-400">Scroll &amp; click to track</span>
            </div>

            <div className="space-y-2.5 max-h-[380px] lg:max-h-[calc(100vh-260px)] overflow-y-auto pr-1.5">
              {bookings.map((b) => {
                const isSelected = selectedBooking?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelectFromList(b)}
                    className={`w-full text-left p-4 rounded-2xl border transition cursor-pointer space-y-2 ${
                      isSelected
                        ? 'border-blue-600 dark:border-amber-400 bg-blue-50/50 dark:bg-blue-950/30 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-black text-blue-600 dark:text-amber-400">
                        {b.bookingId}
                      </span>
                      <StatusBadge status={b.status} size="sm" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                      {b.tripTitle || b.eventName}
                    </h3>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{b.bookingDate} • {b.startTime}</span>
                      <span>{b.passengerCount || 1} Pax</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT: Live 4-Stage Approval Progress Detail */}
          <div className="lg:col-span-8">
            {selectedBooking ? (
              (() => {
                const tl = getTimeline(selectedBooking);
                const hasFood = Boolean(selectedBooking.foodRequired && selectedBooking.foodDetails);
                const hasStore = Boolean(selectedBooking.storeRequired && selectedBooking.storeDetails);

                return (
                  <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden flex flex-col lg:max-h-[calc(100vh-210px)]">
                    {/* Summary Banner */}
                    <div className="p-6 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-900 dark:to-blue-950/20 space-y-4 shrink-0">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <img
                            src="/images/sairam-seal.png"
                            alt="Sri Sairam College Seal"
                            className="w-10 h-10 rounded-full bg-white p-0.5 border border-slate-200 dark:border-slate-700 object-contain shadow-xs shrink-0 mt-0.5"
                          />
                          <div>
                            <span className="font-mono text-xs font-black text-blue-600 dark:text-amber-400">
                            {selectedBooking.bookingId}
                          </span>
                            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                              {selectedBooking.tripTitle || selectedBooking.eventName}
                            </h2>
                          </div>
                        </div>
                        <StatusBadge status={selectedBooking.status} size="lg" />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600 dark:text-slate-300">
                        <div className="flex items-center gap-2 bg-white/80 dark:bg-slate-800/70 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                          <Calendar className="w-4 h-4 text-blue-500 shrink-0" />
                          <span>
                            <strong>{selectedBooking.bookingDate}</strong>
                            {selectedBooking.endDate && selectedBooking.endDate !== selectedBooking.bookingDate
                              ? ` to ${selectedBooking.endDate}`
                              : ''}{' '}
                            ({selectedBooking.startTime} - {selectedBooking.endTime})
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 bg-white/80 dark:bg-slate-800/70 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                          <div className="flex items-center gap-2 min-w-0">
                            <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
                            <span className="truncate">
                              {selectedBooking.pickupLocation || 'Campus Gate 1'} ➔{' '}
                              <strong>{selectedBooking.dropLocation || 'Destination'}</strong>
                            </span>
                          </div>
                          {buildTripGoogleMapsUrl(selectedBooking.googleMapUrl, selectedBooking.pickupLocation, selectedBooking.dropLocation) && (
                            <a
                              href={buildTripGoogleMapsUrl(selectedBooking.googleMapUrl, selectedBooking.pickupLocation, selectedBooking.dropLocation)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 dark:text-amber-400 hover:underline shrink-0"
                            >
                              <span>Map</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-2 bg-white/80 dark:bg-slate-800/70 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                          <Users className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span>
                            <strong>{selectedBooking.passengerCount || 1}</strong> Passengers •{' '}
                            {selectedBooking.coordinatorName || selectedBooking.requestedBy}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 4-Stage Pipeline (Independently Scrollable Pane) */}
                    <div className="p-6 space-y-6 flex-1 overflow-y-auto">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Stage-by-Stage Approval Progress
                      </h3>

                      <div className="flex flex-col">
                        {/* STAGE 1: APPLICATION SUBMITTED */}
                        <div className="flex gap-4">
                          <div className="flex flex-col items-center shrink-0">
                            <StepIcon state={tl.stage1State} />
                            <StepConnector completed={tl.stage2State === 'DONE'} />
                          </div>
                          <div className="flex-1 pb-5">
                            <div className={`p-4 rounded-2xl border space-y-2 transition-colors ${getStepCardClass(tl.stage1State)}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                1. Request Submitted
                              </h4>
                              {stepBadge(tl.stage1State, 'Submitted')}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300">
                              Submitted by <strong>{selectedBooking.coordinatorName || selectedBooking.requestedBy}</strong>
                              {formatIst(selectedBooking.createdAt) ? ` on ${formatIst(selectedBooking.createdAt)}` : ''}.
                            </p>
                            <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
                                  hasFood
                                    ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300 font-semibold'
                                    : 'bg-slate-100 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700'
                                }`}
                              >
                                <Utensils className="w-3 h-3" />
                                <span>Food Option: {hasFood ? 'Ticked (Included)' : 'Not Requested'}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
                                  hasStore
                                    ? 'bg-indigo-50 border-indigo-200 text-indigo-800 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300 font-semibold'
                                    : 'bg-slate-100 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700'
                                }`}
                              >
                                <Package className="w-3 h-3" />
                                <span>Store Option: {hasStore ? 'Ticked (Included)' : 'Not Requested'}</span>
                              </span>
                            </div>
                            <RequisitionFoodStoreSummary
                              foodRequired={selectedBooking.foodRequired}
                              foodDetails={selectedBooking.foodDetails}
                              storeRequired={selectedBooking.storeRequired}
                              storeDetails={selectedBooking.storeDetails}
                            />
                            </div>
                          </div>
                        </div>

                        {/* STAGE 2: TRANSPORT MANAGER */}
                        <div className="flex gap-4">
                          <div className="flex flex-col items-center shrink-0">
                            <StepIcon state={tl.stage2State} />
                            <StepConnector completed={tl.stage2State === 'DONE' && tl.stage3State === 'DONE'} />
                          </div>
                          <div className="flex-1 pb-5">
                            <div className={`p-4 rounded-2xl border space-y-2 transition-colors ${getStepCardClass(tl.stage2State)}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                2. Transport Manager (Vehicle &amp; Driver)
                              </h4>
                              {stepBadge(tl.stage2State, tl.stage2Label)}
                            </div>

                            {tl.stage2State === 'WAITING' ? (
                              <p className="text-xs text-rose-800 dark:text-rose-200">
                                Waiting for <strong>Transport Manager</strong> to assign a vehicle &amp; driver.
                              </p>
                            ) : tl.stage2State === 'DONE' ? (
                              <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                                <p>
                                  Vehicle allocated
                                  {formatIst(selectedBooking.allocatedAt) ? ` on ${formatIst(selectedBooking.allocatedAt)}` : ''}, forwarded to Principal.
                                </p>
                                {selectedBooking.vehicle && (
                                  <div className="mt-1.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
                                    <span>
                                      🚌 Vehicle:{' '}
                                      {selectedBooking.vehicle.registrationNo &&
                                      !selectedBooking.vehicle.name
                                        .toLowerCase()
                                        .includes(selectedBooking.vehicle.registrationNo.toLowerCase())
                                        ? `${selectedBooking.vehicle.name} (${selectedBooking.vehicle.registrationNo})`
                                        : selectedBooking.vehicle.name}
                                    </span>
                                    <span>
                                      👤 Driver: {selectedBooking.assignedDriverName || selectedBooking.vehicle.driverName || 'Assigned'}{' '}
                                      {(selectedBooking.assignedDriverPhone || selectedBooking.vehicle.driverPhone)
                                        ? `(${selectedBooking.assignedDriverPhone || selectedBooking.vehicle.driverPhone})`
                                        : ''}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-rose-700 dark:text-rose-300">Booking was cancelled prior to vehicle allocation.</p>
                            )}
                            </div>
                          </div>
                        </div>

                        {/* STAGE 3: PRINCIPAL DECISION */}
                        <div className="flex gap-4">
                          <div className="flex flex-col items-center shrink-0">
                            <StepIcon state={tl.stage3State} />
                            <StepConnector completed={tl.stage3State === 'DONE' && tl.stage4State === 'DONE'} />
                          </div>
                          <div className="flex-1 pb-5">
                            <div className={`p-4 rounded-2xl border space-y-2 transition-colors ${getStepCardClass(tl.stage3State)}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                3. Principal (Final Approval)
                              </h4>
                              {stepBadge(tl.stage3State, tl.stage3Label)}
                            </div>

                            {tl.stage3State === 'UPCOMING' && (
                              <p className="text-xs text-rose-700/90 dark:text-rose-300/80">
                                Pending Stage 1 vehicle allocation before Principal review.
                              </p>
                            )}
                            {tl.stage3State === 'WAITING' && (
                              <p className="text-xs text-rose-800 dark:text-rose-200">
                                Vehicle assigned — waiting for <strong>Principal</strong> approval.
                              </p>
                            )}
                            {tl.stage3State === 'DONE' && (
                              <div className="text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                                <p>
                                  Final sanction granted by <strong>Principal</strong>
                                  {formatIst(selectedBooking.approvedAt) ? ` on ${formatIst(selectedBooking.approvedAt)}` : ''}.
                                </p>
                                {selectedBooking.adminNotes && (
                                  <p className="text-slate-700 dark:text-slate-300">
                                    <strong>Remarks:</strong> {selectedBooking.adminNotes}
                                  </p>
                                )}
                              </div>
                            )}
                            {tl.stage3State === 'REJECTED' && (
                              <div className="text-xs text-rose-800 dark:text-rose-200 space-y-1">
                                <p>
                                  {selectedBooking.status === 'REJECTED' ? 'Declined by Principal' : 'Cancelled'}
                                  {formatIst(selectedBooking.rejectedAt) ? ` on ${formatIst(selectedBooking.rejectedAt)}` : ''}.
                                </p>
                                {selectedBooking.rejectionReason && (
                                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 font-semibold">
                                    Reason: {selectedBooking.rejectionReason}
                                  </div>
                                )}
                              </div>
                            )}
                            </div>
                          </div>
                        </div>

                        {/* STAGE 4: FINAL COPIES & DEPARTMENT DISPATCH */}
                        <div className="flex gap-4">
                          <div className="flex flex-col items-center shrink-0">
                            <StepIcon state={tl.stage4State} />
                          </div>
                          <div className={`flex-1 p-4 rounded-2xl border space-y-3 transition-colors ${getStepCardClass(tl.stage4State)}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                4. Gate Pass PDF &amp; Department Copies
                              </h4>
                              {stepBadge(tl.stage4State, tl.stage4Label)}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                                  <FileText className="w-3.5 h-3.5 text-blue-500" />
                                  <span>Requester + Transport Mgr + Principal + COO + IQAC PDFs</span>
                                </span>
                                <span
                                  className={`font-bold shrink-0 ${
                                    selectedBooking.status === 'APPROVED'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : selectedBooking.status === 'REJECTED'
                                      ? 'text-rose-600'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  {selectedBooking.status === 'APPROVED'
                                    ? 'Sent ✓'
                                    : selectedBooking.status === 'REJECTED'
                                    ? 'Rejected Mail Only'
                                    : 'Waiting'}
                                </span>
                              </div>

                              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                                  <MessageSquare className="w-3.5 h-3.5 text-amber-500" />
                                  <span>Food Manager Email &amp; WhatsApp</span>
                                </span>
                                <span
                                  className={`font-bold shrink-0 ${
                                    !hasFood
                                      ? 'text-slate-400'
                                      : selectedBooking.status === 'APPROVED'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  {!hasFood
                                    ? 'Skipped (Not Ticked)'
                                    : selectedBooking.status === 'APPROVED'
                                    ? 'Prepared ✓'
                                    : 'Pending Approval'}
                                </span>
                              </div>

                              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                                  <Mail className="w-3.5 h-3.5 text-indigo-500" />
                                  <span>Store Manager Copy + PDF</span>
                                </span>
                                <span
                                  className={`font-bold shrink-0 ${
                                    !hasStore
                                      ? 'text-slate-400'
                                      : selectedBooking.status === 'APPROVED'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  {!hasStore
                                    ? 'Skipped (Not Ticked)'
                                    : selectedBooking.status === 'APPROVED'
                                    ? 'Email Sent ✓'
                                    : 'Pending Approval'}
                                </span>
                              </div>

                              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                                  <Bus className="w-3.5 h-3.5 text-emerald-500" />
                                  <span>Driver Duty Slip</span>
                                </span>
                                <span
                                  className={`font-bold shrink-0 ${
                                    selectedBooking.status === 'APPROVED'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {selectedBooking.status === 'APPROVED' ? 'Ready / Dispatched ✓' : 'After Approval'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Quick Action Footer */}
                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(selectedBooking)}
                            disabled={downloadingPdfId === selectedBooking.id}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {downloadingPdfId === selectedBooking.id
                                ? 'Generating Official PDF...'
                                : `Download Mail PDF (${selectedBooking.pdfDownloadCount || 0})`}
                            </span>
                          </button>
                          <Link
                            to="/user/bookings"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <span>Open My Vehicle Requisitions</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                        {(isAdmin || isPrincipal) && (
                          <Link
                            to={`/admin/pending?booking=${encodeURIComponent(selectedBooking.bookingId)}`}
                            className="px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white font-bold text-xs shadow-xs transition"
                          >
                            Review in Action Queue ➔
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="p-12 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm text-slate-500">
                Select a booking from the left or enter a Booking Voucher ID above to inspect its live approval status.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
