import { prisma } from '../prisma';
import { createNotification } from './helpers';
import { interpolateTemplate, sendUrgentReminderEmail } from './emailService';
import { sendUrgentApprovalWhatsAppReminder } from './smsWhatsAppService';
import {
  DEFAULT_TM_REMINDER_24H_TEMPLATE,
  DEFAULT_PRINCIPAL_REMINDER_12H_TEMPLATE,
} from '../routes/settings';

let isReminderCycleRunning = false;

/**
 * Parse bookingDate (YYYY-MM-DD) + startTime ("HH:mm" or "HH:mm AM/PM") as fixed IST (+05:30) epoch ms.
 */
export function parseIstDepartureMs(bookingDate: string, startTime: string): number {
  const datePart = String(bookingDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return Number.NaN;

  const rawTime = String(startTime || '09:00').trim().toUpperCase();
  const ampmMatch = rawTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!ampmMatch) {
    return Date.parse(`${datePart}T09:00:00+05:30`);
  }

  let hours = Number.parseInt(ampmMatch[1], 10);
  const mins = Number.parseInt(ampmMatch[2], 10);
  const meridiem = ampmMatch[3];
  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;

  const hh = String(Math.min(23, Math.max(0, hours))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, mins))).padStart(2, '0');
  return Date.parse(`${datePart}T${hh}:${mm}:00+05:30`);
}

export interface ReminderRunSummary {
  checked: number;
  tmRemindersSent: number;
  principalRemindersSent: number;
  disabled?: boolean;
  details: Array<{
    bookingId: string;
    stage: 'TM_24H' | 'PRINCIPAL_12H';
    emailSent: boolean;
    whatsappDispatched: boolean;
    waMeUrl: string;
    messageText: string;
  }>;
}

/**
 * Check all upcoming PENDING (<=24h to departure) and PENDING_PRINCIPAL (<=12h to departure)
 * requisitions and dispatch 100% Free Email + In-App Notification + WhatsApp (Cloud API if set / wa.me link).
 */
export async function runDueApprovalReminders(nowMs: number = Date.now()): Promise<ReminderRunSummary> {
  if (isReminderCycleRunning) {
    return { checked: 0, tmRemindersSent: 0, principalRemindersSent: 0, details: [] };
  }

  isReminderCycleRunning = true;
  const summary: ReminderRunSummary = {
    checked: 0,
    tmRemindersSent: 0,
    principalRemindersSent: 0,
    details: [],
  };

  try {
    const settingsRows = await prisma.systemSetting.findMany({
      where: {
        key: {
          in: [
            'slaRemindersEnabled',
            'transportManagerEmail',
            'principalNotificationEmail',
            'transportManagerPhone',
            'principalPhone',
            'tmReminder24hTemplate',
            'principalReminder12hTemplate',
          ],
        },
      },
    });
    const map: Record<string, string> = {};
    for (const row of settingsRows) {
      map[row.key] = row.value;
    }

    if (map.slaRemindersEnabled === 'false') {
      summary.disabled = true;
      return summary;
    }

    const tmEmail = map.transportManagerEmail?.trim() || 'estate.admin@sairamce.edu.in';
    const principalEmail = map.principalNotificationEmail?.trim() || 'principal@sairamce.edu.in';
    const tmPhone = map.transportManagerPhone?.trim() || '9840112233';
    const principalPhone = map.principalPhone?.trim() || '';
    const tmTemplate = map.tmReminder24hTemplate?.trim() || DEFAULT_TM_REMINDER_24H_TEMPLATE;
    const principalTemplate = map.principalReminder12hTemplate?.trim() || DEFAULT_PRINCIPAL_REMINDER_12H_TEMPLATE;

    const clientPortalBase = (
      process.env.RENDER_EXTERNAL_URL ||
      process.env.CLIENT_URL ||
      'https://sairam-campus-transport-portal.onrender.com'
    )
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');

    const candidates = await prisma.booking.findMany({
      where: {
        status: { in: ['PENDING', 'PENDING_PRINCIPAL'] },
      },
      include: {
        vehicle: true,
        department: true,
        user: { select: { name: true, email: true } },
      },
    });

    summary.checked = candidates.length;

    const [adminUsers, principalUsers] = await Promise.all([
      prisma.user.findMany({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, status: 'ACTIVE' }, select: { id: true } }),
      prisma.user.findMany({ where: { role: 'PRINCIPAL', status: 'ACTIVE' }, select: { id: true } }),
    ]);

    for (const b of candidates) {
      const departureMs = parseIstDepartureMs(b.bookingDate, b.startTime);
      if (Number.isNaN(departureMs)) continue;

      const hoursLeft = (departureMs - nowMs) / 3600000;
      if (hoursLeft <= 0) continue; // Trip departure already passed

      const reviewUrl = `${clientPortalBase}/admin/pending?booking=${encodeURIComponent(b.bookingId)}`;
      const route = `${b.pickupLocation || 'Campus Main Gate 1'} -> ${b.dropLocation || 'Destination'}`;
      const vehicleName = b.vehicle
        ? `${b.vehicle.name} (${b.vehicle.registrationNo})`
        : 'Pending Assignment';
      const driverInfo = b.assignedDriverName
        ? `${b.assignedDriverName}${b.assignedDriverPhone ? ` (${b.assignedDriverPhone})` : ''}`
        : b.vehicle?.driverName || 'Assigned';

      const vars: Record<string, string> = {
        bookingId: b.bookingId,
        tripTitle: b.eventName,
        coordinatorName: b.coordinatorName || b.requestedBy,
        departureDate: b.bookingDate,
        departureTime: b.startTime,
        route,
        vehicleName,
        driverInfo,
        reviewUrl,
      };

      // Stage 1: <= 24h before departure and still PENDING
      if (b.status === 'PENDING' && !b.tmReminder24hSentAt && hoursLeft <= 24) {
        const messageText = interpolateTemplate(tmTemplate, vars);
        const waRes = await sendUrgentApprovalWhatsAppReminder(tmPhone, messageText);
        const emailSent = await sendUrgentReminderEmail({
          to: tmEmail,
          recipientRoleLabel: 'Transport Manager',
          bookingId: b.bookingId,
          subject: `[24H URGENT REMINDER] Pending Vehicle Allocation: ${b.eventName} [${b.bookingId}]`,
          messageText,
          reviewUrl,
          waMeUrl: waRes.waMeUrl,
        });

        await Promise.all(
          adminUsers.map((u) =>
            createNotification(
              u.id,
              `24H Urgent Approval Reminder: ${b.bookingId}`,
              `Trip "${b.eventName}" (${b.bookingDate} ${b.startTime}) departs in under 24 hours and still needs vehicle allocation.`,
              'WARNING'
            )
          )
        );

        await prisma.booking.update({
          where: { id: b.id },
          data: { tmReminder24hSentAt: new Date(nowMs) },
        });

        summary.tmRemindersSent += 1;
        summary.details.push({
          bookingId: b.bookingId,
          stage: 'TM_24H',
          emailSent,
          whatsappDispatched: waRes.whatsappDispatched,
          waMeUrl: waRes.waMeUrl,
          messageText,
        });
      }

      // Stage 2: <= 12h before departure and waiting for Principal (PENDING_PRINCIPAL)
      if (b.status === 'PENDING_PRINCIPAL' && !b.principalReminder12hSentAt && hoursLeft <= 12) {
        const messageText = interpolateTemplate(principalTemplate, vars);
        const waRes = await sendUrgentApprovalWhatsAppReminder(principalPhone, messageText);
        const emailSent = await sendUrgentReminderEmail({
          to: principalEmail,
          recipientRoleLabel: 'Principal',
          bookingId: b.bookingId,
          subject: `[12H URGENT REMINDER] Principal Approval Needed: ${b.eventName} [${b.bookingId}]`,
          messageText,
          reviewUrl,
          waMeUrl: waRes.waMeUrl,
        });

        await Promise.all(
          principalUsers.map((u) =>
            createNotification(
              u.id,
              `12H Urgent Approval Reminder: ${b.bookingId}`,
              `Trip "${b.eventName}" (${b.bookingDate} ${b.startTime}) departs in under 12 hours and awaits Principal final sanction.`,
              'WARNING'
            )
          )
        );

        await prisma.booking.update({
          where: { id: b.id },
          data: { principalReminder12hSentAt: new Date(nowMs) },
        });

        summary.principalRemindersSent += 1;
        summary.details.push({
          bookingId: b.bookingId,
          stage: 'PRINCIPAL_12H',
          emailSent,
          whatsappDispatched: waRes.whatsappDispatched,
          waMeUrl: waRes.waMeUrl,
          messageText,
        });
      }
    }

    return summary;
  } catch (err) {
    console.error('[ReminderService] Cycle error:', err);
    return summary;
  } finally {
    isReminderCycleRunning = false;
  }
}

export function startApprovalReminderScheduler(): void {
  // Initial check 15s after boot, then every 5 minutes
  setTimeout(() => {
    runDueApprovalReminders().catch(() => {});
  }, 15000);

  setInterval(() => {
    runDueApprovalReminders().catch(() => {});
  }, 5 * 60 * 1000);
}
