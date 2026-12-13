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
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { Booking } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { buildTripGoogleMapsUrl } from '../utils/mapLink';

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
  const { isAdmin, isPrincipal } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQueryId = searchParams.get('booking') || searchParams.get('id') || '';

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [searchInput, setSearchInput] = useState(initialQueryId);
  const [loadingList, setLoadingList] = useState(true);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    loadBookings();
  }, [isAdmin, isPrincipal]);

  const loadBookings = async () => {
    try {
      setLoadingList(true);
      setErrorMsg(null);
      const endpoint = isAdmin || isPrincipal ? '/bookings' : '/bookings/my-bookings';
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

      {loadingList ? (
        <div className="p-12 text-center text-slate-500 text-sm">Loading your submitted bookings...</div>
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
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {isAdmin || isPrincipal ? `All Applications (${bookings.length})` : `My Bookings (${bookings.length})`}
              </h2>
              <span className="text-[11px] text-slate-400">Click any trip to track</span>
            </div>

            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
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
                  <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
                    {/* Summary Banner */}
                    <div className="p-6 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-900 dark:to-blue-950/20 space-y-4">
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

                    {/* 4-Stage Pipeline */}
                    <div className="p-6 space-y-6">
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
                                      🚌 Vehicle: {selectedBooking.vehicle.name} ({selectedBooking.vehicle.registrationNo})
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
                        <Link
                          to="/user/bookings"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <span>Open My Vehicle Requisitions &amp; PDF Download</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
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
