import React, { useState, useEffect } from 'react';
import { apiRequest } from '../../services/api';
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
  Utensils,
  X,
  AlertTriangle,
  Check,
  Mail,
} from 'lucide-react';

export const AdminPendingPage: React.FC = () => {
  const [pendingBookings, setPendingBookings] = useState<Booking[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  // Selected booking for Allocation & Approval modal OR Rejection modal
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [approvalModal, setApprovalModal] = useState(false);
  const [rejectionModal, setRejectionModal] = useState(false);

  // Allocation & Approval Modal States
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, Record<string, AvailabilityDayInfo>>>({});
  const [driversList, setDriversList] = useState<Driver[]>([]);
  const [checkingFleet, setCheckingFleet] = useState(false);
  const [chosenVehicleId, setChosenVehicleId] = useState<string>('');
  const [assignedDriverId, setAssignedDriverId] = useState<string>('');
  const [assignedDriverName, setAssignedDriverName] = useState<string>('');
  const [assignedDriverPhone, setAssignedDriverPhone] = useState<string>('');
  const [adminNotes, setAdminNotes] = useState('');

  // Rejection state
  const [rejectionReason, setRejectionReason] = useState('');

  useEffect(() => {
    loadPending();
  }, []);

  const loadPending = async () => {
    try {
      setLoading(true);
      const [bookingsRes, vehiclesRes] = await Promise.all([
        apiRequest<Booking[]>('/bookings?status=PENDING'),
        apiRequest<Vehicle[]>('/vehicles'),
      ]);
      setPendingBookings(bookingsRes);
      setVehicles(vehiclesRes.filter((v) => v.status === 'ACTIVE'));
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

  const handleConfirmApproval = async () => {
    if (!selectedBooking) return;
    if (!chosenVehicleId) {
      alert('Please select an available vehicle before approving.');
      return;
    }

    try {
      setActionLoading(true);
      const res = await apiRequest<{ message?: string }>(`/bookings/${selectedBooking.id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({
          vehicleId: chosenVehicleId,
          assignedDriverId: assignedDriverId || undefined,
          assignedDriverName: assignedDriverName.trim(),
          assignedDriverPhone: assignedDriverPhone.trim(),
          adminNotes: adminNotes.trim(),
        }),
      });
      alert(res.message || 'Booking approved and copies sent!');
      setApprovalModal(false);
      setSelectedBooking(null);
      setChosenVehicleId('');
      setAssignedDriverId('');
      setAssignedDriverName('');
      setAssignedDriverPhone('');
      setAdminNotes('');
      loadPending();
    } catch (err: any) {
      alert(err.message || 'Approval failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedBooking) return;
    try {
      setActionLoading(true);
      await apiRequest(`/bookings/${selectedBooking.id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ rejectionReason, adminNotes }),
      });
      alert('Booking rejected. Rejection reason email has been sent to the requester.');
      setRejectionModal(false);
      setSelectedBooking(null);
      setRejectionReason('');
      loadPending();
    } catch (err: any) {
      alert(err.message || 'Rejection failed.');
    } finally {
      setActionLoading(false);
    }
  };

  // Compute live vehicle status for the selected booking's date
  const getVehicleStatusForSelected = (v: Vehicle) => {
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            Pending Requisitions &amp; Fleet Allocation Desk
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Inspect passenger headcount, route &amp; optional Mess requirements, then assign an available vehicle &amp; driver to approve.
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
              className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-black text-blue-600 dark:text-amber-400">
                      {b.bookingId}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {b.purpose?.replace(/_/g, ' ') || 'TRIP'}
                    </span>
                  </div>
                  <StatusBadge status={b.status} size="sm" />
                </div>

                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white leading-snug">
                    {b.eventName}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      {b.vehicle?.name || b.hall?.name || `⏳ Needs Assignment (${b.preferredVehicleType || 'Any Vehicle'})`}
                    </span>
                    <span>•</span>
                    <span>{b.department?.name || 'Department'}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[11px]">Requested Date(s)</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {b.bookingDate}
                      {b.endDate && b.endDate !== b.bookingDate && (
                        <span className="block text-[10px] text-blue-600 dark:text-blue-400 font-bold">
                          to {b.endDate} (Multi-Day)
                        </span>
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Schedule Window</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {b.startTime} - {b.endTime}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Coordinator</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {b.coordinatorName || b.requestedBy}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Contact Mobile</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {b.contactNumber}
                    </span>
                  </div>
                </div>

                {/* Route Corridor */}
                <div className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                  <MapPin className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  <span>
                    {b.pickupLocation || 'Campus Gate 1'} ➔ <strong>{b.dropLocation || 'Destination'}</strong>
                  </span>
                </div>

                {/* Passengers & Preferences */}
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-bold">
                    <Users className="w-3.5 h-3.5" />
                    <span>{b.passengerCount || b.participantCount || 1} Passengers</span>
                  </span>
                  {b.preferredVehicleType && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                      <Bus className="w-3.5 h-3.5" />
                      <span>Preference: {b.preferredVehicleType}</span>
                    </span>
                  )}
                </div>

                {/* Food / Mess Requirement Box (If filled) */}
                {b.foodRequired && b.foodDetails && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
                    <div className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                      <Utensils className="w-3.5 h-3.5" />
                      <span>Food / Mess Catering Requested (Copy goes to Mess Manager on Approval):</span>
                    </div>
                    <p className="whitespace-pre-wrap text-[11px]">{b.foodDetails}</p>
                  </div>
                )}

                {b.attachmentUrl && (
                  <div className="p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 text-xs flex items-center justify-between">
                    <span className="font-medium text-blue-900 dark:text-blue-200 text-[11px]">
                      📄 Attached Sanction Letter
                    </span>
                    <a
                      href={b.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-blue-600 dark:text-blue-400 hover:underline text-[11px]"
                    >
                      Open Document ↗
                    </a>
                  </div>
                )}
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

                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBooking(b);
                          setRejectionModal(true);
                        }}
                        className="px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 text-rose-600 font-semibold text-xs transition cursor-pointer"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => openAllocationModal(b)}
                        className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <Bus className="w-3.5 h-3.5" />
                        <span>Assign Vehicle &amp; Approve</span>
                      </button>
                    </>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 max-w-3xl w-full space-y-5 my-8">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="font-mono text-xs font-bold text-blue-600 dark:text-amber-400">
                  {selectedBooking.bookingId}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Check Availability, Assign Vehicle &amp; Approve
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

            {/* Available Fleet Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  1. Select Available Vehicle for {selectedBooking.bookingDate} *
                </label>
                {checkingFleet && <span className="text-[11px] text-blue-500 animate-pulse">Checking live fleet schedule...</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                {vehicles.map((v) => {
                  const statusInfo = getVehicleStatusForSelected(v);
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
                          ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 opacity-60 cursor-not-allowed'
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
                          Busy: {statusInfo.detail}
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
            </div>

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
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <Mail className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>On Approval:</strong> Confirmation &amp; PDF Gate Pass will automatically be emailed to{' '}
                <strong>{selectedBooking.coordinatorName || selectedBooking.requestedBy}</strong>,{' '}
                <strong>Principal</strong>
                {selectedBooking.foodRequired && selectedBooking.foodDetails ? (
                  <>
                    , and <strong>Mess Manager</strong> (🍽️ catering slip included)
                  </>
                ) : null}
                . Driver will receive WhatsApp/SMS trip slip.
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
                onClick={handleConfirmApproval}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{actionLoading ? 'Approving...' : 'Confirm Vehicle, Driver & Approve'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* REJECT MODAL (SENDBACK ONLY TO REQUESTER WITH REASON) */}
      {/* ================================================================= */}
      {rejectionModal && selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 max-w-md w-full space-y-4">
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">
              Reject Booking {selectedBooking.bookingId}
            </h3>
            <p className="text-xs text-slate-500">
              Provide a clear reason for declining this request. Only the requester ({selectedBooking.email}) will receive the rejection reason email.
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Reason for Rejection *
              </label>
              <textarea
                rows={3}
                required
                placeholder="e.g. No buses available on selected date due to VTU exam duty..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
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
                disabled={actionLoading || !rejectionReason.trim()}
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
