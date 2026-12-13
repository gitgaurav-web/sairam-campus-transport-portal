import { Router, Response } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logActivity, createNotification } from '../utils/helpers';
import { isValidStrictIsoDate, getLocalIsoDate, getLocalTime, isValidStrictTime } from '../utils/dateValidation';
import { sendBookingNotificationEmail, sendPrincipalClarificationEmail } from '../utils/emailService';
import { sendDriverTripAssignmentSmsWhatsApp, sendFoodManagerSmsNotification } from '../utils/smsWhatsAppService';
import { runDueApprovalReminders } from '../utils/reminderService';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { checkDriverConflict } from '../utils/driverConflict';
import { validateAllowedEmail } from '../utils/emailDomainPolicy';
import { generateBookingPdfBuffer } from '../utils/pdfGenerator';

const router = Router();

export type DbClient = Prisma.TransactionClient | PrismaClient;

// Helper: Check if booking date is strictly in the past
export function isBookingDatePast(bookingDate: string, endDate?: string | null): boolean {
  const effectiveEnd = endDate || bookingDate;
  const today = getLocalIsoDate();
  return effectiveEnd < today;
}

// Helper to check for conflict before creating/approving across single or multi-day range
export async function checkBookingConflict(
  client: DbClient,
  vehicleId: string,
  startDate: string,
  endDate: string,
  startTime: string,
  endTime: string,
  options?: {
    excludeBookingId?: string;
    allowHolidayBookings?: boolean;
  }
): Promise<{ hasConflict: boolean; reason: string }> {
  // 1. Check Maintenance
  const maintenance = await client.maintenance.findFirst({
    where: {
      vehicleId,
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  if (maintenance) {
    return { hasConflict: true, reason: `Vehicle is in garage maintenance: ${maintenance.reason}` };
  }

  // 2. Check Blocked Dates
  const blocked = await client.blockedDate.findFirst({
    where: {
      OR: [{ vehicleId }, { vehicleId: null }],
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  if (blocked) {
    return { hasConflict: true, reason: `Campus vehicle is blocked: ${blocked.reason}` };
  }

  // 3. Check Holidays
  if (!options?.allowHolidayBookings) {
    const vehicle = await client.vehicle.findUnique({ where: { id: vehicleId } });
    const holiday = await client.holiday.findFirst({
      where: {
        date: { gte: startDate, lte: endDate },
        OR: [
          { vehicleScope: 'ALL' },
          { hallScope: 'ALL' },
          { vehicleScope: vehicle?.name || '' },
        ],
      },
    });
    if (holiday) {
      return { hasConflict: true, reason: `Institutional Holiday on ${holiday.date}: ${holiday.name}` };
    }
  }

  // 4. Check Approved or Allocated-Pending-Principal Booking overlapping dates
  const existingApproved = await client.booking.findMany({
    where: {
      vehicleId,
      status: { in: ['APPROVED', 'PENDING_PRINCIPAL'] },
      bookingDate: { lte: endDate },
      ...(options?.excludeBookingId ? { id: { not: options.excludeBookingId } } : {}),
    },
  });

  for (const b of existingApproved) {
    const bEnd = b.endDate || b.bookingDate;
    if (startDate <= bEnd && b.bookingDate <= endDate) {
      if (startDate !== endDate || b.bookingDate !== bEnd || b.bookingType === 'FULL_DAY') {
        return {
          hasConflict: true,
          reason: `Vehicle is already reserved from ${b.bookingDate} to ${bEnd} by ${b.requestedBy} (${b.eventName})`,
        };
      }
      if (startTime < b.endTime && endTime > b.startTime) {
        return {
          hasConflict: true,
          reason: `Time slot conflict on ${b.bookingDate}: ${b.startTime}-${b.endTime} reserved by ${b.requestedBy} (${b.eventName})`,
        };
      }
    }
  }

  return { hasConflict: false, reason: '' };
}

// POST /api/bookings - Submit vehicle reservation request
router.post('/', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const {
      vehicleId,
      hallId,
      preferredVehicleType,
      eventName,
      tripTitle,
      description,
      purpose,
      departmentId,
      bookingDate,
      startDate,
      endDate,
      bookingType = 'FULL_DAY',
      startTime = '08:30',
      endTime = '17:30',
      departureTime,
      returnTime,
      passengerCount,
      participantCount,
      guestCount = 0,
      mementoCount = 0,
      coordinatorName,
      contactNumber,
      email,
      specialRequirements,
      foodRequired = false,
      foodDetails,
      storeRequired = false,
      storeDetails,
      tollPaymentRequired = false,
      pickupLocation,
      dropLocation,
      googleMapUrl,
      estimatedKilometers = 0,
      attachmentUrl,
      additionalNotes,
    } = req.body;

    const targetVehicleId = (vehicleId || hallId || '').trim() || null;
    const resolvedPreferredType = preferredVehicleType ? String(preferredVehicleType).trim().toUpperCase() : null;
    const resolvedFoodDetails = foodDetails ? String(foodDetails).trim() : null;
    const resolvedFoodRequired = Boolean(foodRequired && resolvedFoodDetails);
    const resolvedStoreDetails = storeDetails ? String(storeDetails).trim() : null;
    const resolvedStoreRequired = Boolean(storeRequired && resolvedStoreDetails);
    const resolvedEventName = (eventName || tripTitle || '').trim();
    const resolvedPurpose = (purpose || req.body.tripPurpose || 'INDUSTRIAL_VISIT').trim();
    const resolvedStartDate = bookingDate || startDate;
    const resolvedStartTime = departureTime || startTime || '08:30';
    const resolvedEndTime = returnTime || endTime || '17:30';
    const resolvedPassengers = parseInt(String(passengerCount || participantCount || 1), 10);
    const resolvedPickup = (pickupLocation || 'College Campus Gate 1').trim();
    const resolvedDrop = dropLocation ? String(dropLocation).trim() : null;
    const rawMapUrl = googleMapUrl ? String(googleMapUrl).trim() : '';
    const resolvedGoogleMapUrl =
      rawMapUrl && /^https?:\/\//i.test(rawMapUrl) ? rawMapUrl.slice(0, 500) : null;
    const resolvedContactNumber = (contactNumber || req.body.coordinatorPhone || req.body.phone || '').trim();
    const resolvedEmail = (email || user.email || '').trim();

    const missingFields: Record<string, string> = {};
    if (!resolvedEventName) missingFields.tripTitle = 'Trip title / destination purpose is required.';
    if (!resolvedStartDate) missingFields.startDate = 'Departure date is required.';
    if (!resolvedContactNumber) missingFields.coordinatorPhone = 'Coordinator mobile number is required.';
    if (!resolvedEmail) missingFields.email = 'Notification email is required.';

    if (Object.keys(missingFields).length > 0) {
      res.status(400).json({
        error: 'Please fill in all required trip fields highlighted in red below.',
        fieldErrors: missingFields,
      });
      return;
    }

    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const emailDomainCheck = validateAllowedEmail(resolvedEmail, domainSetting?.value);
    if (!emailDomainCheck.valid) {
      res.status(400).json({
        error: emailDomainCheck.error,
        fieldErrors: { email: emailDomainCheck.error || 'Invalid notification email domain.' },
      });
      return;
    }

    if (!isValidStrictIsoDate(resolvedStartDate)) {
      res.status(400).json({ error: 'Invalid start date format. Must be YYYY-MM-DD.' });
      return;
    }

    const todayStr = getLocalIsoDate();
    if (resolvedStartDate < todayStr) {
      res.status(400).json({ error: 'Past dates cannot be reserved.' });
      return;
    }

    const effectiveEnd = (endDate && endDate >= resolvedStartDate) ? endDate : resolvedStartDate;
    if (endDate && !isValidStrictIsoDate(endDate)) {
      res.status(400).json({ error: 'Invalid end date format. Must be YYYY-MM-DD.' });
      return;
    }

    const isTransportAdmin = req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN';
    if (!isTransportAdmin) {
      const policyRows = await prisma.systemSetting.findMany({
        where: { key: { in: ['minAdvanceNoticeDays', 'maxAdvanceNoticeDays', 'allowWeekendBookings'] } },
      });
      const policyMap = Object.fromEntries(policyRows.map((row) => [row.key, row.value]));
      const minNoticeDays = Number.parseInt(policyMap.minAdvanceNoticeDays || '0', 10);
      const maxNoticeDays = Number.parseInt(policyMap.maxAdvanceNoticeDays || '0', 10);
      const allowWeekendBookings = policyMap.allowWeekendBookings !== 'false';

      const startMs = Date.parse(`${resolvedStartDate}T00:00:00Z`);
      const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
      const daysAhead = Math.round((startMs - todayMs) / 86400000);

      if (Number.isFinite(minNoticeDays) && minNoticeDays > 0 && daysAhead < minNoticeDays) {
        res.status(400).json({
          error: `Transport requests must be submitted at least ${minNoticeDays} day(s) in advance.`,
          fieldErrors: { startDate: `Minimum ${minNoticeDays} day(s) advance notice required.` },
        });
        return;
      }

      if (Number.isFinite(maxNoticeDays) && maxNoticeDays > 0 && daysAhead > maxNoticeDays) {
        res.status(400).json({
          error: `Transport requests cannot be scheduled more than ${maxNoticeDays} day(s) in advance.`,
          fieldErrors: { startDate: `Bookings are limited to ${maxNoticeDays} day(s) ahead.` },
        });
        return;
      }

      if (!allowWeekendBookings) {
        const endMs = Date.parse(`${effectiveEnd}T00:00:00Z`);
        for (let d = startMs; d <= endMs; d += 86400000) {
          const dow = new Date(d).getUTCDay();
          if (dow === 0 || dow === 6) {
            res.status(400).json({
              error: 'Weekend bookings (Saturday/Sunday) are currently disabled by Transport Policy.',
              fieldErrors: { startDate: 'Selected dates include a weekend, which is disabled by policy.' },
            });
            return;
          }
        }
      }
    }

    let vehicle: any = null;
    if (targetVehicleId) {
      vehicle = await prisma.vehicle.findUnique({ where: { id: targetVehicleId } });
      if (!vehicle || vehicle.status !== 'ACTIVE') {
        res.status(400).json({ error: 'Selected vehicle is inactive or does not exist.' });
        return;
      }
    }

    // Strict 2-Stage Workflow: Every submitted request starts at Stage 1 (PENDING -> Transport Manager)
    const initialStatus = 'PENDING';

    // Create Booking inside transaction with atomic ID generation
    const booking = await prisma.$transaction(async (tx) => {
      const holidaySetting = await tx.systemSetting.findUnique({ where: { key: 'allowHolidayBookings' } });
      const allowHolidays = holidaySetting?.value === 'true';

      if (targetVehicleId) {
        const conflict = await checkBookingConflict(
          tx,
          targetVehicleId,
          resolvedStartDate,
          effectiveEnd,
          resolvedStartTime,
          resolvedEndTime,
          { allowHolidayBookings: allowHolidays }
        );

        if (conflict.hasConflict) {
          throw new Error(`CONFLICT: ${conflict.reason}`);
        }
      }

      // Generate atomic ID: [PREFIX]-[MONTH][YY]-[NUM]
      const vType = vehicle
        ? (vehicle.vehicleType || 'VEH').toUpperCase()
        : (resolvedPreferredType && resolvedPreferredType !== 'ANY' ? resolvedPreferredType : 'REQ');
      const [bYearFull, bMonthNumStr] = resolvedStartDate.split('-');
      const bYear = (bYearFull || String(new Date().getFullYear())).slice(-2);
      const monthIndex = Math.max(0, Math.min(11, parseInt(bMonthNumStr || '1', 10) - 1));
      const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
      const bMonth = monthNames[monthIndex] || 'NOV';
      const prefixPattern = `${vType}-${bMonth}${bYear}-`;

      const latestBookingForMonth = await tx.booking.findFirst({
        where: { bookingId: { startsWith: prefixPattern } },
        orderBy: { bookingId: 'desc' },
        select: { bookingId: true },
      });

      let nextSeq = 1;
      if (latestBookingForMonth) {
        const parts = latestBookingForMonth.bookingId.split('-');
        const lastNum = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(lastNum)) nextSeq = lastNum + 1;
      }

      const generatedBookingId = `${prefixPattern}${String(nextSeq).padStart(3, '0')}`;

      const created = await tx.booking.create({
        data: {
          bookingId: generatedBookingId,
          userId: user.id,
          vehicleId: targetVehicleId,
          preferredVehicleType: resolvedPreferredType,
          departmentId: departmentId || user.departmentId || null,
          eventName: resolvedEventName,
          purpose: resolvedPurpose,
          description: description || null,
          requestedBy: coordinatorName || user.name,
          coordinatorName: coordinatorName || user.name,
          contactNumber: resolvedContactNumber,
          email: resolvedEmail,
          pickupLocation: resolvedPickup,
          dropLocation: resolvedDrop,
          googleMapUrl: resolvedGoogleMapUrl,
          passengerCount: resolvedPassengers,
          participantCount: resolvedPassengers,
          guestCount: Number(guestCount) || 0,
          mementoCount: Number(mementoCount) || 0,
          estimatedKilometers: Number(estimatedKilometers) || 0,
          bookingDate: resolvedStartDate,
          endDate: effectiveEnd !== resolvedStartDate ? effectiveEnd : null,
          bookingType,
          startTime: resolvedStartTime,
          endTime: resolvedEndTime,
          tollPaymentRequired: Boolean(tollPaymentRequired),
          foodRequired: resolvedFoodRequired,
          foodDetails: resolvedFoodDetails,
          storeRequired: resolvedStoreRequired,
          storeDetails: resolvedStoreDetails,
          specialRequirements: typeof specialRequirements === 'string'
            ? specialRequirements
            : JSON.stringify(specialRequirements || []),
          attachmentUrl: attachmentUrl || null,
          additionalNotes: additionalNotes || null,
          status: initialStatus,
          assignedDriverName: vehicle?.driverName || null,
          assignedDriverPhone: vehicle?.driverPhone || null,
          approvedById: null,
          approvedAt: null,
        },
        include: { vehicle: true, department: true },
      });

      return created;
    });

    const vehicleLabel = booking.vehicle?.name || 'Pending Transport Manager Allocation';

    await logActivity(
      user.id,
      'CREATE_BOOKING',
      'BOOKING',
      booking.id,
      `Vehicle requisition ${booking.bookingId} submitted (${vehicleLabel}) on ${resolvedStartDate} (${initialStatus}).`
    );

    await createNotification(
      user.id,
      'Requisition Submitted to Transport Manager',
      `Your transport request ${booking.bookingId} for ${resolvedStartDate} (${resolvedPassengers} pax) has been sent to the Transport Manager for vehicle & driver assignment.`,
      'INFO'
    );

    // Notify ALL Transport Managers / Admins in-portal when a PENDING request arrives
    const adminUsers = await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, status: 'ACTIVE' },
      select: { id: true },
    });
    await Promise.all(
      adminUsers
        .filter((adm) => adm.id !== user.id)
        .map((adm) =>
          createNotification(
            adm.id,
            `New Requisition Alert: ${booking.bookingId}`,
            `${booking.coordinatorName || user.name} (${booking.department?.name || 'Department'}) requested transport for "${booking.eventName}" on ${resolvedStartDate} (${resolvedPassengers} pax).${resolvedFoodRequired ? ' Includes Food.' : ''}${resolvedStoreRequired ? ' Includes Store.' : ''}`,
            'INFO'
          )
        )
    );

    // Email notification (PENDING routes ONLY to Transport Manager; APPROVED routes to Applicant + Principal + Mess if food)
    sendBookingNotificationEmail({
      to: booking.email || user.email,
      facultyEmail: user.email,
      recipientName: booking.coordinatorName || booking.requestedBy || user.name,
      bookingId: booking.bookingId,
      eventName: booking.eventName,
      tripTitle: booking.eventName,
      hallName: vehicleLabel,
      vehicleName: booking.vehicle?.name || undefined,
      vehicleRegistrationNo: booking.vehicle?.registrationNo || undefined,
      preferredVehicleType: booking.preferredVehicleType || undefined,
      assignedDriverName: booking.assignedDriverName || undefined,
      assignedDriverPhone: booking.assignedDriverPhone || undefined,
      pickupLocation: booking.pickupLocation || undefined,
      dropLocation: booking.dropLocation || undefined,
      googleMapUrl: booking.googleMapUrl || undefined,
      departmentName: booking.department?.name,
      bookingDate: booking.bookingDate,
      endDate: booking.endDate,
      timeSlot: `${booking.startTime} - ${booking.endTime}`,
      startTime: booking.startTime,
      endTime: booking.endTime,
      bookingType: booking.bookingType,
      status: initialStatus as any,
      coordinatorName: booking.coordinatorName || user.name,
      contactNumber: booking.contactNumber,
      email: booking.email,
      passengerCount: booking.passengerCount,
      participantCount: booking.passengerCount,
      purpose: booking.purpose,
      description: booking.description || undefined,
      specialRequirements: booking.specialRequirements || undefined,
      foodRequired: booking.foodRequired,
      foodDetails: booking.foodDetails,
      storeRequired: booking.storeRequired,
      storeDetails: booking.storeDetails,
      adminNotes: booking.adminNotes || undefined,
    }).catch((err) => console.error('Outbound email error:', err));

    res.status(201).json({
      ...booking,
      hall: booking.vehicle,
      hallId: booking.vehicleId,
      specialRequirements: JSON.parse(booking.specialRequirements || '[]'),
      message: 'Transport requisition submitted! The Transport Manager has been alerted via Email & Portal Pop-up to assign a vehicle and driver.',
    });
  } catch (error: any) {
    if (error.message && error.message.startsWith('CONFLICT:')) {
      res.status(409).json({ error: error.message.replace('CONFLICT:', '').trim() });
      return;
    }
    console.error('Create booking error:', error);
    res.status(500).json({ error: error.message || 'Failed to create booking request.' });
  }
});

// POST /api/bookings/reminders/run - Transport Manager can manually trigger & inspect 24h/12h reminder checks
router.post('/reminders/run', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const summary = await runDueApprovalReminders();
    await logActivity(
      req.user!.id,
      'RUN_APPROVAL_REMINDERS',
      'BOOKING',
      null,
      `Manual SLA reminder check run: checked=${summary.checked}, TM(24h)=${summary.tmRemindersSent}, Principal(12h)=${summary.principalRemindersSent}`
    );
    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: 'Failed to run approval reminder check.' });
  }
});

// GET /api/bookings/upcoming - Transport Manager, Principal & Read-Only COO (Fleet movements & upcoming schedules)
router.get('/upcoming', authenticate, requireRole('ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'EXECUTIVE'), async (_req, res: Response): Promise<void> => {
  try {
    const today = getLocalIsoDate();
    const bookings = await prisma.booking.findMany({
      where: {
        status: 'APPROVED',
        OR: [
          { bookingDate: { gte: today } },
          { endDate: { gte: today } },
        ],
      },
      include: {
        vehicle: true,
        department: true,
      },
      orderBy: { bookingDate: 'asc' },
      take: 10,
    });

    const sanitized = bookings.map((b) => ({
      id: b.id,
      bookingId: b.bookingId,
      eventName: b.eventName,
      tripTitle: b.eventName,
      bookingDate: b.bookingDate,
      startDate: b.bookingDate,
      endDate: b.endDate,
      startTime: b.startTime,
      endTime: b.endTime,
      departureTime: b.startTime,
      returnTime: b.endTime,
      pickupLocation: b.pickupLocation,
      dropLocation: b.dropLocation,
      passengerCount: b.passengerCount,
      status: b.status,
      vehicle: b.vehicle,
      hall: b.vehicle,
      department: b.department,
    }));

    res.json(sanitized);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve upcoming bookings.' });
  }
});

// GET /api/bookings/user & /api/bookings/my-bookings - User personal bookings
router.get(['/user', '/my-bookings'], authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: req.user!.id },
      include: { vehicle: true, department: true },
      orderBy: { createdAt: 'desc' },
    });

    const mapped = bookings.map((b) => ({
      ...b,
      hall: b.vehicle,
      hallId: b.vehicleId,
      tripTitle: b.eventName,
      tripPurpose: b.purpose,
      startDate: b.bookingDate,
      departureTime: b.startTime,
      returnTime: b.endTime,
      coordinatorPhone: b.contactNumber,
      specialRequirements: JSON.parse(b.specialRequirements || '[]'),
    }));

    res.json(mapped);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve user bookings.' });
  }
});

// GET /api/bookings/track/:bookingId - Track detailed approval stage timeline for a requisition
router.get('/track/:bookingId', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const queryId = String(req.params.bookingId || '').trim();
    if (!queryId) {
      res.status(400).json({ error: 'Please enter a valid Booking Voucher ID.' });
      return;
    }

    const booking = await prisma.booking.findFirst({
      where: {
        OR: [
          { bookingId: queryId.toUpperCase() },
          { bookingId: queryId },
          { id: queryId },
        ],
      },
      include: {
        vehicle: true,
        department: true,
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    if (!booking) {
      res.status(404).json({ error: `No booking requisition found with ID "${queryId}".` });
      return;
    }

    const isPriv = ['ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'EXECUTIVE'].includes(req.user!.role);
    if (!isPriv && booking.userId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied. You can only track your own vehicle requisitions.' });
      return;
    }

    const pdfDownloadCount = await prisma.activityLog.count({
      where: { action: 'DOWNLOAD_GATE_PASS_PDF', entityId: booking.id },
    });

    res.json({
      ...booking,
      hall: booking.vehicle,
      hallId: booking.vehicleId,
      tripTitle: booking.eventName,
      tripPurpose: booking.purpose,
      startDate: booking.bookingDate,
      departureTime: booking.startTime,
      returnTime: booking.endTime,
      coordinatorPhone: booking.contactNumber,
      specialRequirements: JSON.parse(booking.specialRequirements || '[]'),
      pdfDownloadCount,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch booking status.' });
  }
});

// GET /api/bookings - Transport Manager, Principal & Read-Only COO list with search and filters
router.get('/', authenticate, requireRole('ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'EXECUTIVE'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { vehicleId, hallId, status, departmentId, search } = req.query as {
      vehicleId?: string;
      hallId?: string;
      status?: string;
      departmentId?: string;
      search?: string;
    };

    const targetVehicleId = vehicleId || hallId;
    const whereClause: any = {};

    if (targetVehicleId && targetVehicleId !== 'ALL') {
      whereClause.vehicleId = targetVehicleId;
    }
    if (status && status !== 'ALL') {
      whereClause.status = status;
    }
    if (departmentId && departmentId !== 'ALL') {
      whereClause.departmentId = departmentId;
    }
    if (search && search.trim()) {
      const q = search.trim();
      const isPg = /^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL || '');
      const ciContains = (val: string) =>
        isPg ? ({ contains: val, mode: 'insensitive' } as any) : { contains: val };
      whereClause.OR = [
        { bookingId: ciContains(q) },
        { eventName: ciContains(q) },
        { requestedBy: ciContains(q) },
        { coordinatorName: ciContains(q) },
        { pickupLocation: ciContains(q) },
        { dropLocation: ciContains(q) },
        { user: { name: ciContains(q) } },
      ];
    }

    const bookings = await prisma.booking.findMany({
      where: whereClause,
      include: {
        vehicle: true,
        department: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const bookingIds = bookings.map((b) => b.id);
    const downloadRows = bookingIds.length
      ? await prisma.activityLog.groupBy({
          by: ['entityId'],
          where: { action: 'DOWNLOAD_GATE_PASS_PDF', entityId: { in: bookingIds } },
          _count: { _all: true },
        })
      : [];
    const downloadCounts: Record<string, number> = {};
    for (const row of downloadRows) {
      if (row.entityId) downloadCounts[row.entityId] = row._count._all;
    }

    const mapped = bookings.map((b) => ({
      ...b,
      hall: b.vehicle,
      hallId: b.vehicleId,
      specialRequirements: JSON.parse(b.specialRequirements || '[]'),
      pdfDownloadCount: downloadCounts[b.id] || 0,
    }));

    res.json(mapped);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve bookings.' });
  }
});

// GET /api/bookings/:id/pdf - Generate & download exact official Email Gate Pass / Requisition PDF
router.get('/:id/pdf', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        vehicle: true,
        department: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isPrivileged = ['ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'EXECUTIVE'].includes(req.user!.role);
    if (!isPrivileged && booking.userId !== req.user!.id) {
      res.status(403).json({ error: 'Unauthorized to download PDF for this booking.' });
      return;
    }

    const pdfBuffer = await generateBookingPdfBuffer({
      bookingId: booking.bookingId,
      eventName: booking.eventName,
      tripTitle: booking.eventName,
      hallName: booking.vehicle?.name || 'Pending Fleet Allocation',
      vehicleName: booking.vehicle?.name || 'Pending Fleet Allocation',
      vehicleRegistrationNo: booking.vehicle?.registrationNo || undefined,
      pickupLocation: booking.pickupLocation || undefined,
      dropLocation: booking.dropLocation || undefined,
      assignedDriverName: booking.assignedDriverName || booking.vehicle?.driverName || undefined,
      assignedDriverPhone: booking.assignedDriverPhone || booking.vehicle?.driverPhone || undefined,
      estimatedKilometers: booking.estimatedKilometers || undefined,
      departmentName: booking.department?.name || 'Institutional',
      bookingDate: booking.bookingDate,
      endDate: booking.endDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      bookingType: booking.bookingType,
      status: booking.status,
      coordinatorName: booking.coordinatorName || booking.requestedBy,
      contactNumber: booking.contactNumber,
      email: booking.email,
      passengerCount: booking.passengerCount,
      participantCount: booking.passengerCount,
      guestCount: booking.guestCount || 0,
      mementoCount: booking.mementoCount || 0,
      purpose: booking.purpose,
      description: booking.description || undefined,
      specialRequirements: booking.specialRequirements || '[]',
      foodRequired: booking.foodRequired,
      foodDetails: booking.foodDetails,
      storeRequired: booking.storeRequired,
      storeDetails: booking.storeDetails,
      adminNotes: booking.adminNotes || undefined,
      rejectionReason: booking.rejectionReason || undefined,
    });

    await logActivity(
      req.user!.id,
      'DOWNLOAD_GATE_PASS_PDF',
      'BOOKING',
      booking.id,
      `Downloaded Official PDF for ${booking.bookingId} (${booking.status})`
    );

    const prefix =
      booking.status === 'APPROVED'
        ? 'Gate_Pass'
        : booking.status === 'REJECTED'
        ? 'Rejected_Requisition'
        : 'Trip_Requisition';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${prefix}_${booking.bookingId}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Official PDF generation error:', error);
    res.status(500).json({ error: 'Failed to generate official PDF document.' });
  }
});

// GET /api/bookings/:id - Single booking
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        vehicle: true,
        department: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isPrivileged = ['ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'EXECUTIVE'].includes(req.user!.role);
    if (!isPrivileged && booking.userId !== req.user!.id) {
      res.status(403).json({ error: 'Unauthorized to view this booking.' });
      return;
    }

    res.json({
      ...booking,
      hall: booking.vehicle,
      hallId: booking.vehicleId,
      specialRequirements: JSON.parse(booking.specialRequirements || '[]'),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve booking details.' });
  }
});

// PATCH /api/bookings/:id/allocate - STAGE 1: Transport Manager Assigns Vehicle + Driver & Forwards to Principal
router.patch('/:id/allocate', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const {
      vehicleId,
      hallId,
      adminNotes,
      assignedDriverId,
      assignedDriverName,
      assignedDriverPhone,
      odometerStart,
    } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id }, include: { vehicle: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Cannot allocate vehicle for a past booking.' });
      return;
    }

    if (existing.status === 'APPROVED' || existing.status === 'REJECTED' || existing.status === 'CANCELLED') {
      res.status(400).json({ error: `Cannot reallocate a booking that is already ${existing.status}.` });
      return;
    }

    const assignedVehicleId = (vehicleId || hallId || existing.vehicleId || '').trim();
    if (!assignedVehicleId) {
      res.status(400).json({ error: 'Please select an available campus vehicle before forwarding to the Principal.' });
      return;
    }

    const targetVehicle = await prisma.vehicle.findUnique({ where: { id: assignedVehicleId } });
    if (!targetVehicle || targetVehicle.status !== 'ACTIVE') {
      res.status(400).json({ error: 'Selected vehicle is inactive or does not exist.' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const holidaySetting = await tx.systemSetting.findUnique({ where: { key: 'allowHolidayBookings' } });
      const allowHolidays = holidaySetting?.value === 'true';

      const conflict = await checkBookingConflict(
        tx,
        assignedVehicleId,
        existing.bookingDate,
        existing.endDate || existing.bookingDate,
        existing.startTime,
        existing.endTime,
        {
          excludeBookingId: existing.id,
          allowHolidayBookings: allowHolidays,
        }
      );

      if (conflict.hasConflict) {
        throw new Error(`CONFLICT: ${conflict.reason}`);
      }

      const rawDriverId = assignedDriverId?.trim() || null;
      const rawDriverName = rawDriverId
        ? (assignedDriverName?.trim() || undefined)
        : (assignedDriverName?.trim() || existing.assignedDriverName || targetVehicle.driverName || undefined);
      const rawDriverPhone = rawDriverId
        ? (assignedDriverPhone?.trim() || undefined)
        : (assignedDriverPhone?.trim() || existing.assignedDriverPhone || targetVehicle.driverPhone || undefined);

      const driverCheck = await checkDriverConflict(tx, {
        driverId: rawDriverId,
        driverName: rawDriverName,
        driverPhone: rawDriverPhone,
        startDate: existing.bookingDate,
        endDate: existing.endDate || existing.bookingDate,
        startTime: existing.startTime,
        endTime: existing.endTime,
        excludeBookingId: existing.id,
      });

      if (driverCheck.hasConflict) {
        const prefix = driverCheck.statusCode === 400 ? 'BAD_REQUEST:' : 'CONFLICT:';
        throw new Error(`${prefix} ${driverCheck.reason}`);
      }

      const resolvedDriverName = assignedDriverName?.trim() || driverCheck.resolvedDriver?.name || rawDriverName || null;
      const resolvedDriverPhone = assignedDriverPhone?.trim() || driverCheck.resolvedDriver?.phone || rawDriverPhone || null;

      return await tx.booking.update({
        where: { id },
        data: {
          status: 'PENDING_PRINCIPAL',
          vehicleId: assignedVehicleId,
          allocatedById: req.user!.id,
          allocatedAt: new Date(),
          adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
          assignedDriverId: driverCheck.resolvedDriver?.id || rawDriverId,
          assignedDriverName: resolvedDriverName,
          assignedDriverPhone: resolvedDriverPhone,
          odometerStart: odometerStart !== undefined ? Number(odometerStart) : existing.odometerStart,
        },
        include: { vehicle: true, department: true, user: true },
      });
    });

    const assignedVehicleName = updated.vehicle?.name || targetVehicle.name;
    const assignedRegNo = updated.vehicle?.registrationNo || targetVehicle.registrationNo;
    const driverLabel = updated.assignedDriverName || targetVehicle.driverName || 'Assigned Driver';

    await logActivity(
      req.user!.id,
      'ALLOCATE_VEHICLE',
      'BOOKING',
      id,
      `Stage 1 allocated ${assignedVehicleName} (${assignedRegNo}) & driver ${driverLabel} for ${existing.bookingId}; forwarded to Principal.`
    );

    await createNotification(
      existing.userId,
      'Vehicle Allocated — Forwarded to Principal',
      `Transport Manager assigned ${assignedVehicleName} (${assignedRegNo}) & driver ${driverLabel} for ${existing.bookingId}. Now awaiting Principal final approval.`,
      'INFO'
    );

    // Notify Principal user accounts in-portal
    const principalUsers = await prisma.user.findMany({
      where: { role: 'PRINCIPAL', status: 'ACTIVE' },
      select: { id: true },
    });
    await Promise.all(
      principalUsers.map((pUser) =>
        createNotification(
          pUser.id,
          `Principal Approval Needed: ${updated.bookingId}`,
          `Transport Manager allocated ${assignedVehicleName} & driver ${driverLabel} for "${updated.eventName}" (${updated.bookingDate}). Please Approve or Reject.`,
          'INFO'
        )
      )
    );

    // Email ONLY to Principal with Transport Manager's assigned Vehicle + Driver
    sendBookingNotificationEmail({
      to: updated.email || updated.user?.email,
      facultyEmail: updated.user?.email,
      recipientName: 'Principal',
      bookingId: updated.bookingId,
      eventName: updated.eventName,
      tripTitle: updated.eventName,
      hallName: assignedVehicleName,
      vehicleName: assignedVehicleName,
      vehicleRegistrationNo: assignedRegNo,
      assignedDriverName: updated.assignedDriverName || undefined,
      assignedDriverPhone: updated.assignedDriverPhone || undefined,
      pickupLocation: updated.pickupLocation || undefined,
      dropLocation: updated.dropLocation || undefined,
      googleMapUrl: updated.googleMapUrl || undefined,
      departmentName: updated.department?.name,
      bookingDate: updated.bookingDate,
      endDate: updated.endDate,
      timeSlot: `${updated.startTime} - ${updated.endTime}`,
      startTime: updated.startTime,
      endTime: updated.endTime,
      bookingType: updated.bookingType,
      status: 'PENDING_PRINCIPAL',
      coordinatorName: updated.coordinatorName || updated.requestedBy,
      contactNumber: updated.contactNumber,
      email: updated.email,
      passengerCount: updated.passengerCount,
      participantCount: updated.passengerCount,
      purpose: updated.purpose,
      description: updated.description || undefined,
      specialRequirements: updated.specialRequirements || undefined,
      foodRequired: updated.foodRequired,
      foodDetails: updated.foodDetails,
      storeRequired: updated.storeRequired,
      storeDetails: updated.storeDetails,
      adminNotes: updated.adminNotes || undefined,
    }).catch((err) => console.error('Forward-to-Principal email error:', err));

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      specialRequirements: JSON.parse(updated.specialRequirements || '[]'),
      message: `Vehicle ${assignedVehicleName} & driver ${driverLabel} assigned! Forwarded to Principal via email & portal queue for final approval.`,
    });
  } catch (error: any) {
    if (error.message && error.message.startsWith('BAD_REQUEST:')) {
      res.status(400).json({ error: error.message.replace('BAD_REQUEST:', '').trim() });
      return;
    }
    if (error.message && error.message.startsWith('CONFLICT:')) {
      res.status(409).json({ error: error.message.replace('CONFLICT:', '').trim() });
      return;
    }
    console.error('Allocate error:', error);
    res.status(500).json({ error: 'Failed to allocate vehicle and forward to Principal.' });
  }
});

// PATCH /api/bookings/:id/approve - STAGE 2: Principal Grants Final Approval (Dispatches PDFs & Food SMS)
router.patch('/:id/approve', authenticate, requireRole('PRINCIPAL'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { adminNotes } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id }, include: { vehicle: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Cannot approve a past booking.' });
      return;
    }

    if (existing.status !== 'PENDING_PRINCIPAL' || !existing.vehicleId) {
      res.status(400).json({
        error: 'Transport Manager must allocate a vehicle & driver first before Principal final approval.',
      });
      return;
    }

    const assignedVehicleId = existing.vehicleId;
    const targetVehicle = await prisma.vehicle.findUnique({ where: { id: assignedVehicleId } });
    if (!targetVehicle || targetVehicle.status !== 'ACTIVE') {
      res.status(400).json({ error: 'Allocated vehicle is inactive or does not exist.' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const holidaySetting = await tx.systemSetting.findUnique({ where: { key: 'allowHolidayBookings' } });
      const allowHolidays = holidaySetting?.value === 'true';

      const conflict = await checkBookingConflict(
        tx,
        assignedVehicleId,
        existing.bookingDate,
        existing.endDate || existing.bookingDate,
        existing.startTime,
        existing.endTime,
        {
          excludeBookingId: existing.id,
          allowHolidayBookings: allowHolidays,
        }
      );

      if (conflict.hasConflict) {
        throw new Error(`CONFLICT: ${conflict.reason}`);
      }

      const driverCheck = await checkDriverConflict(tx, {
        driverId: existing.assignedDriverId,
        driverName: existing.assignedDriverName || targetVehicle.driverName,
        driverPhone: existing.assignedDriverPhone || targetVehicle.driverPhone,
        startDate: existing.bookingDate,
        endDate: existing.endDate || existing.bookingDate,
        startTime: existing.startTime,
        endTime: existing.endTime,
        excludeBookingId: existing.id,
      });

      if (driverCheck.hasConflict) {
        const prefix = driverCheck.statusCode === 400 ? 'BAD_REQUEST:' : 'CONFLICT:';
        throw new Error(`${prefix} ${driverCheck.reason}`);
      }

      const fallbackExistingNotes =
        existing.adminNotes && !existing.adminNotes.trim().startsWith('[Principal Meet/Query]:')
          ? existing.adminNotes
          : null;

      return await tx.booking.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approvedById: req.user!.id,
          approvedAt: new Date(),
          adminNotes: adminNotes !== undefined && String(adminNotes).trim() ? String(adminNotes).trim() : fallbackExistingNotes,
        },
        include: { vehicle: true, department: true, user: true },
      });
    });

    const assignedVehicleName = updated.vehicle?.name || targetVehicle.name;
    const assignedRegNo = updated.vehicle?.registrationNo || targetVehicle.registrationNo;

    await logActivity(
      req.user!.id,
      'PRINCIPAL_APPROVE_BOOKING',
      'BOOKING',
      id,
      `Principal granted final approval for ${existing.bookingId} (${assignedVehicleName}, Driver: ${updated.assignedDriverName || 'N/A'}).`
    );

    await createNotification(
      existing.userId,
      'Principal Approved Trip Requisition!',
      `Great news! Principal approved your trip ${existing.bookingId}. Vehicle: ${assignedVehicleName} (${assignedRegNo}), Driver: ${updated.assignedDriverName || 'Assigned'}. PDF Gate Pass sent.`,
      'SUCCESS'
    );

    // Notify Transport Managers in-portal that Principal approved
    const transportAdmins = await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, status: 'ACTIVE' },
      select: { id: true },
    });
    await Promise.all(
      transportAdmins.map((tm) =>
        createNotification(
          tm.id,
          `Principal Approved: ${updated.bookingId}`,
          `Principal approved trip ${updated.bookingId} (${assignedVehicleName} • ${updated.bookingDate}). Official Gate Pass PDF emailed to Transport Manager, Requester, Principal, COO & IQAC.`,
          'SUCCESS'
        )
      )
    );

    // Send SAME PDF Gate Pass Email to Applicant + Transport Manager + Principal + IQAC (+ Mess if Food, + Store if Store)
    sendBookingNotificationEmail({
      to: updated.email || updated.user?.email,
      facultyEmail: updated.user?.email,
      recipientName: updated.coordinatorName || updated.requestedBy || updated.user?.name,
      bookingId: updated.bookingId,
      eventName: updated.eventName,
      tripTitle: updated.eventName,
      hallName: assignedVehicleName,
      vehicleName: assignedVehicleName,
      vehicleRegistrationNo: assignedRegNo,
      assignedDriverName: updated.assignedDriverName || undefined,
      assignedDriverPhone: updated.assignedDriverPhone || undefined,
      pickupLocation: updated.pickupLocation || undefined,
      dropLocation: updated.dropLocation || undefined,
      googleMapUrl: updated.googleMapUrl || undefined,
      departmentName: updated.department?.name,
      bookingDate: updated.bookingDate,
      endDate: updated.endDate,
      timeSlot: `${updated.startTime} - ${updated.endTime}`,
      startTime: updated.startTime,
      endTime: updated.endTime,
      bookingType: updated.bookingType,
      status: 'APPROVED',
      coordinatorName: updated.coordinatorName || updated.requestedBy,
      contactNumber: updated.contactNumber,
      email: updated.email,
      passengerCount: updated.passengerCount,
      participantCount: updated.passengerCount,
      purpose: updated.purpose,
      description: updated.description || undefined,
      specialRequirements: updated.specialRequirements || undefined,
      foodRequired: updated.foodRequired,
      foodDetails: updated.foodDetails,
      storeRequired: updated.storeRequired,
      storeDetails: updated.storeDetails,
      adminNotes: updated.adminNotes || undefined,
    }).catch((err) => console.error('Approval email error:', err));

    // Automated Driver WhatsApp & SMS Dispatch upon Final Approval
    let driverDispatchResult: any = null;
    const driverPhone = updated.assignedDriverPhone || targetVehicle.driverPhone;
    const driverName = updated.assignedDriverName || targetVehicle.driverName || 'Staff Driver';

    if (driverPhone) {
      try {
        driverDispatchResult = await sendDriverTripAssignmentSmsWhatsApp({
          driverName,
          driverPhone,
          bookingId: updated.bookingId,
          vehicleName: assignedVehicleName,
          vehicleRegistrationNo: assignedRegNo,
          tripTitle: updated.eventName,
          startDate: updated.bookingDate,
          endDate: updated.endDate,
          startTime: updated.startTime,
          endTime: updated.endTime,
          pickupLocation: updated.pickupLocation || 'Campus Gate 1',
          dropLocation: updated.dropLocation || 'Destination',
          passengerCount: updated.passengerCount,
          coordinatorName: updated.coordinatorName || updated.requestedBy,
          coordinatorPhone: updated.contactNumber,
        });

        await prisma.booking.update({
          where: { id: updated.id },
          data: {
            driverNotifiedAt: new Date(),
            driverNotifyMethod: 'WHATSAPP_SMS',
          },
        });
      } catch (dErr) {
        console.error('Driver dispatch error upon approval:', dErr);
      }
    }

    // Conditional Food / Mess Manager SMS ONLY if food option was ticked
    let foodSmsDispatchResult: any = null;
    if (updated.foodRequired && updated.foodDetails) {
      try {
        const foodPhoneSetting = await prisma.systemSetting.findUnique({ where: { key: 'messManagerPhone' } });
        foodSmsDispatchResult = await sendFoodManagerSmsNotification({
          messManagerPhone: foodPhoneSetting?.value?.trim() || '',
          bookingId: updated.bookingId,
          tripTitle: updated.eventName,
          departmentName: updated.department?.name,
          bookingDate: updated.bookingDate,
          endDate: updated.endDate,
          startTime: updated.startTime,
          endTime: updated.endTime,
          passengerCount: updated.passengerCount,
          coordinatorName: updated.coordinatorName || updated.requestedBy,
          coordinatorPhone: updated.contactNumber,
          foodDetails: updated.foodDetails,
        });
      } catch (fErr) {
        console.error('Food manager SMS dispatch error:', fErr);
      }
    }

    const extraCopies: string[] = [];
    if (updated.foodRequired && updated.foodDetails) extraCopies.push('Food Manager (Email + Free WhatsApp)');
    if (updated.storeRequired && updated.storeDetails) extraCopies.push('Store Manager (PDF)');

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      specialRequirements: JSON.parse(updated.specialRequirements || '[]'),
      driverDispatchResult,
      foodSmsDispatchResult,
      driverWhatsappUrl: driverDispatchResult?.waMeUrl || null,
      foodWhatsappUrl: foodSmsDispatchResult?.waMeUrl || null,
      message: `Principal Approved! Gate Pass PDF & Email sent to Requester, Transport Manager, Principal, COO, IQAC${extraCopies.length ? ' & ' + extraCopies.join(' & ') : ''}.`,
    });
  } catch (error: any) {
    if (error.message && error.message.startsWith('BAD_REQUEST:')) {
      res.status(400).json({ error: error.message.replace('BAD_REQUEST:', '').trim() });
      return;
    }
    if (error.message && error.message.startsWith('CONFLICT:')) {
      res.status(409).json({ error: error.message.replace('CONFLICT:', '').trim() });
      return;
    }
    console.error('Approve error:', error);
    res.status(500).json({ error: 'Failed to approve booking.' });
  }
});

// POST /api/bookings/:id/notify-driver - Manually trigger / re-send Driver WhatsApp & SMS Duty Slip
router.post(
  '/:id/notify-driver',
  authenticate,
  requireRole('ADMIN', 'SUPER_ADMIN'),
  apiMutationRateLimiter,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const id = req.params.id as string;
      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { vehicle: true, department: true },
      });

      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }

      const driverPhone = req.body.driverPhone || booking.assignedDriverPhone || booking.vehicle?.driverPhone;
      const driverName = req.body.driverName || booking.assignedDriverName || booking.vehicle?.driverName || 'Staff Driver';

      if (!driverPhone) {
        res.status(400).json({ error: 'No driver phone number registered for this vehicle/booking.' });
        return;
      }

      const dispatchResult = await sendDriverTripAssignmentSmsWhatsApp({
        driverName,
        driverPhone,
        bookingId: booking.bookingId,
        vehicleName: booking.vehicle?.name || 'Assigned Campus Vehicle',
        vehicleRegistrationNo: booking.vehicle?.registrationNo || 'KA-51',
        tripTitle: booking.eventName,
        startDate: booking.bookingDate,
        endDate: booking.endDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        pickupLocation: booking.pickupLocation || 'Campus Gate 1',
        dropLocation: booking.dropLocation || 'Destination',
        passengerCount: booking.passengerCount,
        coordinatorName: booking.coordinatorName || booking.requestedBy,
        coordinatorPhone: booking.contactNumber,
      });

      await prisma.booking.update({
        where: { id },
        data: {
          assignedDriverName: driverName,
          assignedDriverPhone: driverPhone,
          driverNotifiedAt: new Date(),
          driverNotifyMethod: 'WHATSAPP_SMS',
        },
      });

      await logActivity(
        req.user!.id,
        'NOTIFY_DRIVER',
        'BOOKING',
        id,
        `Generated Free WhatsApp duty slip for driver ${driverName} (${driverPhone}) for booking ${booking.bookingId}.`
      );

      res.json({
        ...dispatchResult,
        assignedBookingId: booking.bookingId,
      });
    } catch (err: any) {
      console.error('Manual driver notify error:', err);
      res.status(500).json({ error: err.message || 'Failed to dispatch driver notification.' });
    }
  }
);

// POST /api/bookings/:id/principal-query - Principal asks doubt / requests meeting via Email without rejecting
router.post('/:id/principal-query', authenticate, requireRole('PRINCIPAL'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const rawMsg = String(req.body?.message || '').trim();
    const rawRemark = String(req.body?.remark || '').trim();

    const existing = await prisma.booking.findUnique({
      where: { id },
      include: { vehicle: true, department: true, user: { select: { id: true, name: true, email: true } } },
    });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (existing.status !== 'PENDING_PRINCIPAL' && existing.status !== 'PENDING') {
      res.status(400).json({
        error: 'Clarification or meeting emails can only be sent while the requisition is pending review.',
      });
      return;
    }

    const finalMessage =
      rawMsg ||
      'Please meet the Principal in person regarding your vehicle requisition before final approval.';

    const mailRes = await sendPrincipalClarificationEmail({
      to: [existing.email, existing.user?.email || ''],
      recipientName: existing.coordinatorName || existing.requestedBy || existing.user?.name || 'Applicant',
      bookingId: existing.bookingId,
      eventName: existing.eventName,
      bookingDate: existing.bookingDate,
      startTime: existing.startTime,
      endTime: existing.endTime,
      pickupLocation: existing.pickupLocation || undefined,
      dropLocation: existing.dropLocation || undefined,
      messageText: finalMessage,
      remark: rawRemark || undefined,
      principalName: req.user?.name || 'Principal',
    });

    if (!mailRes.delivered) {
      res.status(503).json({
        error: mailRes.error || 'Could not deliver clarification email to applicant.',
      });
      return;
    }

    const noteLine = `[Principal Meet/Query]: ${finalMessage}${rawRemark ? ` (Remark: ${rawRemark})` : ''}`;
    const updated = await prisma.booking.update({
      where: { id },
      data: { adminNotes: noteLine },
      include: {
        vehicle: true,
        department: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    await logActivity(
      req.user!.id,
      'PRINCIPAL_QUERY_APPLICANT',
      'BOOKING',
      id,
      `Principal sent meeting/clarification email for ${existing.bookingId} (${mailRes.channel}): ${finalMessage}`
    );

    await createNotification(
      existing.userId,
      `Principal Requested Meeting / Clarification (${existing.bookingId})`,
      `${finalMessage}${rawRemark ? ` • Remark: ${rawRemark}` : ''}`,
      'WARNING'
    );

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      specialRequirements: JSON.parse(updated.specialRequirements || '[]'),
      message: `Email sent to ${existing.email}. Booking stays in your queue so you can approve after meeting.`,
    });
  } catch (error) {
    console.error('Principal query email error:', error);
    res.status(500).json({ error: 'Failed to send meeting/clarification email to applicant.' });
  }
});

// PATCH /api/bookings/:id/reject - STAGE 2: Principal Rejects Booking With Optional Reason/Remark
router.patch('/:id/reject', authenticate, requireRole('PRINCIPAL'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { rejectionReason, adminNotes } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id }, include: { vehicle: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Cannot reject past events.' });
      return;
    }

    const finalRejectionReason = (rejectionReason || '').trim() || 'Request could not be approved by Principal.';

    const fallbackExistingNotes =
      existing.adminNotes && !existing.adminNotes.trim().startsWith('[Principal Meet/Query]:')
        ? existing.adminNotes
        : null;

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: 'REJECTED',
        rejectionReason: finalRejectionReason,
        approvedById: req.user!.id,
        approvedAt: new Date(),
        adminNotes: adminNotes && String(adminNotes).trim() ? String(adminNotes).trim() : fallbackExistingNotes,
      },
      include: { vehicle: true, department: true, user: true },
    });

    await logActivity(
      req.user!.id,
      'PRINCIPAL_REJECT_BOOKING',
      'BOOKING',
      id,
      `Principal rejected booking ${existing.bookingId}: ${finalRejectionReason}`
    );

    await createNotification(
      existing.userId,
      'Trip Requisition Rejected by Principal',
      `Your trip request ${existing.bookingId} (${existing.eventName}) on ${existing.bookingDate} was not approved. Reason: ${finalRejectionReason}`,
      'ALERT'
    );

    const transportAdmins = await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, status: 'ACTIVE' },
      select: { id: true },
    });
    await Promise.all(
      transportAdmins.map((tm) =>
        createNotification(
          tm.id,
          `Principal Rejected: ${existing.bookingId}`,
          `Principal rejected trip ${existing.bookingId}. Any allocated vehicle/driver is now released. Reason: ${finalRejectionReason}`,
          'ALERT'
        )
      )
    );

    // Send rejection email ONLY to the requester with the exact rejection reason
    sendBookingNotificationEmail({
      to: updated.email || updated.user?.email,
      facultyEmail: updated.user?.email,
      recipientName: updated.coordinatorName || updated.requestedBy || updated.user?.name,
      bookingId: updated.bookingId,
      eventName: updated.eventName,
      tripTitle: updated.eventName,
      hallName: updated.vehicle?.name || 'Campus Transport Request',
      vehicleName: updated.vehicle?.name || undefined,
      pickupLocation: updated.pickupLocation || undefined,
      dropLocation: updated.dropLocation || undefined,
      departmentName: updated.department?.name,
      bookingDate: updated.bookingDate,
      endDate: updated.endDate,
      timeSlot: `${updated.startTime} - ${updated.endTime}`,
      startTime: updated.startTime,
      endTime: updated.endTime,
      bookingType: updated.bookingType,
      status: 'REJECTED',
      rejectionReason: finalRejectionReason,
      coordinatorName: updated.coordinatorName || updated.requestedBy,
      contactNumber: updated.contactNumber,
      email: updated.email,
      passengerCount: updated.passengerCount,
      participantCount: updated.passengerCount,
      purpose: updated.purpose,
      description: updated.description || undefined,
      specialRequirements: updated.specialRequirements || undefined,
      foodRequired: updated.foodRequired,
      foodDetails: updated.foodDetails,
      storeRequired: updated.storeRequired,
      storeDetails: updated.storeDetails,
      adminNotes: updated.adminNotes || undefined,
    }).catch((err) => console.error('Rejection email error:', err));

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      message: 'Principal rejected booking request; requester notified with reason via email and vehicle released.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reject booking.' });
  }
});

// PATCH /api/bookings/:id/cancel - Cancel Booking
router.patch('/:id/cancel', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { reason, adminNotes } = req.body;
    const effectiveReason = reason || adminNotes || 'Reservation cancelled upon request.';

    const existing = await prisma.booking.findUnique({ where: { id }, include: { vehicle: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Cannot cancel a past event.' });
      return;
    }

    const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.user!.role);
    if (!isAdmin && existing.userId !== req.user!.id) {
      res.status(403).json({ error: 'Unauthorized to cancel this booking.' });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        adminNotes: adminNotes !== undefined ? adminNotes : (reason ? `Cancelled: ${reason}` : existing.adminNotes),
      },
      include: { vehicle: true, department: true, user: true },
    });

    await logActivity(
      req.user!.id,
      'CANCEL_BOOKING',
      'BOOKING',
      id,
      `Booking ${existing.bookingId} (${existing.vehicle?.name || 'Unassigned Vehicle'}) was cancelled by ${req.user!.name}.`
    );

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      message: 'Booking cancelled successfully. The vehicle is now available for other requisitions.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to cancel booking.' });
  }
});

// PATCH /api/bookings/:id/pending - Revert to Pending
router.patch('/:id/pending', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { adminNotes } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id }, include: { vehicle: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: 'PENDING',
        allocatedById: null,
        allocatedAt: null,
        approvedById: null,
        approvedAt: null,
        rejectionReason: null,
        adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
      },
      include: { vehicle: true, department: true, user: true },
    });

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      message: 'Booking successfully reverted back to Pending Review status.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to revert booking to pending review.' });
  }
});

// PATCH /api/bookings/:id/notes - Update Driver / Admin Notes / Odometer
router.patch('/:id/notes', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { adminNotes, assignedDriverName, assignedDriverPhone, odometerStart, odometerEnd } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id }, include: { vehicle: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        ...(adminNotes !== undefined ? { adminNotes } : {}),
        ...(assignedDriverName !== undefined ? { assignedDriverName } : {}),
        ...(assignedDriverPhone !== undefined ? { assignedDriverPhone } : {}),
        ...(odometerStart !== undefined ? { odometerStart: Number(odometerStart) } : {}),
        ...(odometerEnd !== undefined ? { odometerEnd: Number(odometerEnd) } : {}),
      },
      include: { vehicle: true, department: true },
    });

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      message: 'Driver logistics and notes updated successfully.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update admin notes.' });
  }
});

// PUT /api/bookings/:id - Admin Edit
router.put('/:id', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const {
      vehicleId,
      hallId,
      eventName,
      tripTitle,
      description,
      purpose,
      departmentId,
      bookingDate,
      startDate,
      endDate,
      bookingType = 'FULL_DAY',
      startTime = '08:30',
      endTime = '17:30',
      departureTime,
      returnTime,
      passengerCount,
      participantCount,
      pickupLocation,
      dropLocation,
      estimatedKilometers,
      coordinatorName,
      contactNumber,
      email,
      specialRequirements,
      adminNotes,
      assignedDriverId,
      assignedDriverName,
      assignedDriverPhone,
      status,
    } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const targetDate = bookingDate || startDate || existing.bookingDate;
    const targetEnd = endDate !== undefined ? endDate : existing.endDate;
    const effectiveEnd = targetEnd && targetEnd >= targetDate ? targetEnd : targetDate;
    const targetVehicleId = vehicleId || hallId || existing.vehicleId;
    const targetStatus = status || existing.status;
    const resolvedStartTime = departureTime || startTime || existing.startTime;
    const resolvedEndTime = returnTime || endTime || existing.endTime;

    if (targetStatus === 'APPROVED' && existing.status !== 'APPROVED') {
      res.status(403).json({ error: 'Final booking approval can only be granted by the Principal.' });
      return;
    }

    if (targetStatus === 'APPROVED' && !targetVehicleId) {
      res.status(400).json({ error: 'Cannot mark booking as APPROVED without assigning a vehicle.' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      let resolvedDriverId = assignedDriverId !== undefined ? (assignedDriverId?.trim() || null) : existing.assignedDriverId;
      let resolvedDriverName = assignedDriverName !== undefined ? (assignedDriverName?.trim() || null) : existing.assignedDriverName;
      let resolvedDriverPhone = assignedDriverPhone !== undefined ? (assignedDriverPhone?.trim() || null) : existing.assignedDriverPhone;

      if (targetStatus === 'APPROVED' && targetVehicleId) {
        const holidaySetting = await tx.systemSetting.findUnique({ where: { key: 'allowHolidayBookings' } });
        const allowHolidays = holidaySetting?.value === 'true';

        const conflict = await checkBookingConflict(
          tx,
          targetVehicleId,
          targetDate,
          effectiveEnd,
          resolvedStartTime,
          resolvedEndTime,
          {
            excludeBookingId: id,
            allowHolidayBookings: allowHolidays,
          }
        );

        if (conflict.hasConflict) {
          throw new Error(`CONFLICT: ${conflict.reason}`);
        }

        const driverCheck = await checkDriverConflict(tx, {
          driverId: resolvedDriverId,
          driverName: resolvedDriverName,
          driverPhone: resolvedDriverPhone,
          startDate: targetDate,
          endDate: effectiveEnd,
          startTime: resolvedStartTime,
          endTime: resolvedEndTime,
          excludeBookingId: id,
        });

        if (driverCheck.hasConflict) {
          const prefix = driverCheck.statusCode === 400 ? 'BAD_REQUEST:' : 'CONFLICT:';
          throw new Error(`${prefix} ${driverCheck.reason}`);
        }

        if (driverCheck.resolvedDriver) {
          resolvedDriverId = driverCheck.resolvedDriver.id;
          resolvedDriverName = resolvedDriverName || driverCheck.resolvedDriver.name;
          resolvedDriverPhone = resolvedDriverPhone || driverCheck.resolvedDriver.phone;
        }
      }

      return await tx.booking.update({
        where: { id },
        data: {
          vehicleId: targetVehicleId,
          eventName: eventName || tripTitle || existing.eventName,
          description: description !== undefined ? description : existing.description,
          purpose: purpose !== undefined ? purpose : existing.purpose,
          departmentId: departmentId !== undefined ? (departmentId || null) : existing.departmentId,
          bookingDate: targetDate,
          endDate: effectiveEnd !== targetDate ? effectiveEnd : null,
          bookingType,
          startTime: resolvedStartTime,
          endTime: resolvedEndTime,
          passengerCount: passengerCount !== undefined ? Number(passengerCount) : (participantCount !== undefined ? Number(participantCount) : existing.passengerCount),
          participantCount: passengerCount !== undefined ? Number(passengerCount) : (participantCount !== undefined ? Number(participantCount) : existing.passengerCount),
          pickupLocation: pickupLocation !== undefined ? pickupLocation : existing.pickupLocation,
          dropLocation: dropLocation !== undefined ? dropLocation : existing.dropLocation,
          estimatedKilometers: estimatedKilometers !== undefined ? Number(estimatedKilometers) : existing.estimatedKilometers,
          coordinatorName: coordinatorName !== undefined ? coordinatorName : existing.coordinatorName,
          contactNumber: contactNumber !== undefined ? contactNumber : existing.contactNumber,
          email: email !== undefined ? email : existing.email,
          specialRequirements: specialRequirements !== undefined
            ? (typeof specialRequirements === 'string' ? specialRequirements : JSON.stringify(specialRequirements || []))
            : existing.specialRequirements,
          adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
          assignedDriverId: resolvedDriverId,
          assignedDriverName: resolvedDriverName,
          assignedDriverPhone: resolvedDriverPhone,
          status: targetStatus,
          approvedById: (targetStatus === 'APPROVED' && !existing.approvedById) ? req.user!.id : existing.approvedById,
          approvedAt: (targetStatus === 'APPROVED' && !existing.approvedAt) ? new Date() : existing.approvedAt,
        },
        include: { vehicle: true, department: true },
      });
    });

    res.json({
      ...updated,
      hall: updated.vehicle,
      hallId: updated.vehicleId,
      specialRequirements: JSON.parse(updated.specialRequirements || '[]'),
    });
  } catch (error: any) {
    if (error.message && error.message.startsWith('BAD_REQUEST:')) {
      res.status(400).json({ error: error.message.replace('BAD_REQUEST:', '').trim() });
      return;
    }
    if (error.message && error.message.startsWith('CONFLICT:')) {
      res.status(409).json({ error: error.message.replace('CONFLICT:', '').trim() });
      return;
    }
    res.status(500).json({ error: 'Failed to update booking.' });
  }
});

// DELETE /api/bookings/:id - Admin Delete
router.delete('/:id', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    await prisma.booking.delete({ where: { id } });
    await logActivity(req.user!.id, 'DELETE_BOOKING', 'BOOKING', id, `Deleted booking record ${existing.bookingId}`);

    res.json({ message: `Booking ${existing.bookingId} deleted permanently.` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete booking.' });
  }
});

export default router;
