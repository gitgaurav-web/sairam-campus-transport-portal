import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import {
  useSettings,
  DEFAULT_TM_REMINDER_24H_TEMPLATE,
  DEFAULT_PRINCIPAL_REMINDER_12H_TEMPLATE,
} from '../../contexts/SettingsContext';
import { Booking, Vehicle, Driver, AvailabilityDayInfo } from '../../types';
import { StatusBadge } from '../../components/StatusBadge';
import {
  Clock,
  CheckCircle2,
  Bus,
  MapPin,
  Users,
  Phone,
  Lock,
  X,
  AlertTriangle,
  Check,
  Mail,
  Search,
  ExternalLink,
  Calendar,
  FileText,
} from 'lucide-react';
import { buildTripGoogleMapsUrl } from '../../utils/mapLink';
import { RequisitionFoodStoreSummary } from '../../components/RequisitionFoodStoreSummary';
import { openAuthorizedAttachment } from '../../utils/bookingPdfDownload';

const formatVehicleDisplay = (v?: Vehicle | null) => {
  if (!v) return '';
  const reg = (v.registrationNo || '').trim();
  if (!reg || v.name.toLowerCase().includes(reg.toLowerCase())) return v.name;
  return `${v.name} (${reg})`;
};

export const AdminPendingPage: React.FC = () => {
  const { isAdmin, isPrincipal, isExecutive } = useAuth();
  const { settings } = useSettings();
  const [searchParams] = useSearchParams();
  const focusBookingId = searchParams.get('booking') || '';

  const [pendingBookings, setPendingBookings] = useState<Booking[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  // Selected booking for Stage 1 Allocation OR Stage 2 Principal Approval/Rejection
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [approvalModal, setApprovalModal] = useState(false);
  const [principalApprovalModal, setPrincipalApprovalModal] = useState(false);
  const [principalQueryModal, setPrincipalQueryModal] = useState(false);
  const [rejectionModal, setRejectionModal] = useState(false);
  const [queryMessage, setQueryMessage] = useState('');
  const [queryRemark, setQueryRemark] = useState('');

  // Allocation & Approval Modal States
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, Record<string, AvailabilityDayInfo>>>({});
  const [driversList, setDriversList] = useState<Driver[]>([]);
  const [checkingFleet, setCheckingFleet] = useState(false);
  const [chosenVehicleId, setChosenVehicleId] = useState<string>('');
  const [assignedDriverId, setAssignedDriverId] = useState<string>('');
  const [assignedDriverName, setAssignedDriverName] = useState<string>('');
  const [assignedDriverPhone, setAssignedDriverPhone] = useState<string>('');
  const [adminNotes, setAdminNotes] = useState('');
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState<'ALL' | 'BUS' | 'VAN' | 'CAR' | 'JEEP'>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<'ALL' | 'AVAILABLE' | 'UNAVAILABLE'>('ALL');

  // Rejection state
  const [rejectionReason, setRejectionReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [dispatchBanner, setDispatchBanner] = useState<{
    bookingId: string;
    heading?: string;
    message: string;
    driverWaUrl?: string | null;
    foodWaUrl?: string | null;
  } | null>(null);

  useEffect(() => {
    loadPending();
  }, [isPrincipal, isAdmin]);

  const loadPending = async () => {
    try {
      setLoading(true);
      if (isPrincipal) {
        const principalQueue = await apiRequest<Booking[]>('/bookings?status=PENDING_PRINCIPAL');
        const sorted = [...principalQueue].sort((a, b) =>
          focusBookingId && (a.bookingId === focusBookingId || a.id === focusBookingId) ? -1 :
          focusBookingId && (b.bookingId === focusBookingId || b.id === focusBookingId) ? 1 : 0
        );
        setPendingBookings(sorted);
        setVehicles([]);
      } else {
        const [stage1Res, stage2Res, vehiclesRes] = await Promise.all([
          apiRequest<Booking[]>('/bookings?status=PENDING'),
          apiRequest<Booking[]>('/bookings?status=PENDING_PRINCIPAL'),
          apiRequest<Vehicle[]>('/vehicles'),
        ]);
        const combined = [...stage1Res, ...stage2Res];
        setPendingBookings(combined);
        setVehicles(vehiclesRes);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const openAllocationModal = async (booking: Booking) => {
    setSelectedBooking(booking);
    setApprovalModal(true);
    setAdminNotes(booking.adminNotes || '');
    setChosenVehicleId(booking.vehicleId || '');
    setAssignedDriverId(booking.assignedDriverId || '');
    setAssignedDriverName(booking.assignedDriverName || booking.vehicle?.driverName || '');
    setAssignedDriverPhone(booking.assignedDriverPhone || booking.vehicle?.driverPhone || '');
    setVehicleSearch('');
    setVehicleTypeFilter('ALL');
    setAvailabilityFilter('ALL');
    setModalError(null);
    setPageError(null);

    try {
      setCheckingFleet(true);
      const endD = booking.endDate && booking.endDate >= booking.bookingDate ? booking.endDate : booking.bookingDate;
      const [availRes, driversRes] = await Promise.all([
        apiRequest<{ availability: Record<string, Record<string, AvailabilityDayInfo>> }>(
          `/availability?startDate=${booking.bookingDate}&endDate=${endD}`
        ),
        apiRequest<Driver[]>(
          `/drivers?startDate=${booking.bookingDate}&endDate=${endD}&startTime=${encodeURIComponent(
            booking.startTime
          )}&endTime=${encodeURIComponent(booking.endTime)}&excludeBookingId=${encodeURIComponent(booking.id)}`
        ).catch(() => []),
      ]);
      setAvailabilityMap(availRes.availability || {});
      setDriversList(driversRes);
    } catch (err) {
      console.warn('Could not load live availability for date:', err);
      setAvailabilityMap({});
      setDriversList([]);
    } finally {
      setCheckingFleet(false);
    }
  };

  const handleSelectVehicleForBooking = (v: Vehicle) => {
    setChosenVehicleId(v.id);
    const matchingDriver = driversList.find(
      (d) => d.name.trim().toLowerCase() === (v.driverName || '').trim().toLowerCase()
    );
    setAssignedDriverId(matchingDriver?.id || '');
    setAssignedDriverName(v.driverName || '');
    setAssignedDriverPhone(v.driverPhone || '');
  };

  const handleConfirmAllocation = async () => {
    if (!selectedBooking) return;
    if (!chosenVehicleId) {
      setModalError('Please select an available vehicle before forwarding to the Principal.');
      return;
    }

    try {
      setActionLoading(true);
      setModalError(null);
      const res = await apiRequest<{ message?: string }>(`/bookings/${selectedBooking.id}/allocate`, {
        method: 'PATCH',
        body: JSON.stringify({
          vehicleId: chosenVehicleId,
          assignedDriverId: assignedDriverId || undefined,
          assignedDriverName: assignedDriverName.trim(),
          assignedDriverPhone: assignedDriverPhone.trim(),
          adminNotes: adminNotes.trim(),
        }),
      });
      setDispatchBanner({
        bookingId: selectedBooking.bookingId,
        heading: `✓ ${selectedBooking.bookingId} Forwarded to Principal`,
        message: res.message || 'Vehicle allocated & forwarded to Principal for final approval!',
        driverWaUrl: null,
        foodWaUrl: null,
      });
      setApprovalModal(false);
      setSelectedBooking(null);
      setChosenVehicleId('');
      setAssignedDriverId('');
      setAssignedDriverName('');
      setAssignedDriverPhone('');
      setAdminNotes('');
      loadPending();
    } catch (err: any) {
      setModalError(err.message || 'Vehicle allocation failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePrincipalApprove = async () => {
    if (!selectedBooking) return;
    try {
      setActionLoading(true);
      setModalError(null);
      const res = await apiRequest<{
        message?: string;
        driverWhatsappUrl?: string | null;
        foodWhatsappUrl?: string | null;
      }>(`/bookings/${selectedBooking.id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({
          adminNotes: adminNotes.trim() || undefined,
        }),
      });
      setDispatchBanner({
        bookingId: selectedBooking.bookingId,
        heading: `✓ ${selectedBooking.bookingId} Approved & Dispatched`,
        message: res.message || 'Principal final approval recorded & PDF copies dispatched!',
        driverWaUrl: res.driverWhatsappUrl,
        foodWaUrl: res.foodWhatsappUrl,
      });
      setPrincipalApprovalModal(false);
      setSelectedBooking(null);
      setAdminNotes('');
      loadPending();
    } catch (err: any) {
      setModalError(err.message || 'Principal approval failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedBooking) return;
    try {
      setActionLoading(true);
      setModalError(null);
      const targetId = selectedBooking.bookingId;
      await apiRequest(`/bookings/${selectedBooking.id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ rejectionReason, adminNotes }),
      });
      setDispatchBanner({
        bookingId: targetId,
        heading: `✕ ${targetId} Declined`,
        message: 'Booking rejected. Rejection reason email has been sent to the requester.',
        driverWaUrl: null,
        foodWaUrl: null,
      });
      setRejectionModal(false);
      setSelectedBooking(null);
      setRejectionReason('');
      loadPending();
    } catch (err: any) {
      setModalError(err.message || 'Rejection failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSendPrincipalQuery = async () => {
    if (!selectedBooking) return;
    try {
      setActionLoading(true);
      setModalError(null);
      const targetId = selectedBooking.bookingId;
      const targetEmail = selectedBooking.email;
      const res = await apiRequest<{ message?: string }>(`/bookings/${selectedBooking.id}/principal-query`, {
        method: 'POST',
        body: JSON.stringify({
          message: queryMessage.trim() || undefined,
          remark: queryRemark.trim() || undefined,
        }),
      });
      setDispatchBanner({
        bookingId: targetId,
        heading: `📩 Clarification / Meeting Email Sent (${targetId})`,
        message:
          res.message ||
          `Email sent to ${targetEmail}. Once the applicant meets you, you can approve or reject right here.`,
        driverWaUrl: null,
        foodWaUrl: null,
      });
      setPrincipalQueryModal(false);
      setSelectedBooking(null);
      setQueryMessage('');
      setQueryRemark('');
      loadPending();
    } catch (err: any) {
      setModalError(err.message || 'Could not send email to applicant.');
    } finally {
      setActionLoading(false);
    }
  };

  // Compute live vehicle status for the selected booking's date
  const getVehicleStatusForSelected = (v: Vehicle) => {
    if (v.status !== 'ACTIVE') {
      return {
        state: v.status === 'MAINTENANCE' ? ('MAINTENANCE' as const) : ('INACTIVE' as const),
        detail: `Marked ${v.status.toLowerCase()} in Fleet Master`,
      };
    }
    if (!selectedBooking) return { state: 'AVAILABLE' as const, detail: '' };
    const dayData = availabilityMap[selectedBooking.bookingDate]?.[v.id];
    if (dayData?.status === 'BOOKED' || dayData?.hasApproved) {
      return {
        state: 'BOOKED' as const,
        detail: dayData?.tripTitle || dayData?.eventName || 'Booked for another trip',
      };
    }
    if (dayData?.status === 'MAINTENANCE') {
      return { state: 'MAINTENANCE' as const, detail: dayData?.reason || 'Garage Maintenance' };
    }
    if (dayData?.status === 'BLOCKED') {
      return { state: 'BLOCKED' as const, detail: dayData?.reason || 'Blocked Date' };
    }
    if (dayData?.status === 'HOLIDAY') {
      return { state: 'HOLIDAY' as const, detail: dayData?.reason || 'Campus Holiday' };
    }
    return { state: 'AVAILABLE' as const, detail: 'Free for this date' };
  };

  const openFreeWhatsAppReminder = (b: Booking) => {
    const isStage2 = b.status === 'PENDING_PRINCIPAL';
    const rawTemplate = isStage2
      ? (settings.principalReminder12hTemplate || DEFAULT_PRINCIPAL_REMINDER_12H_TEMPLATE)
      : (settings.tmReminder24hTemplate || DEFAULT_TM_REMINDER_24H_TEMPLATE);

    const vars: Record<string, string> = {
      bookingId: b.bookingId,
      tripTitle: b.eventName,
      coordinatorName: b.coordinatorName || b.requestedBy,
      departureDate: b.bookingDate,
      departureTime: b.startTime,
      route: `${b.pickupLocation || 'Campus Gate 1'} -> ${b.dropLocation || 'Destination'}`,
      vehicleName: b.vehicle ? `${b.vehicle.name} (${b.vehicle.registrationNo})` : 'Pending Assignment',
      driverInfo: b.assignedDriverName
        ? `${b.assignedDriverName}${b.assignedDriverPhone ? ` (${b.assignedDriverPhone})` : ''}`
        : b.vehicle?.driverName || 'Assigned',
      reviewUrl: `${window.location.origin}/admin/pending?booking=${encodeURIComponent(b.bookingId)}`,
    };

    const filled = rawTemplate.replace(/\{(\w+)\}/g, (m, key) => (vars[key] !== undefined ? vars[key] : m));
    const rawPhone = isStage2 ? (settings.principalPhone || '') : (settings.transportManagerPhone || '');
    const digits = rawPhone.replace(/\D/g, '');
    const cleanPhone = digits.length === 10 ? `91${digits}` : digits;
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(filled)}`
      : `https://wa.me/?text=${encodeURIComponent(filled)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {isPrincipal ? 'Principal Approval Queue' : 'Pending Allocations'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isPrincipal
              ? 'Review assigned vehicles and grant final approval or rejection.'
              : 'Assign an available vehicle & driver, then forward to Principal.'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadPending}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start sm:self-auto"
        >
          Refresh Queue ({pendingBookings.length})
        </button>
      </div>

      {pageError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
          <span className="font-semibold">✕ {pageError}</span>
          <button type="button" onClick={() => setPageError(null)} className="font-bold cursor-pointer">✕</button>
        </div>
      )}

      {dispatchBanner && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="space-y-1">
            <div className="font-bold text-emerald-800 dark:text-emerald-300">
              {dispatchBanner.heading || `✓ ${dispatchBanner.bookingId} Updated`}
            </div>
            <p className="text-[11px]">{dispatchBanner.message}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {dispatchBanner.driverWaUrl && (
              <a
                href={dispatchBanner.driverWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition"
              >
                📲 WhatsApp Driver (Free)
              </a>
            )}
            {dispatchBanner.foodWaUrl && (
              <a
                href={dispatchBanner.foodWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition"
              >
                📲 WhatsApp Mess Manager (Free)
              </a>
            )}
            <button
              type="button"
              onClick={() => setDispatchBanner(null)}
              className="px-2 py-1 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-sm">Loading pending requests...</div>
      ) : pendingBookings.length === 0 ? (
        <div className="p-16 text-center rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <Clock className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="font-bold text-slate-800 dark:text-slate-200">No Pending Requests</h3>
          <p className="text-xs text-slate-500">
            All submitted transport requisitions have been allocated and processed.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {pendingBookings.map((b) => (
            <div
              key={b.id}
              className={`p-6 rounded-3xl border bg-white dark:bg-slate-900 shadow-xs space-y-4 flex flex-col justify-between ${
                focusBookingId && (b.bookingId === focusBookingId || b.id === focusBookingId)
                  ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-2.5">
                {/* Header: Voucher ID, Short Category Tag & Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-blue-600 dark:text-amber-400">
                        {b.bookingId}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 max-w-[200px] truncate" title={b.purpose?.replace(/_/g, ' ') || 'TRIP'}>
                        {b.purpose?.replace(/_/g, ' ') || 'TRIP'}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white leading-snug">
                      {b.eventName}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{b.department?.name || 'Department'}</span>
                      <span>•</span>
                      <span className="font-semibold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        <span>{b.passengerCount || b.participantCount || 1} Pax</span>
                      </span>
                      {!b.vehicle && b.preferredVehicleType && (
                        <>
                          <span>•</span>
                          <span>Pref: {b.preferredVehicleType}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <StatusBadge status={b.status} size="sm" />
                </div>

                {/* Single Clean Trip Details Strip */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-slate-700 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span>
                        {b.bookingDate}
                        {b.endDate && b.endDate !== b.bookingDate ? ` to ${b.endDate}` : ''} • {b.startTime}–{b.endTime}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        <strong>{b.coordinatorName || b.requestedBy}</strong> ({b.contactNumber})
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                    <div className="flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-slate-200">
                      <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span className="truncate">
                        {b.pickupLocation || 'Campus Gate 1'} ➔ <strong>{b.dropLocation || 'Destination'}</strong>
                      </span>
                    </div>
                    {buildTripGoogleMapsUrl(b.googleMapUrl, b.pickupLocation, b.dropLocation) && (
                      <a
                        href={buildTripGoogleMapsUrl(b.googleMapUrl, b.pickupLocation, b.dropLocation)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-[11px] font-bold hover:bg-blue-100 shrink-0 transition"
                        title="Open route in Google Maps"
                      >
                        <span>Map</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  {b.vehicle && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/60 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                      <Bus className="w-3.5 h-3.5 shrink-0" />
                      <span>{formatVehicleDisplay(b.vehicle)}</span>
                      <span>•</span>
                      <span>
                        Driver: {b.assignedDriverName || b.vehicle.driverName || 'Assigned'}
                        {(b.assignedDriverPhone || b.vehicle.driverPhone)
                          ? ` (${b.assignedDriverPhone || b.vehicle.driverPhone})`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* Compact Optional Requisition Tags (Food, Store, Sanction Letter) */}
                {(b.foodRequired && b.foodDetails) || (b.storeRequired && b.storeDetails) || b.attachmentUrl || b.adminNotes ? (
                  <div className="space-y-1.5 text-[11px]">
                    {b.adminNotes && (
                      <div className="flex items-start gap-2 px-3 py-1.5 rounded-lg bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-200">
                        <Mail className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{b.adminNotes}</span>
                      </div>
                    )}
                    <RequisitionFoodStoreSummary
                      foodRequired={b.foodRequired}
                      foodDetails={b.foodDetails}
                      storeRequired={b.storeRequired}
                      storeDetails={b.storeDetails}
                    />
                    {b.attachmentUrl && (
                      <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/70">
                        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
                          <FileText className="w-3.5 h-3.5 text-blue-500" />
                          <span>Sanction Letter Attached</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => openAuthorizedAttachment(b.attachmentUrl!).catch((err) => setPageError(err.message || 'Unable to open document.'))}
                          className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Open ↗
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
                {(() => {
                  const todayIso = new Date().toLocaleDateString('en-CA');
                  const effectiveEnd = b.endDate && b.endDate >= b.bookingDate ? b.endDate : b.bookingDate;
                  const isPast = effectiveEnd < todayIso;

                  if (isPast) {
                    return (
                      <div
                        title="Event date has passed. Historical records are frozen."
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 font-semibold text-xs border border-slate-200 dark:border-slate-700/60 cursor-not-allowed select-none"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Trip Date Passed (Frozen)</span>
                      </div>
                    );
                  }

                  if (isPrincipal) {
                    return (
                      <div className="w-full flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBooking(b);
                            setModalError(null);
                            setAdminNotes(
                              b.adminNotes && !b.adminNotes.trim().startsWith('[Principal Meet/Query]:')
                                ? b.adminNotes
                                : ''
                            );
                            setRejectionModal(true);
                          }}
                          className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 text-rose-600 dark:text-rose-300 font-semibold text-xs transition cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => {
                            setSelectedBooking(b);
                            setModalError(null);
                            setQueryMessage(
                              'Please meet me in my office regarding this vehicle requisition before final approval.'
                            );
                            setQueryRemark('');
                            setPrincipalQueryModal(true);
                          }}
                          className="px-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                          title="Have a doubt or want the applicant to meet you before approving? Send them an email while keeping this booking ready to approve."
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Meet / Email Applicant</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => {
                            setSelectedBooking(b);
                            setModalError(null);
                            setAdminNotes(
                              b.adminNotes && !b.adminNotes.trim().startsWith('[Principal Meet/Query]:')
                                ? b.adminNotes
                                : ''
                            );
                            setPrincipalApprovalModal(true);
                          }}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve &amp; Dispatch PDFs</span>
                        </button>
                      </div>
                    );
                  }

                  if (isExecutive && !isAdmin && !isPrincipal) {
                    return (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-xs border border-slate-200 dark:border-slate-700">
                        <span>👁️ Read-Only COO View ({b.status === 'PENDING_PRINCIPAL' ? 'Awaiting Principal' : 'Awaiting Transport Manager'})</span>
                      </div>
                    );
                  }

                  if (b.status === 'PENDING_PRINCIPAL') {
                    return (
                      <div className="w-full flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                          Awaiting Principal Approval
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openFreeWhatsAppReminder(b)}
                            className="px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                            title="Open 1-click pre-filled English WhatsApp reminder for Principal (Free)"
                          >
                            📲 Remind Principal
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => openAllocationModal(b)}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Change Vehicle
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openFreeWhatsAppReminder(b)}
                        className="px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                        title="Open 1-click pre-filled English WhatsApp reminder (Free)"
                      >
                        📲 WhatsApp Alert
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => openAllocationModal(b)}
                        className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <Bus className="w-3.5 h-3.5" />
                        <span>Assign Vehicle &amp; Forward to Principal</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ================================================================= */}
      {/* TRANSPORT MANAGER VEHICLE & DRIVER ALLOCATION MODAL */}
      {/* ================================================================= */}
      {approvalModal && selectedBooking && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setApprovalModal(false); }}
          className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 max-w-3xl w-full space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="font-mono text-xs font-bold text-blue-600 dark:text-amber-400">
                  {selectedBooking.bookingId}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Stage 1: Check Availability, Assign Vehicle &amp; Forward to Principal
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedBooking.eventName} • <strong>{selectedBooking.bookingDate}</strong> ({selectedBooking.startTime} - {selectedBooking.endTime}) • <strong>{selectedBooking.passengerCount || selectedBooking.participantCount} Passengers</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModal(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
                <span>⚠️ {modalError}</span>
                <button type="button" onClick={() => setModalError(null)} className="font-bold cursor-pointer">✕</button>
              </div>
            )}

            {/* Available Fleet Selection */}
            {(() => {
              const enrichedVehicles = vehicles.map((v) => ({
                vehicle: v,
                statusInfo: getVehicleStatusForSelected(v),
              }));
              const availableCount = enrichedVehicles.filter((x) => x.statusInfo.state === 'AVAILABLE').length;
              const unavailableCount = enrichedVehicles.length - availableCount;
              const categoryMatches = (vType: string, cat: 'ALL' | 'BUS' | 'VAN' | 'CAR' | 'JEEP') => {
                if (cat === 'ALL') return true;
                return (vType || '').toUpperCase() === cat;
              };
              const q = vehicleSearch.trim().toLowerCase();
              const filteredVehicles = enrichedVehicles.filter(({ vehicle: v, statusInfo }) => {
                if (!categoryMatches(v.vehicleType, vehicleTypeFilter)) return false;
                if (availabilityFilter === 'AVAILABLE' && statusInfo.state !== 'AVAILABLE') return false;
                if (availabilityFilter === 'UNAVAILABLE' && statusInfo.state === 'AVAILABLE') return false;
                if (!q) return true;
                return (
                  (v.name || '').toLowerCase().includes(q) ||
                  (v.registrationNo || '').toLowerCase().includes(q) ||
                  (v.vehicleType || '').toLowerCase().includes(q) ||
                  (v.driverName || '').toLowerCase().includes(q)
                );
              });

              const categories: Array<{ id: 'ALL' | 'BUS' | 'VAN' | 'CAR' | 'JEEP'; label: string }> = [
                { id: 'ALL', label: `All (${enrichedVehicles.length})` },
                { id: 'BUS', label: `🚌 Bus (${enrichedVehicles.filter((x) => categoryMatches(x.vehicle.vehicleType, 'BUS')).length})` },
                { id: 'VAN', label: `🚐 Van (${enrichedVehicles.filter((x) => categoryMatches(x.vehicle.vehicleType, 'VAN')).length})` },
                { id: 'CAR', label: `🚗 Car (${enrichedVehicles.filter((x) => categoryMatches(x.vehicle.vehicleType, 'CAR')).length})` },
                { id: 'JEEP', label: `🚙 Jeep (${enrichedVehicles.filter((x) => categoryMatches(x.vehicle.vehicleType, 'JEEP')).length})` },
              ];

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      1. Select Fleet Vehicle for {selectedBooking.bookingDate} *
                    </label>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      {checkingFleet && <span className="text-blue-500 animate-pulse">Checking live fleet schedule...</span>}
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                        Available: {availableCount}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                        Busy / Unavailable: {unavailableCount}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        Total Registered: {enrichedVehicles.length}
                      </span>
                    </div>
                  </div>

                  {/* Search + Availability Status Filter */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={vehicleSearch}
                        onChange={(e) => setVehicleSearch(e.target.value)}
                        placeholder="Search vehicle name, reg no (KA-51...), type, or driver..."
                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-[11px] font-bold shrink-0">
                      <button
                        type="button"
                        onClick={() => setAvailabilityFilter('ALL')}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                          availabilityFilter === 'ALL' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => setAvailabilityFilter('AVAILABLE')}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                          availabilityFilter === 'AVAILABLE' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        Available
                      </button>
                      <button
                        type="button"
                        onClick={() => setAvailabilityFilter('UNAVAILABLE')}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                          availabilityFilter === 'UNAVAILABLE' ? 'bg-rose-600 text-white shadow-2xs' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        Unavailable
                      </button>
                    </div>
                  </div>

                  {/* Category Tabs: All / Bus / Van / Car / Jeep */}
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setVehicleTypeFilter(cat.id)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                          vehicleTypeFilter === cat.id
                            ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {filteredVehicles.length === 0 ? (
                    <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                      No registered vehicles match your current search or category filter.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                      {filteredVehicles.map(({ vehicle: v, statusInfo }) => {
                        const isAvailable = statusInfo.state === 'AVAILABLE';
                        const isSelected = chosenVehicleId === v.id;
                        const paxCount = selectedBooking.passengerCount || selectedBooking.participantCount || 1;
                        const capacityTooSmall = v.capacity < paxCount;

                        return (
                          <button
                            key={v.id}
                            type="button"
                            disabled={!isAvailable}
                            onClick={() => handleSelectVehicleForBooking(v)}
                            className={`p-3.5 rounded-2xl border text-left transition flex flex-col justify-between gap-2 ${
                              !isAvailable
                                ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 opacity-75 cursor-not-allowed'
                                : isSelected
                                ? 'border-emerald-600 ring-2 ring-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/40 cursor-pointer'
                                : 'border-slate-200 dark:border-slate-700 hover:border-blue-400 bg-white dark:bg-slate-800/60 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                {v.vehicleType} • {v.capacity} Seats
                              </span>

                              {isAvailable ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 rounded-full">
                                  {isSelected ? <Check className="w-3 h-3" /> : null}
                                  <span>{isSelected ? 'SELECTED' : 'AVAILABLE'}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-900/50 px-2 py-0.5 rounded-full">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>{statusInfo.state}</span>
                                </span>
                              )}
                            </div>

                            <div>
                              <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">{v.name}</p>
                              <p className="text-[11px] font-mono text-slate-500">{v.registrationNo}</p>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                                Driver: <strong>{v.driverName || 'Unassigned'}</strong> {v.driverPhone ? `(${v.driverPhone})` : ''}
                              </p>
                            </div>

                            {!isAvailable && (
                              <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium truncate">
                                Unavailable: {statusInfo.detail}
                              </p>
                            )}
                            {isAvailable && capacityTooSmall && (
                              <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                ⚠️ Note: {v.capacity} seats &lt; {paxCount} passengers
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Driver Assignment Details */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-500" />
                <span>2. Assign Driver (Live Conflict Check)</span>
              </label>

              {driversList.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Select from Driver Master Roster
                  </label>
                  <select
                    value={assignedDriverId}
                    onChange={(e) => {
                      const dId = e.target.value;
                      setAssignedDriverId(dId);
                      const picked = driversList.find((d) => d.id === dId);
                      if (picked) {
                        setAssignedDriverName(picked.name);
                        setAssignedDriverPhone(picked.phone);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold"
                  >
                    <option value="">-- Custom / Auto from Vehicle --</option>
                    {driversList.map((d) => (
                      <option key={d.id} value={d.id} disabled={d.status !== 'ACTIVE'}>
                        {d.availableForSlot === false
                          ? `⚠️ ${d.name} (${d.conflictReason || d.status})`
                          : `✅ ${d.name} • ${d.phone} (Available)`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Driver Name</label>
                  <input
                    type="text"
                    value={assignedDriverName}
                    onChange={(e) => {
                      setAssignedDriverId('');
                      setAssignedDriverName(e.target.value);
                    }}
                    placeholder="e.g. Ramesh Kumar"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Driver Mobile Number</label>
                  <input
                    type="tel"
                    value={assignedDriverPhone}
                    onChange={(e) => {
                      setAssignedDriverId('');
                      setAssignedDriverPhone(e.target.value);
                    }}
                    placeholder="e.g. 9845023456"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Admin Notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                3. Instructions / Remarks (Optional)
              </label>
              <textarea
                rows={2}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="e.g. Gate pass approved. FASTag active."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>

            {/* Email Dispatch Preview */}
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
              <Mail className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <strong>Stage 1 Forward:</strong> After assigning Vehicle &amp; Driver, this requisition moves to <strong>Awaiting Principal Approval</strong> and notifies ONLY the <strong>Principal</strong> via email to Approve or Reject.
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setApprovalModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading || !chosenVehicleId}
                onClick={handleConfirmAllocation}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{actionLoading ? 'Forwarding...' : 'Assign Vehicle & Forward to Principal'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STAGE 2: PRINCIPAL FINAL APPROVAL MODAL */}
      {/* ================================================================= */}
      {principalApprovalModal && selectedBooking && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setPrincipalApprovalModal(false); }}
          className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 max-w-lg w-full space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="font-mono text-xs font-bold text-indigo-600 dark:text-amber-400">
                  {selectedBooking.bookingId}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Principal Final Approval &amp; Dispatch
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedBooking.eventName} • {selectedBooking.bookingDate} ({selectedBooking.startTime} - {selectedBooking.endTime})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrincipalApprovalModal(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Assigned Vehicle:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {selectedBooking.vehicle?.name} ({selectedBooking.vehicle?.registrationNo})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Assigned Driver:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {selectedBooking.assignedDriverName || selectedBooking.vehicle?.driverName || 'Assigned'}{' '}
                  {selectedBooking.assignedDriverPhone || selectedBooking.vehicle?.driverPhone || ''}
                </span>
              </div>
              {buildTripGoogleMapsUrl(selectedBooking.googleMapUrl, selectedBooking.pickupLocation, selectedBooking.dropLocation) && (
                <div className="flex justify-between items-center pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                  <span className="text-slate-500">Destination Route:</span>
                  <a
                    href={buildTripGoogleMapsUrl(selectedBooking.googleMapUrl, selectedBooking.pickupLocation, selectedBooking.dropLocation)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-blue-700 dark:text-amber-400 hover:underline"
                  >
                    <span>Open in Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            <RequisitionFoodStoreSummary
              foodRequired={selectedBooking.foodRequired}
              foodDetails={selectedBooking.foodDetails}
              storeRequired={selectedBooking.storeRequired}
              storeDetails={selectedBooking.storeDetails}
            />

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Principal Sanction Remarks (Optional)
              </label>
              <textarea
                rows={2}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="e.g. Approved. Follow campus travel protocol."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <Mail className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>Final Approval Dispatch:</strong> Identical Gate Pass PDF + confirmation email goes to{' '}
                <strong>{selectedBooking.coordinatorName || selectedBooking.requestedBy}</strong>,{' '}
                <strong>Transport Manager</strong>, <strong>Principal</strong>, <strong>COO</strong>, and <strong>IQAC</strong>
                {selectedBooking.foodRequired && selectedBooking.foodDetails ? (
                  <>, plus <strong>Food Manager Email + Free WhatsApp</strong></>
                ) : null}
                {selectedBooking.storeRequired && selectedBooking.storeDetails ? (
                  <>, plus <strong>Store Manager PDF Copy</strong></>
                ) : null}
                .
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPrincipalApprovalModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handlePrincipalApprove}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{actionLoading ? 'Approving...' : 'Approve & Dispatch Gate Passes'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PRINCIPAL MEET / CLARIFICATION EMAIL MODAL (BOOKING STAYS PENDING) */}
      {/* ================================================================= */}
      {principalQueryModal && selectedBooking && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setPrincipalQueryModal(false); }}
          className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 max-w-lg w-full space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="font-mono text-xs font-bold text-blue-600 dark:text-amber-400">
                  {selectedBooking.bookingId}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Ask Doubt / Call Applicant to Meet
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Email goes directly to <strong>{selectedBooking.coordinatorName || selectedBooking.requestedBy}</strong> ({selectedBooking.email}). Booking stays <strong>Pending Principal Approval</strong> so you can approve after meeting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrincipalQueryModal(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                {modalError}
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Quick Templates (Click to Fill):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Please meet me in my office regarding this vehicle requisition before final approval.',
                  'Please clarify the passenger count and destination schedule for this trip.',
                  'Please bring the HOD signed approval letter and meet me before departure approval.',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQueryMessage(preset)}
                    className="text-[11px] px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition text-left cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Message to Applicant (Sent via Email)
              </label>
              <textarea
                rows={3}
                value={queryMessage}
                onChange={(e) => setQueryMessage(e.target.value)}
                placeholder="Write what you want to ask or tell the applicant..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Additional Remark (Optional)
              </label>
              <textarea
                rows={2}
                value={queryRemark}
                onChange={(e) => setQueryRemark(e.target.value)}
                placeholder="Optional note or meeting time/room (you can leave this blank)..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPrincipalQueryModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleSendPrincipalQuery}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Mail className="w-4 h-4" />
                <span>{actionLoading ? 'Sending Email...' : 'Send Email to Applicant'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* REJECT MODAL (SENDBACK ONLY TO REQUESTER WITH OPTIONAL REMARK) */}
      {/* ================================================================= */}
      {rejectionModal && selectedBooking && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setRejectionModal(false); }}
          className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 max-w-md w-full space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">
              Reject Booking {selectedBooking.bookingId}
            </h3>
            <p className="text-xs text-slate-500">
              Optionally add a remark/reason for declining this request. Only the requester ({selectedBooking.email}) will receive the rejection notification email.
            </p>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                {modalError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Remark / Rejection Reason (Optional)
              </label>
              <textarea
                rows={3}
                placeholder="Optional: e.g. No buses available on selected date due to VTU exam duty..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectionModal(false)}
                className="px-4 py-2 rounded-xl border text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleReject}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {actionLoading ? 'Rejecting...' : 'Confirm Rejection & Email Requester'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
