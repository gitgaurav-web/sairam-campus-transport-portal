import { Prisma, PrismaClient } from '@prisma/client';

export type DbClient = Prisma.TransactionClient | PrismaClient;

export function normalizePhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function normalizeDriverName(name?: string | null): string {
  if (!name) return '';
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isBookingScheduleOverlapping(
  startDate: string,
  endDate: string,
  startTime: string,
  endTime: string,
  booking: {
    bookingDate: string;
    endDate?: string | null;
    bookingType?: string | null;
    startTime: string;
    endTime: string;
  }
): boolean {
  const bEnd = booking.endDate || booking.bookingDate;
  if (!(startDate <= bEnd && booking.bookingDate <= endDate)) {
    return false;
  }
  if (startDate !== endDate || booking.bookingDate !== bEnd || booking.bookingType === 'FULL_DAY') {
    return true;
  }
  return startTime < booking.endTime && endTime > booking.startTime;
}

export function bookingMatchesDriver(
  booking: {
    assignedDriverId?: string | null;
    assignedDriverName?: string | null;
    assignedDriverPhone?: string | null;
    vehicle?: { driverName?: string | null; driverPhone?: string | null } | null;
  },
  target: {
    driverId?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
  }
): boolean {
  if (target.driverId && booking.assignedDriverId && target.driverId === booking.assignedDriverId) {
    return true;
  }

  const targetPhone = normalizePhoneDigits(target.driverPhone);
  const bookingPhone = normalizePhoneDigits(booking.assignedDriverPhone || booking.vehicle?.driverPhone);
  if (targetPhone && bookingPhone && targetPhone === bookingPhone) {
    return true;
  }

  const targetName = normalizeDriverName(target.driverName);
  const bookingName = normalizeDriverName(booking.assignedDriverName || booking.vehicle?.driverName);
  if (targetName && bookingName && targetName === bookingName) {
    // Only avoid matching distinct people with identical names when both have different phones
    if (!targetPhone || !bookingPhone || targetPhone === bookingPhone) {
      return true;
    }
  }

  return false;
}

export interface DriverConflictResult {
  hasConflict: boolean;
  statusCode?: number;
  reason: string;
  resolvedDriver?: {
    id: string;
    name: string;
    phone: string;
  } | null;
}

/**
 * Checks whether a driver is ACTIVE in Driver Master (when linked) and free across all APPROVED bookings
 * for the requested schedule window.
 */
export async function checkDriverConflict(
  client: DbClient,
  params: {
    driverId?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
    startDate: string;
    endDate: string;
    startTime: string;
    endTime: string;
    excludeBookingId?: string;
  }
): Promise<DriverConflictResult> {
  let effectiveName = params.driverName?.trim() || '';
  let effectivePhone = params.driverPhone?.trim() || '';
  let resolvedDriver: DriverConflictResult['resolvedDriver'] = null;

  if (params.driverId) {
    const driver = await client.driver.findUnique({ where: { id: params.driverId } });
    if (!driver) {
      return {
        hasConflict: true,
        statusCode: 400,
        reason: 'Selected driver does not exist in Driver Master.',
      };
    }
    if (driver.status !== 'ACTIVE') {
      return {
        hasConflict: true,
        statusCode: 400,
        reason: `Driver ${driver.name} is currently marked ${driver.status} and cannot be assigned.`,
      };
    }
    effectiveName = effectiveName || driver.name;
    effectivePhone = effectivePhone || driver.phone;
    resolvedDriver = { id: driver.id, name: driver.name, phone: driver.phone };
  }

  if (!effectiveName && !effectivePhone && !params.driverId) {
    return { hasConflict: false, reason: '', resolvedDriver: null };
  }

  const candidateApproved = await client.booking.findMany({
    where: {
      status: { in: ['APPROVED', 'PENDING_PRINCIPAL'] },
      bookingDate: { lte: params.endDate },
      ...(params.excludeBookingId ? { id: { not: params.excludeBookingId } } : {}),
    },
    include: {
      vehicle: {
        select: { name: true, driverName: true, driverPhone: true },
      },
    },
  });

  for (const b of candidateApproved) {
    if (!isBookingScheduleOverlapping(params.startDate, params.endDate, params.startTime, params.endTime, b)) {
      continue;
    }
    if (
      bookingMatchesDriver(b, {
        driverId: params.driverId,
        driverName: effectiveName,
        driverPhone: effectivePhone,
      })
    ) {
      const displayName = effectiveName || effectivePhone || 'Selected Driver';
      return {
        hasConflict: true,
        statusCode: 409,
        reason: `Driver ${displayName} is already assigned to booking ${b.bookingId} (${b.eventName}) on ${b.bookingDate} (${b.startTime}-${b.endTime}).`,
      };
    }
  }

  return { hasConflict: false, reason: '', resolvedDriver };
}
