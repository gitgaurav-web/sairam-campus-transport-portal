import { Router, Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logActivity } from '../utils/helpers';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { getLocalIsoDate } from '../utils/dateValidation';
import { bookingMatchesDriver, isBookingScheduleOverlapping, normalizePhoneDigits } from '../utils/driverConflict';

const router = Router();
const VALID_DRIVER_STATUSES = new Set(['ACTIVE', 'ON_LEAVE', 'INACTIVE']);

/**
 * Populates Driver Master from existing vehicles on first run if Driver table is empty.
 */
export async function syncDefaultDriversFromVehicles(): Promise<void> {
  const existingCount = await prisma.driver.count();
  if (existingCount > 0) return;

  const vehicles = await prisma.vehicle.findMany({ orderBy: { name: 'asc' } });
  const seenPhones = new Set<string>();
  let idx = 1;

  for (const v of vehicles) {
    const name = v.driverName?.trim();
    const phone = v.driverPhone?.trim();
    if (!name || !phone) continue;
    const phoneKey = normalizePhoneDigits(phone) || name.toLowerCase();
    if (seenPhones.has(phoneKey)) continue;
    seenPhones.add(phoneKey);

    await prisma.driver.create({
      data: {
        name,
        phone,
        licenseNumber: `KA-51-2026-DRV${String(idx).padStart(3, '0')}`,
        licenseExpiry: '2029-12-31',
        badgeNumber: `SSCE-B${String(idx).padStart(2, '0')}`,
        experienceYears: 5 + idx,
        status: 'ACTIVE',
        notes: `Primary driver synced from ${v.name}`,
      },
    });
    idx += 1;
  }
}

// Require authentication on all Driver Master endpoints; GET allows Read-Only COO (EXECUTIVE) while writes require ADMIN/SUPER_ADMIN
router.use(authenticate);

// GET /api/drivers - List drivers + optional date/time availability conflict info
router.get('/', requireRole('ADMIN', 'SUPER_ADMIN', 'EXECUTIVE'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await syncDefaultDriversFromVehicles();

    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = (typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '') || startDate;
    const startTime = typeof req.query.startTime === 'string' ? req.query.startTime.trim() : '08:30';
    const endTime = typeof req.query.endTime === 'string' ? req.query.endTime.trim() : '17:30';
    const excludeBookingId = typeof req.query.excludeBookingId === 'string' ? req.query.excludeBookingId.trim() : undefined;

    const today = getLocalIsoDate();
    const [drivers, approvedBookings] = await Promise.all([
      prisma.driver.findMany({
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
        include: {
          _count: { select: { bookings: true } },
        },
      }),
      prisma.booking.findMany({
        where: {
          status: { in: ['APPROVED', 'PENDING_PRINCIPAL'] },
          ...(startDate
            ? {
                bookingDate: { lte: endDate },
                ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
              }
            : {
                OR: [{ bookingDate: { gte: today } }, { endDate: { gte: today } }],
              }),
        },
        include: {
          vehicle: { select: { name: true, registrationNo: true, driverName: true, driverPhone: true } },
        },
        orderBy: { bookingDate: 'asc' },
      }),
    ]);

    const enriched = drivers.map((driver) => {
      const driverBookings = approvedBookings.filter((b) =>
        bookingMatchesDriver(b, { driverId: driver.id, driverName: driver.name, driverPhone: driver.phone })
      );

      let availableForSlot = driver.status === 'ACTIVE';
      let conflictReason: string | null =
        driver.status !== 'ACTIVE' ? `Driver is marked ${driver.status}` : null;

      if (startDate && availableForSlot) {
        const clash = driverBookings.find((b) =>
          isBookingScheduleOverlapping(startDate, endDate, startTime, endTime, b)
        );
        if (clash) {
          availableForSlot = false;
          conflictReason = `Assigned to ${clash.bookingId} (${clash.startTime}-${clash.endTime})`;
        }
      }

      return {
        ...driver,
        bookingsCount: Math.max(driver._count.bookings, driverBookings.length),
        availableForSlot,
        conflictReason,
        upcomingTrips: driverBookings.slice(0, 5).map((b) => ({
          id: b.id,
          bookingId: b.bookingId,
          eventName: b.eventName,
          bookingDate: b.bookingDate,
          endDate: b.endDate,
          startTime: b.startTime,
          endTime: b.endTime,
          vehicleName: b.vehicle?.name || null,
        })),
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('[DRIVERS LIST ERROR]:', error);
    res.status(500).json({ error: 'Failed to load driver master records.' });
  }
});

// POST /api/drivers - Create new driver (Transport Manager / Super Admin only)
router.post('/', requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { name, phone, licenseNumber, licenseExpiry, badgeNumber, experienceYears, status, notes } = req.body;

    if (!name?.trim() || !phone?.trim() || !licenseNumber?.trim()) {
      res.status(400).json({ error: 'Driver name, mobile phone, and driving license number are required.' });
      return;
    }

    const cleanLicense = licenseNumber.trim().toUpperCase();
    const existingLicense = await prisma.driver.findUnique({ where: { licenseNumber: cleanLicense } });
    if (existingLicense) {
      res.status(409).json({ error: `Driving license ${cleanLicense} is already registered to ${existingLicense.name}.` });
      return;
    }

    const cleanStatus = status && VALID_DRIVER_STATUSES.has(status) ? status : 'ACTIVE';
    const parsedExp = Number.parseInt(String(experienceYears ?? '1'), 10);

    const created = await prisma.driver.create({
      data: {
        name: name.trim(),
        phone: phone.trim(),
        licenseNumber: cleanLicense,
        licenseExpiry: licenseExpiry?.trim() || null,
        badgeNumber: badgeNumber?.trim() || null,
        experienceYears: Number.isFinite(parsedExp) && parsedExp >= 0 ? parsedExp : 1,
        status: cleanStatus,
        notes: notes?.trim() || null,
      },
    });

    await logActivity(
      req.user!.id,
      'CREATE_DRIVER',
      'DRIVER',
      created.id,
      `Added driver ${created.name} (License: ${created.licenseNumber}, Phone: ${created.phone})`
    );

    res.status(201).json(created);
  } catch (error: any) {
    console.error('[DRIVER CREATE ERROR]:', error);
    res.status(500).json({ error: error.message || 'Failed to add driver.' });
  }
});

// PUT /api/drivers/:id - Update driver (Transport Manager / Super Admin only)
router.put('/:id', requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { name, phone, licenseNumber, licenseExpiry, badgeNumber, experienceYears, status, notes } = req.body;

    const existing = await prisma.driver.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Driver record not found.' });
      return;
    }

    const cleanLicense = licenseNumber ? licenseNumber.trim().toUpperCase() : existing.licenseNumber;
    if (cleanLicense !== existing.licenseNumber) {
      const duplicate = await prisma.driver.findUnique({ where: { licenseNumber: cleanLicense } });
      if (duplicate) {
        res.status(409).json({ error: `Driving license ${cleanLicense} belongs to ${duplicate.name}.` });
        return;
      }
    }

    const cleanStatus = status && VALID_DRIVER_STATUSES.has(status) ? status : existing.status;
    const parsedExp = experienceYears !== undefined ? Number.parseInt(String(experienceYears), 10) : existing.experienceYears;

    const updated = await prisma.driver.update({
      where: { id },
      data: {
        name: name?.trim() || existing.name,
        phone: phone?.trim() || existing.phone,
        licenseNumber: cleanLicense,
        licenseExpiry: licenseExpiry !== undefined ? (licenseExpiry?.trim() || null) : existing.licenseExpiry,
        badgeNumber: badgeNumber !== undefined ? (badgeNumber?.trim() || null) : existing.badgeNumber,
        experienceYears: Number.isFinite(parsedExp) && parsedExp >= 0 ? parsedExp : existing.experienceYears,
        status: cleanStatus,
        notes: notes !== undefined ? (notes?.trim() || null) : existing.notes,
      },
    });

    await logActivity(
      req.user!.id,
      'UPDATE_DRIVER',
      'DRIVER',
      updated.id,
      `Updated driver ${updated.name} (Status: ${updated.status}, License: ${updated.licenseNumber})`
    );

    res.json(updated);
  } catch (error: any) {
    console.error('[DRIVER UPDATE ERROR]:', error);
    res.status(500).json({ error: error.message || 'Failed to update driver.' });
  }
});

// DELETE /api/drivers/:id - Delete driver if no active upcoming bookings exist
router.delete('/:id', requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const existing = await prisma.driver.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Driver record not found.' });
      return;
    }

    const today = getLocalIsoDate();
    const activeUpcoming = await prisma.booking.findFirst({
      where: {
        assignedDriverId: id,
        status: 'APPROVED',
        OR: [{ bookingDate: { gte: today } }, { endDate: { gte: today } }],
      },
    });

    if (activeUpcoming) {
      res.status(400).json({
        error: `Cannot delete ${existing.name} while assigned to upcoming approved trip ${activeUpcoming.bookingId}. Reassign or mark INACTIVE instead.`,
      });
      return;
    }

    await prisma.$transaction([
      prisma.booking.updateMany({ where: { assignedDriverId: id }, data: { assignedDriverId: null } }),
      prisma.driver.delete({ where: { id } }),
    ]);

    await logActivity(
      req.user!.id,
      'DELETE_DRIVER',
      'DRIVER',
      id,
      `Deleted driver ${existing.name} (License: ${existing.licenseNumber})`
    );

    res.json({ message: `Driver ${existing.name} deleted.` });
  } catch (error) {
    console.error('[DRIVER DELETE ERROR]:', error);
    res.status(500).json({ error: 'Failed to delete driver.' });
  }
});

export default router;
