import React, { useState, useEffect } from 'react';
import { apiRequest } from '../services/api';
import { Booking } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { downloadOfficialBookingPdf, openAuthorizedAttachment } from '../utils/bookingPdfDownload';
import { RequisitionFoodStoreSummary } from '../components/RequisitionFoodStoreSummary';
import { useToast } from '../contexts/ToastContext';
import {
  Calendar,
  Clock,
  Car,
  Bus,
  FileText,
  XCircle,
  Plus,
  Download,
  AlertTriangle,
  ShieldCheck,
  MapPin,
  Users,
  Compass,
  ExternalLink,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { buildTripGoogleMapsUrl } from '../utils/mapLink';

export const MyBookingsPage: React.FC = () => {
  const { toast, confirmAction } = useToast();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    loadMyBookings();
  }, []);

  const loadMyBookings = async () => {
    try {
      setLoading(true);
      const data = await apiRequest<Booking[]>('/bookings/my-bookings');
      setBookings(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async (id: string) => {
    const confirmed = await confirmAction({
      title: 'Cancel Vehicle Requisition',
      message: 'Cancel this request and release the vehicle slot?',
      confirmText: 'Yes, Cancel',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await apiRequest(`/bookings/${id}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: 'Cancelled by requester' }),
      });
      toast.success('Requisition cancelled.');
      loadMyBookings();
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel requisition');
    }
  };

  const downloadGatePassPdf = async () => {
    if (!selectedBooking) return;
    try {
      setDownloadingPdf(true);
      await downloadOfficialBookingPdf(selectedBooking);
      const nextCount = (selectedBooking.pdfDownloadCount || 0) + 1;
      setSelectedBooking((prev) => (prev ? { ...prev, pdfDownloadCount: nextCount } : prev));
      setBookings((prev) =>
        prev.map((b) => (b.id === selectedBooking.id ? { ...b, pdfDownloadCount: nextCount } : b))
      );
      toast.success('Official Gate Pass / Trip Sheet PDF downloaded.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to download Gate Pass PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
            <Car className="w-3.5 h-3.5" />
            <span>Transport Logistics Portal</span>
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            My Trips &amp; Gate Passes
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            View booking status, assigned driver details, and download Gate Pass PDFs.
          </p>
        </div>

        <Link
          to="/book"
          className="px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 text-white font-bold text-xs shadow-md transition flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Booking</span>
        </Link>
      </div>

      {loading ? (
        <div className="p-12 text-center text-slate-500 text-sm">
          Loading your vehicle requisitions...
        </div>
      ) : bookings.length === 0 ? (
        <div className="p-12 rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3">
          <Car className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-700 dark:text-slate-300">
            No Vehicle Requisitions Found
          </h3>
          <p className="text-xs text-slate-500">
            You have not submitted any vehicle booking requests yet.
          </p>
          <Link
            to="/book"
            className="inline-block px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:text-slate-950 text-white font-semibold text-xs mt-2"
          >
            Submit Requisition
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Requisitions List */}
          <div className="lg:col-span-7 space-y-4 lg:max-h-[calc(100vh-200px)] lg:overflow-y-auto lg:pr-2">
            {bookings.map((b) => (
              <div
                key={b.id}
                onClick={() => setSelectedBooking(b)}
                className={`p-6 rounded-3xl border transition cursor-pointer ${
                  selectedBooking?.id === b.id
                    ? 'border-blue-600 dark:border-amber-400 bg-blue-50/30 dark:bg-blue-950/20 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <span className="font-mono text-xs font-black text-blue-600 dark:text-amber-400">
                      {b.bookingId}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                      {b.tripTitle || b.eventName || 'Institutional Fleet Requisition'}
                    </h3>
                  </div>
                  <StatusBadge status={b.status} size="sm" />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs text-slate-600 dark:text-slate-300 py-3">
                  <div className="flex items-center gap-1.5">
                    <Car className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="truncate">
                      {b.vehicle?.name || b.hall?.name || (b.preferredVehicleType && b.preferredVehicleType !== 'ANY' ? `Pending (${b.preferredVehicleType} Req.)` : 'Pending Manager Allocation')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{b.startDate || b.bookingDate}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    <span>{b.departureTime || b.startTime} - {b.returnTime || b.endTime}</span>
                  </div>
                  <div className="flex items-center gap-1.5 sm:col-span-2">
                    <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span className="truncate">Drop: {b.dropLocation || 'Campus Gate 1'}</span>
                    {(() => {
                      const mapHref = buildTripGoogleMapsUrl(
                        b.googleMapUrl,
                        b.pickupLocation,
                        b.dropLocation
                      );
                      return mapHref ? (
                        <a
                          href={mapHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 shrink-0"
                        >
                          Map
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : null;
                    })()}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{b.passengerCount || b.participantCount || 1} Passengers</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-[11px] text-slate-400">
                    Coordinator: {b.coordinatorName || b.requestedBy}
                  </span>
                  {b.status === 'PENDING' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCancel(b.id);
                      }}
                      className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Cancel Request
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Selected Booking Gate Pass & Details */}
          <div className="lg:col-span-5">
            {selectedBooking ? (
              <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-24 lg:max-h-[calc(100vh-140px)] overflow-y-auto space-y-6 shadow-md">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Transport Gate Pass
                  </span>
                  <StatusBadge status={selectedBooking.status} size="sm" />
                </div>

                <div className="text-center space-y-2">
                  <div className="inline-block p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
                    <QRCodeSVG
                      value={`PASS:${selectedBooking.bookingId}|VEHICLE:${selectedBooking.vehicle?.registrationNo || 'PENDING_ASSIGNMENT'}|DRIVER:${selectedBooking.assignedDriverName || 'PENDING'}|STATUS:${selectedBooking.status}`}
                      size={140}
                      level="M"
                    />
                  </div>
                  <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                    {selectedBooking.bookingId}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Present this QR code to Security at Campus Gate 1 for vehicle dispatch clearance.
                  </p>
                </div>

                <div className="space-y-2 text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Assigned Driver:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {selectedBooking.assignedDriverName || selectedBooking.vehicle?.driverName || 'Will be assigned'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Driver Phone:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {selectedBooking.assignedDriverPhone || selectedBooking.vehicle?.driverPhone || 'N/A'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Assigned Vehicle:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                      {selectedBooking.vehicle?.name || 'Pending Manager Allocation'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Registration No:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      {selectedBooking.vehicle?.registrationNo || 'TBA'}
                    </span>
                  </div>
                  <RequisitionFoodStoreSummary
                    foodRequired={selectedBooking.foodRequired}
                    foodDetails={selectedBooking.foodDetails}
                    storeRequired={selectedBooking.storeRequired}
                    storeDetails={selectedBooking.storeDetails}
                  />
                  {selectedBooking.rejectionReason && selectedBooking.status === 'REJECTED' && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-[11px] mt-2">
                      <span className="font-bold block">⚠️ Rejection Reason:</span>
                      <span>{selectedBooking.rejectionReason}</span>
                    </div>
                  )}
                  {selectedBooking.adminNotes && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 text-[11px] mt-2">
                      <span className="font-bold block">Transport Admin Note:</span>
                      <span>{selectedBooking.adminNotes}</span>
                    </div>
                  )}
                </div>

                <div className="pt-2 space-y-2">
                  {selectedBooking.attachmentUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        openAuthorizedAttachment(selectedBooking.attachmentUrl!).catch((err: any) =>
                          toast.error(err?.message || 'Unable to open sanction letter')
                        )
                      }
                      className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-amber-500" />
                      <span>View Attached Sanction Document</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </button>
                  )}
                  <button
                    onClick={downloadGatePassPdf}
                    disabled={downloadingPdf}
                    className="w-full py-3 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{downloadingPdf ? 'Generating PDF...' : 'Download Gate Pass & Trip Sheet'}</span>
                  </button>
                  <Link
                    to={`/track-status?booking=${encodeURIComponent(selectedBooking.bookingId)}`}
                    className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs transition flex items-center justify-center gap-2"
                  >
                    <span>View Live Stage-by-Stage Tracker ➔</span>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-400">
                Select a trip requisition from the list to preview the Security Gate Pass and driver voucher.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
