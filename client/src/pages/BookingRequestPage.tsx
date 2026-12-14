import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Car,
  CheckCircle2,
  AlertCircle,
  Send,
  ShieldCheck,
  MapPin,
  Compass,
  FileUp,
  Utensils,
  ExternalLink,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { apiRequest, getAuthToken } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import {
  useSettings,
  parseBookingTerms,
  parseFoodMenuCatalog,
  parseStoreItemsCatalog,
  isCatalogItemSelected,
  toggleCatalogItem,
} from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { Department } from '../types';
import { validatePortalEmail } from '../utils/emailValidation';
import { buildTripGoogleMapsUrl } from '../utils/mapLink';

export const BookingRequestPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings } = useSettings();
  const { toast } = useToast();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successBookingId, setSuccessBookingId] = useState<string | null>(null);

  // Field display labels for missing requirements banner
  const FIELD_LABELS: Record<string, string> = {
    pickupLocation: 'Pickup Location',
    dropLocation: 'Destination / Drop Location',
    tripTitle: 'Trip Title / Purpose',
    tripPurpose: 'Purpose Category',
    customPurpose: 'Custom Purpose Category',
    departmentId: 'Hosting Department',
    startDate: 'Trip Departure Date',
    endDate: 'Return Date',
    departureTime: 'Departure Time',
    returnTime: 'Expected Return Time',
    vehicleId: 'Vehicle Selection',
    coordinatorName: 'Coordinator Name',
    coordinatorPhone: 'Coordinator Mobile Number',
    email: 'Notification Email',
    acceptedTerms: 'Institutional Undertaking',
  };

  const clearFieldError = (fieldName: string) => {
    setFieldErrors((prev) => {
      if (!prev[fieldName]) return prev;
      const next = { ...prev };
      delete next[fieldName];
      return next;
    });
  };

  const getInputClass = (fieldName: string, extraClasses = 'px-4') => {
    const isInvalid = !!fieldErrors[fieldName];
    return `w-full ${extraClasses} py-2.5 rounded-xl text-xs font-medium outline-hidden transition ${
      isInvalid
        ? 'border border-amber-500/80 ring-2 ring-amber-500/20 bg-amber-50/50 dark:bg-amber-950/20 text-slate-900 dark:text-white placeholder:text-slate-400'
        : 'border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500'
    }`;
  };

  const scrollToField = (fieldKey: string) => {
    const el = document.getElementById(`field-${fieldKey}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement
      ) {
        el.focus();
      }
    }
  };

  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const initialDateParam = searchParams.get('date');
  const safeInitialDate = initialDateParam && initialDateParam >= todayIso ? initialDateParam : todayIso;

  const initialPickup = searchParams.get('pickup') || 'Sri Sairam College Campus Main Gate 1';
  const initialDrop = searchParams.get('drop') || searchParams.get('destination') || '';
  const initialTitle = searchParams.get('title') || searchParams.get('tripTitle') || '';
  const initialDepTime = searchParams.get('departureTime') || searchParams.get('time') || '08:30';
  const initialKm = searchParams.get('distance') || searchParams.get('km');
  const initialPax = searchParams.get('passengers');

  // Step 1: Trip Route & Logistics Form State
  const [pickupLocation, setPickupLocation] = useState<string>(initialPickup);
  const [dropLocation, setDropLocation] = useState<string>(initialDrop);
  const [googleMapUrl, setGoogleMapUrl] = useState<string>('');
  const [tripTitle, setTripTitle] = useState<string>(initialTitle);
  const [tripPurpose, setTripPurpose] = useState<string>('INDUSTRIAL_VISIT');
  const [customPurpose, setCustomPurpose] = useState<string>('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [passengerCount, setPassengerCount] = useState<number>(initialPax ? (parseInt(initialPax, 10) || 15) : 15);
  const [estimatedKilometers, setEstimatedKilometers] = useState<number | ''>(initialKm ? (parseInt(initialKm, 10) || 60) : 60);
  const [tollPaymentRequired, setTollPaymentRequired] = useState<boolean>(true);

  // Schedule State
  const [startDate, setStartDate] = useState<string>(safeInitialDate);
  const [isMultiDay, setIsMultiDay] = useState<boolean>(false);
  const [endDate, setEndDate] = useState<string>('');
  const [departureTime, setDepartureTime] = useState<string>(initialDepTime);
  const [returnTime, setReturnTime] = useState<string>('17:30');

  // Optional Food / Mess Arrangement State
  const [foodRequired, setFoodRequired] = useState<boolean>(false);
  const [foodDetails, setFoodDetails] = useState<string>('');
  const [activeMealFilter, setActiveMealFilter] = useState<'ALL' | 'morning' | 'lunch' | 'dinner'>('ALL');
  const [storeRequired, setStoreRequired] = useState<boolean>(false);
  const [storeDetails, setStoreDetails] = useState<string>('');

  // Step 2: Traveling Faculty Coordinator
  const [coordinatorName, setCoordinatorName] = useState<string>(user?.name || '');
  const [coordinatorPhone, setCoordinatorPhone] = useState<string>(user?.phone || '');
  const [email, setEmail] = useState<string>(user?.email || '');

  // Step 4: Special Requirements & Attachments
  const [specialRequirements, setSpecialRequirements] = useState<string[]>(['FASTag / Toll Pass Required']);
  const [attachmentUrl, setAttachmentUrl] = useState<string>('');
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');
  const [acceptedTerms, setAcceptedTerms] = useState<boolean>(false);

  // Common Institutional Destination Hubs
  const COMMON_DESTINATIONS = [
    'ISRO Satellite Centre, Bengaluru',
    'Kempegowda International Airport (BLR) T2',
    'HAL Aerospace Heritage Centre',
    'Electronic City IT Park, Phase 1',
    'VTU Regional Centre, Nagarbhavi',
    'Bengaluru City Railway Station (SBC)',
  ];

  const loadFormData = async () => {
    try {
      setLoading(true);
      const deptsData = await apiRequest<Department[]>('/users/departments');
      setDepartments(deptsData);

      const targetPaxParam = searchParams.get('passengers');
      const targetPickup = searchParams.get('pickup');
      const targetDrop = searchParams.get('drop') || searchParams.get('destination');
      const targetTitle = searchParams.get('title') || searchParams.get('tripTitle');
      const targetTime = searchParams.get('departureTime') || searchParams.get('time');
      const targetKm = searchParams.get('distance') || searchParams.get('km');

      if (targetPickup) setPickupLocation(targetPickup);
      if (targetDrop) setDropLocation(targetDrop);
      if (targetTitle) setTripTitle(targetTitle);
      if (targetTime) setDepartureTime(targetTime);
      if (targetKm) {
        const kmNum = parseInt(targetKm, 10);
        if (!isNaN(kmNum)) setEstimatedKilometers(kmNum);
      }
      if (targetPaxParam) {
        const paxNum = parseInt(targetPaxParam, 10);
        if (!isNaN(paxNum) && paxNum > 0) setPassengerCount(paxNum);
      }

      const defaultDept = user?.departmentId || (deptsData.length > 0 ? deptsData[0].id : '');
      setDepartmentId(defaultDept);

      if (user?.name && !coordinatorName) setCoordinatorName(user.name);
      if (user?.phone && !coordinatorPhone) setCoordinatorPhone(user.phone);
      if (user?.email && !email) setEmail(user.email);
    } catch (err: any) {
      setError(err.message || 'Failed to load fleet form data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFormData();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error('File size exceeds maximum 10MB limit.');
      return;
    }

    try {
      setUploadingFile(true);
      const formData = new FormData();
      formData.append('file', file);

      const token = getAuthToken();
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');

      setAttachmentUrl(data.url);
      setUploadedFileName(data.originalName || file.name);
    } catch (err: any) {
      toast.error(err.message || 'Failed to upload sanction document.');
    } finally {
      setUploadingFile(false);
    }
  };

  const toggleReq = (reqLabel: string) => {
    setSpecialRequirements((prev) =>
      prev.includes(reqLabel) ? prev.filter((r) => r !== reqLabel) : [...prev, reqLabel]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validationErrors: Record<string, string> = {};

    if (!pickupLocation.trim()) {
      validationErrors.pickupLocation = 'Pickup location / Starting bay is required.';
    }
    if (!dropLocation.trim()) {
      validationErrors.dropLocation = 'Destination address / Drop location is required.';
    }
    if (!tripTitle.trim()) {
      validationErrors.tripTitle = 'Trip title / Academic purpose is required.';
    }
    if (!tripPurpose.trim()) {
      validationErrors.tripPurpose = 'Trip purpose category is required.';
    }
    if (tripPurpose === 'OTHER' && !customPurpose.trim()) {
      validationErrors.customPurpose = 'Please specify your custom trip purpose category.';
    }
    if (!departmentId) {
      validationErrors.departmentId = 'Hosting department is required.';
    }
    if (!startDate) {
      validationErrors.startDate = 'Trip departure date is required.';
    }
    if (isMultiDay && !endDate) {
      validationErrors.endDate = 'Return date is required for multi-day trips.';
    }
    if (!departureTime) {
      validationErrors.departureTime = 'Departure time is required.';
    }
    if (!returnTime) {
      validationErrors.returnTime = 'Expected return time is required.';
    }

    if (!coordinatorName.trim()) {
      validationErrors.coordinatorName = 'Coordinator faculty name is required.';
    }
    const cleanPhone = coordinatorPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      validationErrors.coordinatorPhone = 'Please enter a valid 10-digit coordinator mobile phone number.';
    }
    const emailCheck = validatePortalEmail(email, true);
    if (emailCheck.state === 'invalid') {
      validationErrors.email = emailCheck.hint;
    }
    if (!acceptedTerms) {
      validationErrors.acceptedTerms = 'You must accept the institutional transport regulations to submit.';
    }

    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      const count = Object.keys(validationErrors).length;
      setError(`Please complete all ${count} required field${count > 1 ? 's' : ''} highlighted in red below.`);

      const firstKey = Object.keys(validationErrors)[0];
      scrollToField(firstKey);
      return;
    }

    setFieldErrors({});

    try {
      setSubmitting(true);
      const hasFoodText = Boolean(foodRequired && foodDetails.trim());
      const hasStoreText = Boolean(storeRequired && storeDetails.trim());
      const finalPurpose = tripPurpose === 'OTHER' ? customPurpose.trim() : tripPurpose;
      const payload = {
        preferredVehicleType: 'ANY',
        tripTitle: tripTitle.trim(),
        eventName: tripTitle.trim(),
        tripPurpose: finalPurpose,
        purpose: finalPurpose,
        pickupLocation: pickupLocation.trim(),
        dropLocation: dropLocation.trim(),
        googleMapUrl: googleMapUrl.trim() || null,
        departmentId: departmentId || null,
        startDate,
        bookingDate: startDate,
        endDate: isMultiDay && endDate ? endDate : null,
        departureTime,
        startTime: departureTime,
        returnTime,
        endTime: returnTime,
        passengerCount: Number(passengerCount) || 1,
        participantCount: Number(passengerCount) || 1,
        estimatedKilometers: Number(estimatedKilometers) || 0,
        tollPaymentRequired,
        foodRequired: hasFoodText,
        foodDetails: hasFoodText ? foodDetails.trim() : null,
        storeRequired: hasStoreText,
        storeDetails: hasStoreText ? storeDetails.trim() : null,
        coordinatorName: coordinatorName.trim(),
        coordinatorPhone: coordinatorPhone.trim(),
        contactNumber: coordinatorPhone.trim(),
        phone: coordinatorPhone.trim(),
        email: email.trim(),
        specialRequirements,
        attachmentUrl: attachmentUrl || null,
        additionalNotes: additionalNotes.trim() || null,
      };

      const res = await apiRequest<{ booking: any; bookingId?: string }>('/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const confirmedId = res.bookingId || res.booking?.bookingId;
      setSuccessBookingId(confirmedId);

      confetti({
        particleCount: 120,
        spread: 70,
        origin: { y: 0.6 },
      });
    } catch (err: any) {
      if (err.fieldErrors && typeof err.fieldErrors === 'object') {
        setFieldErrors(err.fieldErrors);
        const firstKey = Object.keys(err.fieldErrors)[0];
        scrollToField(firstKey);
      }
      setError(err.message || 'Failed to submit transport requisition.');
    } finally {
      setSubmitting(false);
    }
  };

  if (successBookingId) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
          <CheckCircle2 className="w-10 h-10" />
        </div>
        <div className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
            Requisition Submitted Successfully
          </span>
          <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">
            Vehicle Booking Registered
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Your requisition has been forwarded to the <strong>Transport Manager</strong> for vehicle &amp; driver assignment.
          </p>
        </div>

        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg space-y-3">
          <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block">
            Official Requisition Voucher ID
          </span>
          <span className="font-mono text-2xl font-black text-blue-600 dark:text-amber-400 block">
            {successBookingId}
          </span>
          <p className="text-xs text-slate-500">
            Route: <strong>{pickupLocation}</strong> ➔ <strong>{dropLocation}</strong> on <strong>{startDate}</strong>.
            Stage 1: <strong>Transport Manager</strong> assigns vehicle &amp; driver, then forwards to <strong>Principal</strong>. Upon Principal approval, Gate Pass PDFs go to you, Transport Manager, Principal, COO, and IQAC{foodRequired && foodDetails.trim() ? ', plus SMS to Food Manager' : ''}{storeRequired && storeDetails.trim() ? ', plus Store copy' : ''}.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-3 pt-4">
          <button
            onClick={() => navigate(`/track-status?booking=${encodeURIComponent(successBookingId)}`)}
            className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md transition"
          >
            Track Live Approval Status
          </button>
          <button
            onClick={() => navigate('/user/bookings')}
            className="px-6 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white font-bold text-xs transition"
          >
            My Vehicle Requisitions
          </button>
          <button
            onClick={() => {
              setSuccessBookingId(null);
              setTripTitle('');
              setDropLocation('');
              setFoodRequired(false);
              setFoodDetails('');
              setStoreRequired(false);
              setStoreDetails('');
            }}
            className="px-6 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white font-bold text-xs transition"
          >
            Submit Another Requisition
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
          <img
            src="/images/sairam-seal.png"
            alt="Sri Sairam College Seal"
            className="w-6 h-6 rounded-full bg-white p-0.5 border border-slate-200 dark:border-slate-700 object-contain shadow-xs"
          />
          <Car className="w-3.5 h-3.5" />
          <span>Institutional Mobility &amp; Charter Portal</span>
        </div>
        <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
          Book Campus Vehicle
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Enter trip route, date, and passenger count to check live vehicle availability.
        </p>
      </div>

      {error && (
        <div className="p-5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-300/80 dark:border-amber-700/60 shadow-md space-y-3 animate-fadeIn">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100">
                  Missing Required Information
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  {error}
                </p>
              </div>
            </div>
            {Object.keys(fieldErrors).length > 0 && (
              <button
                type="button"
                onClick={() => scrollToField(Object.keys(fieldErrors)[0])}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold shadow-xs transition shrink-0 cursor-pointer"
              >
                Go to Missing Field ↓
              </button>
            )}
          </div>

          {Object.keys(fieldErrors).length > 0 && (
            <div className="pt-2 border-t border-amber-200 dark:border-amber-800/50 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 mr-1">
                Please complete:
              </span>
              {Object.keys(fieldErrors).map((fKey) => (
                <button
                  key={fKey}
                  type="button"
                  onClick={() => scrollToField(fKey)}
                  className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/70 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition flex items-center gap-1 cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  <span>{FIELD_LABELS[fKey] || fKey}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        {/* ======================================================== */}
        {/* STEP 1: Route Corridor & Travel Schedule */}
        {/* ======================================================== */}
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs flex items-center justify-center font-bold">
                1
              </span>
              <span>Trip Route &amp; Travel Schedule (Where to Where)</span>
            </h2>
            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              Live Fleet Checker Active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Pickup Location */}
            <div id="field-pickupLocation">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                From: Pickup Point / Starting Bay *
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-amber-500 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={pickupLocation}
                  onChange={(e) => {
                    setPickupLocation(e.target.value);
                    clearFieldError('pickupLocation');
                  }}
                  placeholder="e.g. Sri Sairam College Campus Main Gate 1"
                  className={getInputClass('pickupLocation', 'pl-10 pr-4')}
                />
              </div>
              {fieldErrors.pickupLocation && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.pickupLocation}</span>
                </p>
              )}
            </div>

            {/* Drop Location */}
            <div id="field-dropLocation">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                To: Destination Address / Drop Location *
              </label>
              <div className="relative">
                <Compass className="w-4 h-4 text-emerald-500 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={dropLocation}
                  onChange={(e) => {
                    setDropLocation(e.target.value);
                    clearFieldError('dropLocation');
                  }}
                  placeholder="e.g. ISRO Satellite Centre, Old Airport Road, Bengaluru"
                  className={getInputClass('dropLocation', 'pl-10 pr-4')}
                />
              </div>
              {fieldErrors.dropLocation && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.dropLocation}</span>
                </p>
              )}
            </div>

            {/* Quick Common Destinations */}
            <div className="sm:col-span-2 space-y-1">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Quick Destination Suggestions:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_DESTINATIONS.map((dest) => (
                  <button
                    key={dest}
                    type="button"
                    onClick={() => {
                      setDropLocation(dest);
                      clearFieldError('dropLocation');
                    }}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition font-medium cursor-pointer ${
                      dropLocation.toLowerCase() === dest.toLowerCase()
                        ? 'bg-emerald-500 text-white border-emerald-600 font-bold shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {dest}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Google Maps Link (So Approvers / Judges Can Inspect Exact Location) */}
            <div id="field-googleMapUrl" className="sm:col-span-2 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Google Map Location Link (Optional)
                </label>
                <div className="flex items-center gap-2">
                  {dropLocation.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const autoUrl = buildTripGoogleMapsUrl('', pickupLocation, dropLocation);
                        if (autoUrl) setGoogleMapUrl(autoUrl);
                      }}
                      className="text-[11px] font-bold text-blue-700 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      Auto-Generate from Route
                    </button>
                  )}
                  {buildTripGoogleMapsUrl(googleMapUrl, pickupLocation, dropLocation) && (
                    <a
                      href={buildTripGoogleMapsUrl(googleMapUrl, pickupLocation, dropLocation)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold hover:bg-emerald-100 transition"
                    >
                      <span>Open Map</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
              <div className="relative">
                <MapPin className="w-4 h-4 text-blue-600 dark:text-amber-400 absolute left-3.5 top-3" />
                <input
                  type="url"
                  value={googleMapUrl}
                  onChange={(e) => setGoogleMapUrl(e.target.value)}
                  placeholder="Paste Google Maps pin/route link (e.g. https://maps.app.goo.gl/... or leave blank to auto-link)"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-hidden"
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Helps Transport Manager &amp; Principal view the exact trip location on Google Maps before approval.
              </p>
            </div>

            {/* Trip Title */}
            <div id="field-tripTitle" className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Trip Title / Academic Purpose *
              </label>
              <input
                type="text"
                value={tripTitle}
                onChange={(e) => {
                  setTripTitle(e.target.value);
                  clearFieldError('tripTitle');
                }}
                placeholder="e.g. Department of Mechanical Engineering - Industrial Visit to ISRO"
                className={getInputClass('tripTitle', 'px-4')}
              />
              {fieldErrors.tripTitle && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.tripTitle}</span>
                </p>
              )}
            </div>

            {/* Purpose & Hosting Department */}
            <div id="field-tripPurpose">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Purpose Category *
              </label>
              <select
                value={tripPurpose}
                onChange={(e) => {
                  const val = e.target.value;
                  setTripPurpose(val);
                  clearFieldError('tripPurpose');
                  if (val !== 'OTHER') {
                    clearFieldError('customPurpose');
                  }
                }}
                className={getInputClass('tripPurpose', 'px-4')}
              >
                <option value="INDUSTRIAL_VISIT">Industrial Visit / Study Tour</option>
                <option value="GUEST_TRANSFER">VIP / Guest Speaker Pick &amp; Drop</option>
                <option value="SPORTS_MEET">VTU Sports Meet / Athletics Tournament</option>
                <option value="CONFERENCE">National Conference / Symposium</option>
                <option value="EXCURSION">Student Excursion / Campus Tour</option>
                <option value="OFFICIAL_DUTY">University Official Examination Duty</option>
                <option value="EMERGENCY">Emergency / Hospital Transfer</option>
                <option value="OTHER">Other (Specify Category)</option>
              </select>
              {fieldErrors.tripPurpose && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.tripPurpose}</span>
                </p>
              )}
            </div>

            <div id="field-departmentId">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Hosting Department *
              </label>
              <select
                value={departmentId}
                onChange={(e) => {
                  setDepartmentId(e.target.value);
                  clearFieldError('departmentId');
                }}
                className={getInputClass('departmentId', 'px-4')}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
              {fieldErrors.departmentId && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.departmentId}</span>
                </p>
              )}
            </div>

            {tripPurpose === 'OTHER' && (
              <div id="field-customPurpose" className="sm:col-span-2 animate-fadeIn">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                  Specify Other Purpose Category *
                </label>
                <input
                  type="text"
                  value={customPurpose}
                  onChange={(e) => {
                    setCustomPurpose(e.target.value);
                    clearFieldError('customPurpose');
                  }}
                  placeholder="e.g. NSS Camp, Blood Donation Drive, Cultural Fest, Placement Drive"
                  className={getInputClass('customPurpose', 'px-4')}
                />
                {fieldErrors.customPurpose && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{fieldErrors.customPurpose}</span>
                  </p>
                )}
              </div>
            )}

            {/* Date & Shift Times */}
            <div id="field-startDate">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Trip Date *
                </label>
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isMultiDay}
                    onChange={(e) => setIsMultiDay(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Multi-Day</span>
                </label>
              </div>
              <input
                type="date"
                min={todayIso}
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  clearFieldError('startDate');
                }}
                className={getInputClass('startDate', 'px-4')}
              />
              {fieldErrors.startDate && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.startDate}</span>
                </p>
              )}
            </div>

            {isMultiDay && (
              <div id="field-endDate">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                  Return Date *
                </label>
                <input
                  type="date"
                  min={startDate || todayIso}
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    clearFieldError('endDate');
                  }}
                  className={getInputClass('endDate', 'px-4')}
                />
                {fieldErrors.endDate && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{fieldErrors.endDate}</span>
                  </p>
                )}
              </div>
            )}

            <div id="field-departureTime">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Departure Time *
              </label>
              <input
                type="time"
                value={departureTime}
                onChange={(e) => {
                  setDepartureTime(e.target.value);
                  clearFieldError('departureTime');
                }}
                className={getInputClass('departureTime', 'px-4')}
              />
              {fieldErrors.departureTime && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.departureTime}</span>
                </p>
              )}
            </div>

            <div id="field-returnTime">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Expected Return Time *
              </label>
              <input
                type="time"
                value={returnTime}
                onChange={(e) => {
                  setReturnTime(e.target.value);
                  clearFieldError('returnTime');
                }}
                className={getInputClass('returnTime', 'px-4')}
              />
              {fieldErrors.returnTime && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.returnTime}</span>
                </p>
              )}
            </div>

            {/* Passenger Count & Distance */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Passengers
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={passengerCount}
                onChange={(e) => setPassengerCount(Number(e.target.value))}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Est. Round-Trip Distance (KM)
              </label>
              <input
                type="number"
                value={estimatedKilometers}
                onChange={(e) => setEstimatedKilometers(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="e.g. 60"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-hidden"
              />
            </div>

            {/* Optional Food / Mess Catering Section (Prominent for Industrial Visit, Optional for All) */}
            <div className="sm:col-span-2 pt-2">
              <div
                className={`p-4 rounded-2xl border transition-all space-y-3 ${
                  foodRequired
                    ? 'border-amber-400 dark:border-amber-600 bg-amber-50/70 dark:bg-amber-950/30 shadow-xs'
                    : tripPurpose === 'INDUSTRIAL_VISIT'
                    ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/10'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={foodRequired}
                      onChange={(e) => setFoodRequired(e.target.checked)}
                      className="w-4 h-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                    />
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Utensils className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>Need Food / Mess Catering Arrangement?</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                        Optional
                      </span>
                    </span>
                  </label>
                  {tripPurpose === 'INDUSTRIAL_VISIT' && !foodRequired && (
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                      Industrial Visit selected — check box only if meals/snacks needed
                    </span>
                  )}
                </div>

                {foodRequired && (() => {
                  const menuCatalog = parseFoodMenuCatalog(settings.foodMenuCatalog);
                  const mealGroups: Array<{ key: 'morning' | 'lunch' | 'dinner'; label: string; badge: string; items: string[] }> = [
                    { key: 'morning', label: '🌅 Morning (Breakfast)', badge: 'Morning', items: menuCatalog.morning },
                    { key: 'lunch', label: '🍱 Lunch', badge: 'Lunch', items: menuCatalog.lunch },
                    { key: 'dinner', label: '🌙 Dinner', badge: 'Dinner', items: menuCatalog.dinner },
                  ];
                  const visibleGroups =
                    activeMealFilter === 'ALL'
                      ? mealGroups
                      : mealGroups.filter((g) => g.key === activeMealFilter);

                  return (
                    <div className="space-y-3 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 animate-fadeIn">
                      {/* Meal Filter Tabs */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                          Select Meal &amp; Items (Click to Select / Deselect):
                        </span>
                        <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-amber-100/80 dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-[11px] font-bold">
                          {[
                            { id: 'ALL', label: 'All Meals' },
                            { id: 'morning', label: '🌅 Morning' },
                            { id: 'lunch', label: '🍱 Lunch' },
                            { id: 'dinner', label: '🌙 Dinner' },
                          ].map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setActiveMealFilter(tab.id as any)}
                              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                                activeMealFilter === tab.id
                                  ? 'bg-amber-500 text-slate-950 shadow-2xs'
                                  : 'text-amber-900 dark:text-slate-300 hover:bg-amber-200/60 dark:hover:bg-slate-700'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Meal Option Rows (Morning / Lunch / Dinner) */}
                      <div className="space-y-2">
                        {visibleGroups.map((group) => (
                          <div
                            key={group.key}
                            className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-900/50 space-y-1.5"
                          >
                            <span className="text-[11px] font-extrabold text-amber-950 dark:text-amber-200 block">
                              {group.label}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {group.items.map((item) => {
                                const tagged = `${group.badge}: ${item}`;
                                const isAdded = isCatalogItemSelected(foodDetails, tagged);
                                return (
                                  <button
                                    key={item}
                                    type="button"
                                    onClick={() => setFoodDetails((prev) => toggleCatalogItem(prev, tagged))}
                                    className={`text-[11px] px-2.5 py-1 rounded-lg border font-semibold transition cursor-pointer ${
                                      isAdded
                                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-600 shadow-2xs'
                                        : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 hover:text-amber-950 dark:hover:bg-amber-900/50 dark:hover:text-amber-100'
                                    }`}
                                  >
                                    {isAdded ? '✓ ' : '+ '}
                                    {item}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                          Specify Food Menu, Quantity &amp; Timing (Manual Entry)
                        </label>
                        <textarea
                          rows={2}
                          value={foodDetails}
                          onChange={(e) => setFoodDetails(e.target.value)}
                          placeholder="e.g. Morning: Idli, Vada & Sambar (50 Pax at 7:30 AM), Lunch: Lemon Rice & Curd Rice (50 Pax)"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-hidden"
                        />
                        <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-1">
                          Food / Mess Manager receives this catering copy ONLY after Principal approval.
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Optional Store / Campus Logistics Requisition */}
              <div className="mt-4 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/20 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={storeRequired}
                    onChange={(e) => setStoreRequired(e.target.checked)}
                    className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      🏬 Optional Store / Logistics Items
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tick only if you need PA Mic, Banner, Water Cans, or First Aid Kit.
                    </span>
                  </div>
                </label>

                {storeRequired && (() => {
                  const storeCatalog = parseStoreItemsCatalog(settings.storeItemsCatalog);
                  return (
                    <div className="pt-2 space-y-2.5 border-t border-indigo-200/70 dark:border-indigo-800/50 animate-fadeIn">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300 block">
                        Select Store Items (Click to Select / Deselect):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {storeCatalog.map((chip) => {
                          const isAdded = isCatalogItemSelected(storeDetails, chip);
                          return (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setStoreDetails((prev) => toggleCatalogItem(prev, chip))}
                              className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                                isAdded
                                  ? 'bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400 text-white border-indigo-600 dark:border-indigo-400 shadow-2xs'
                                  : 'bg-white dark:bg-slate-900 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 hover:text-indigo-950 dark:hover:bg-indigo-900/50 dark:hover:text-indigo-100'
                              }`}
                            >
                              {isAdded ? '✓ ' : '+ '}
                              {chip}
                            </button>
                          );
                        })}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                          Specify Store Items, Quantity &amp; Pickup Timing (Manual Entry)
                        </label>
                        <textarea
                          rows={2}
                          value={storeDetails}
                          onChange={(e) => setStoreDetails(e.target.value)}
                          placeholder="Type what store items are required (e.g. 2 Water Cans, 1 First Aid Kit, 1 SSCE IV Banner by 7:30 AM)"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-hidden"
                        />
                        <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80 mt-1">
                          Store Manager receives this copy ONLY after Principal approval.
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* STEP 2: Traveling Faculty Coordinator Credentials */}
        {/* ======================================================== */}
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs flex items-center justify-center font-bold">
              2
            </span>
            <span>Traveling Faculty Coordinator</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div id="field-coordinatorName">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Coordinator Name *
              </label>
              <input
                type="text"
                value={coordinatorName}
                onChange={(e) => {
                  setCoordinatorName(e.target.value);
                  clearFieldError('coordinatorName');
                }}
                placeholder="Dr. / Prof. Full Name"
                className={getInputClass('coordinatorName', 'px-4')}
              />
              {fieldErrors.coordinatorName && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.coordinatorName}</span>
                </p>
              )}
            </div>

            <div id="field-coordinatorPhone">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Mobile Number *
              </label>
              <input
                type="tel"
                value={coordinatorPhone}
                onChange={(e) => {
                  setCoordinatorPhone(e.target.value);
                  clearFieldError('coordinatorPhone');
                }}
                placeholder="+91 98765 43210"
                className={getInputClass('coordinatorPhone', 'px-4')}
              />
              {fieldErrors.coordinatorPhone && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.coordinatorPhone}</span>
                </p>
              )}
            </div>

            <div id="field-email">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Notification Email *
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                placeholder="coordinator@sairamce.edu.in"
                className={getInputClass('email', 'px-4')}
              />
              {!fieldErrors.email && email.trim() && (() => {
                const liveEmailCheck = validatePortalEmail(email, true);
                return liveEmailCheck.state === 'valid' ? (
                  <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                    ✓ {liveEmailCheck.hint}
                  </p>
                ) : liveEmailCheck.state === 'invalid' ? (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1">
                    ✕ {liveEmailCheck.hint}
                  </p>
                ) : null;
              })()}
              {fieldErrors.email && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.email}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* STEP 3: Special Requirements & Sanction Letter */}
        {/* ======================================================== */}
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs flex items-center justify-center font-bold">
              3
            </span>
            <span>Special Requirements &amp; Sanction Letter</span>
          </h2>

          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Fleet Options &amp; Requisitions
            </label>
            <div className="flex flex-wrap gap-2">
              {(() => {
                const configured = (settings.customEquipmentCatalog || '')
                  .split(/[\n,]/)
                  .map((item) => item.trim())
                  .filter(Boolean);
                const catalogOptions =
                  configured.length > 0
                    ? configured
                    : [
                        'FASTag / Toll Pass Required',
                        'Extra Luggage Space',
                        'Night Halt Sanctioned',
                        'Air Conditioning Mandatory',
                        'Student Name List Attached',
                        'First Aid Box Required',
                      ];
                return catalogOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleReq(opt)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                      specialRequirements.includes(opt)
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-bold'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    {opt}
                  </button>
                ));
              })()}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Upload HOD / Principal Sanction Letter (PDF or Image, Max 10MB)
            </label>
            <div className="flex items-center gap-3">
              <label className="px-4 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 hover:border-blue-500 cursor-pointer text-xs font-semibold flex items-center gap-2 bg-slate-50 dark:bg-slate-800">
                <FileUp className="w-4 h-4 text-blue-500" />
                <span>{uploadingFile ? 'Uploading...' : 'Choose Sanction Document'}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              {uploadedFileName && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{uploadedFileName}</span>
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Additional Route Notes / Waypoints
            </label>
            <textarea
              rows={2}
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="e.g. Pickup 10 students at Electronic City toll gate on route"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-blue-500 outline-hidden"
            />
          </div>
        </div>

        {/* ======================================================== */}
        {/* STEP 5: Undertaking & Submission */}
        {/* ======================================================== */}
        <div
          id="field-acceptedTerms"
          className={`p-6 rounded-3xl border transition-all ${
            fieldErrors.acceptedTerms
              ? 'border border-amber-500/80 ring-2 ring-amber-500/20 bg-amber-50/40 dark:bg-amber-950/15 shadow-md shadow-amber-500/10'
              : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
          } space-y-4`}
        >
          {(() => {
            const activeTerms = parseBookingTerms(settings.bookingTermsAndConditions);
            return (
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                    <span>Institutional Transport Terms &amp; Undertaking</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                    {activeTerms.length} Active Rules
                  </span>
                </div>
                <ol className="list-decimal list-inside space-y-1 max-h-40 overflow-y-auto pr-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {activeTerms.map((rule, idx) => (
                    <li key={idx}>{rule}</li>
                  ))}
                </ol>
              </div>
            );
          })()}

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked);
                if (e.target.checked) clearFieldError('acceptedTerms');
              }}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              I hereby certify that this vehicle requisition is for authorized academic/institutional purposes of Sri Sairam College of Engineering. As faculty coordinator, I will oversee passenger decorum, verify gate departure headcount, and certify the driver trip sheet upon return.
            </span>
          </label>
          {fieldErrors.acceptedTerms && (
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 animate-fadeIn">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{fieldErrors.acceptedTerms}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-4 rounded-2xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 text-white font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Submitting Requisition...' : 'Submit Vehicle Requisition'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default BookingRequestPage;
