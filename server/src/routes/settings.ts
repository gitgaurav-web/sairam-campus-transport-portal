import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logActivity } from '../utils/helpers';
import { apiMutationRateLimiter, authRateLimiter } from '../middleware/rateLimiter';
import { sendEmailOtpCode } from '../utils/emailService';
import {
  RECIPIENT_EMAIL_KEYS,
  validateEmailWithDomainCheck,
  createEmailOtpChallenge,
  clearEmailOtpChallenge,
  verifyEmailOtpChallenge,
} from '../utils/emailVerification';

const router = Router();

export const DEFAULT_BOOKING_TERMS = [
  'Institutional vehicles (Cars, Buses, Vans) are exclusively for authorized academic, research, sports, or official college visits.',
  'Only official requests forwarded with HOD approval and faculty coordinator undertaking will be confirmed by Transport Office.',
  'Drivers must NOT be instructed to exceed speed governor limits (Max 40-60 km/h as per campus and state RTO regulations).',
  'Smoking, consumption of alcohol, or hazardous items inside campus vehicles is strictly prohibited and subject to disciplinary action.',
  'Faculty coordinator traveling must verify passenger headcount before departure and upon return at Campus Security Gate 1.',
  'Toll receipts, parking vouchers, and fuel slips must be certified by the Faculty Coordinator and submitted to Accounts within 48 hours.',
  'Night halts require prior written sanction from the Principal / Transport Officer during booking requisition.',
  'In the event of road breakdown or emergency, immediately notify the Central Transport Helpdesk and Security Gate Control.',
];

export const DEFAULT_EMAIL_GUIDELINES = [
  'Security Gate Pass: Present the digital or printed QR Gate Pass at College Gate 1 security before vehicle departure.',
  'Driver Trip Sheet: Faculty coordinator must verify start and closing odometer readings on the driver trip log.',
  'Student List: Submit a signed student nominal roll with guardian contact numbers to Campus Security before boarding.',
  'Emergency Helpline: College Central Security: 080-27830221 / Transport Officer: +91 98765 00014.',
];

export const EMAIL_SETTING_KEYS = [
  'emailHeaderTitle',
  'emailHeaderSubtitle',
  'emailApprovedHeadline',
  'emailApprovedMessage',
  'emailPendingHeadline',
  'emailPendingMessage',
  'emailRejectedHeadline',
  'emailRejectedMessage',
  'emailCancelledHeadline',
  'emailCancelledMessage',
  'emailGuidelinesTitle',
  'emailFacultyGuidelines',
  'emailFooterLine1',
  'emailFooterLine2',
];

export const ALLOWED_SETTING_KEYS = new Set([
  'siteName',
  'institutionName',
  'contactEmail',
  'contactPhone',
  'address',
  'academicSession',
  'accreditationText',
  'allowedEmailDomain',
  'minAdvanceNoticeDays',
  'maxAdvanceNoticeDays',
  'requireAdminApproval',
  'requireUserApproval',
  'allowWeekendBookings',
  'allowHolidayBookings',
  'emailNotificationsEnabled',
  'publicUpcomingDisplay',
  'customEquipmentCatalog',
  'transportManagerEmail',
  'principalNotificationEmail',
  'messManagerNotificationEmail',
  'iqacNotificationEmail',
  'storeNotificationEmail',
  'bookingTermsAndConditions',
  ...EMAIL_SETTING_KEYS,
]);

// GET /api/settings - retrieve public/configured settings
router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const list = await prisma.systemSetting.findMany();
    const settingsMap: Record<string, string> = {
      siteName: 'Sri Sairam Campus Transport Portal',
      institutionName: 'Sri Sairam College of Engineering',
      contactEmail: 'info@sairamce.edu.in',
      contactPhone: '080-27830221',
      address: 'Sai Leo Nagar, Guddanahalli Village, Samandur Post, Anekal, Bengaluru, Karnataka - 562106',
      academicSession: 'Academic Session 2026-27',
      accreditationText: 'Approved by AICTE · Affiliated to VTU Belagavi · NAAC Accredited',
      allowedEmailDomain: '',
      minAdvanceNoticeDays: '0',
      maxAdvanceNoticeDays: '90',
      requireAdminApproval: 'true',
      requireUserApproval: 'true',
      allowWeekendBookings: 'true',
      allowHolidayBookings: 'false',
      emailNotificationsEnabled: 'true',
      publicUpcomingDisplay: 'EVENT_TITLE', // 'EVENT_TITLE' | 'DEPARTMENT_EVENT' | 'RESERVED_SLOT'
      customEquipmentCatalog: '',
      transportManagerEmail: 'estate.admin@sairamce.edu.in',
      principalNotificationEmail: 'principal@sairamce.edu.in',
      messManagerNotificationEmail: 'mess@sairamce.edu.in',
      iqacNotificationEmail: 'iqac@sairamce.edu.in',
      storeNotificationEmail: 'store@sairamce.edu.in',
      bookingTermsAndConditions: JSON.stringify(DEFAULT_BOOKING_TERMS),
      emailHeaderTitle: 'SRI SAIRAM COLLEGE OF ENGINEERING',
      emailHeaderSubtitle: 'Central Transport Office • Institutional Fleet & Vehicle Portal',
      emailApprovedHeadline: 'Your Vehicle Reservation & Gate Pass is Approved!',
      emailApprovedMessage: 'Great news! Your campus vehicle booking for {vehicleName} has been approved by the Transport Office. Your official Transport Security Gate Pass & Driver Trip Sheet is attached.',
      emailPendingHeadline: 'Vehicle Requisition Received & Under Review',
      emailPendingMessage: 'Thank you for submitting your transport requisition. Your booking request for {vehicleName} has been received and is currently under review by the Central Transport Desk.',
      emailRejectedHeadline: 'Vehicle Requisition Could Not Be Approved',
      emailRejectedMessage: 'We regret to inform you that your vehicle requisition for {vehicleName} on {bookingDate} could not be approved at this time.',
      emailCancelledHeadline: 'Vehicle Reservation Cancelled',
      emailCancelledMessage: 'This is to inform you that your reservation for {vehicleName} on {bookingDate} has been cancelled. The vehicle has been restored to the active fleet roster.',
      emailGuidelinesTitle: 'Important Guidelines for Traveling Coordinator:',
      emailFacultyGuidelines: JSON.stringify(DEFAULT_EMAIL_GUIDELINES),
      emailFooterLine1: 'Central Transport Logistics Office • Sri Sairam College of Engineering',
      emailFooterLine2: 'Sai Leo Nagar, Guddanahalli Village, Anekal, Bengaluru, Karnataka • Transport Desk: transport@sairamce.edu.in',
    };

    for (const item of list) {
      if (ALLOWED_SETTING_KEYS.has(item.key)) {
        settingsMap[item.key] = item.value;
      }
    }

    const verifiedRow = list.find((item) => item.key === 'verifiedNotificationEmails');
    settingsMap.verifiedNotificationEmails = verifiedRow?.value || '{}';

    res.json(settingsMap);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve settings.' });
  }
});

// POST /api/settings/email-otp/send - Validate domain/MX & send 6-digit OTP to recipient inbox
router.post(
  '/email-otp/send',
  authenticate,
  requireRole('ADMIN', 'SUPER_ADMIN'),
  authRateLimiter,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const key = String(req.body?.key || '').trim();
      const rawEmail = String(req.body?.email || '').trim();

      const recipientLabel = RECIPIENT_EMAIL_KEYS[key];
      if (!recipientLabel) {
        res.status(400).json({ error: 'Invalid recipient email field key.' });
        return;
      }

      const domainCheck = await validateEmailWithDomainCheck(rawEmail);
      if (!domainCheck.valid) {
        res.status(400).json({ error: domainCheck.error });
        return;
      }

      const otp = createEmailOtpChallenge(key, domainCheck.normalizedEmail);
      const result = await sendEmailOtpCode({
        to: domainCheck.normalizedEmail,
        recipientLabel,
        otp,
      });

      if (!result.delivered) {
        clearEmailOtpChallenge(key, domainCheck.normalizedEmail);
        res.status(502).json({
          error: result.error || `Failed to send verification OTP to ${domainCheck.normalizedEmail}.`,
        });
        return;
      }

      res.json({
        message: `6-digit verification OTP sent to ${domainCheck.normalizedEmail}. Check the inbox (expires in 10 mins).`,
        email: domainCheck.normalizedEmail,
      });
    } catch (error: any) {
      console.error('[EMAIL OTP SEND ERROR]:', error);
      res.status(500).json({ error: 'Failed to dispatch verification OTP.' });
    }
  }
);

// POST /api/settings/email-otp/verify - Verify 6-digit OTP and mark email inbox verified in DB
router.post(
  '/email-otp/verify',
  authenticate,
  requireRole('ADMIN', 'SUPER_ADMIN'),
  apiMutationRateLimiter,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const key = String(req.body?.key || '').trim();
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      const otp = String(req.body?.otp || '').trim();

      const recipientLabel = RECIPIENT_EMAIL_KEYS[key];
      if (!recipientLabel) {
        res.status(400).json({ error: 'Invalid recipient email field key.' });
        return;
      }

      if (!/^\d{6}$/.test(otp)) {
        res.status(400).json({ error: 'Please enter the exact 6-digit numeric OTP sent to the email inbox.' });
        return;
      }

      const check = verifyEmailOtpChallenge(key, cleanEmail, otp);
      if (!check.verified) {
        res.status(400).json({ error: check.error });
        return;
      }

      const existingRow = await prisma.systemSetting.findUnique({
        where: { key: 'verifiedNotificationEmails' },
      });
      let verifiedMap: Record<string, string> = {};
      if (existingRow?.value) {
        try {
          verifiedMap = JSON.parse(existingRow.value) || {};
        } catch {
          verifiedMap = {};
        }
      }
      verifiedMap[key] = cleanEmail;
      const serializedMap = JSON.stringify(verifiedMap);

      await prisma.$transaction([
        prisma.systemSetting.upsert({
          where: { key: 'verifiedNotificationEmails' },
          update: { value: serializedMap },
          create: { key: 'verifiedNotificationEmails', value: serializedMap },
        }),
        prisma.systemSetting.upsert({
          where: { key },
          update: { value: cleanEmail },
          create: { key, value: cleanEmail },
        }),
      ]);

      await logActivity(
        req.user!.id,
        'VERIFY_NOTIFICATION_EMAIL',
        'SYSTEM_SETTING',
        null,
        `Verified OTP for ${recipientLabel}: ${cleanEmail}`
      );

      res.json({
        message: `${recipientLabel} (${cleanEmail}) verified and saved!`,
        key,
        email: cleanEmail,
        verifiedNotificationEmails: serializedMap,
      });
    } catch (error) {
      console.error('[EMAIL OTP VERIFY ERROR]:', error);
      res.status(500).json({ error: 'Failed to verify OTP code.' });
    }
  }
);

// PUT /api/settings - update settings (Admin only with strict allowlisting and validation)
router.put('/', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const updates = { ...(req.body as Record<string, any>) };
    delete updates.verifiedNotificationEmails;

    if (!updates || typeof updates !== 'object') {
      res.status(400).json({ error: 'Invalid settings payload. Expected an object.' });
      return;
    }

    // 1. Validate keys against allowlist
    for (const key of Object.keys(updates)) {
      if (!ALLOWED_SETTING_KEYS.has(key)) {
        res.status(400).json({ error: `Invalid setting key '${key}'. Not in allowed configuration keys.` });
        return;
      }
    }

    // 1.1 Super Admin only permission check for bookingTermsAndConditions
    if (updates.bookingTermsAndConditions !== undefined) {
      if (req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: 'Permission Denied: Only Super Admin (IQAC) is authorized to modify Facility Booking Terms & Conditions.',
        });
        return;
      }

      try {
        const parsed = typeof updates.bookingTermsAndConditions === 'string'
          ? JSON.parse(updates.bookingTermsAndConditions)
          : updates.bookingTermsAndConditions;

        if (!Array.isArray(parsed) || parsed.length === 0) {
          res.status(400).json({ error: 'bookingTermsAndConditions must be a non-empty array of rules.' });
          return;
        }

        const cleaned = parsed.map((item: any) => String(item).trim()).filter(Boolean);
        if (cleaned.length === 0) {
          res.status(400).json({ error: 'At least one valid term or condition rule is required.' });
          return;
        }

        updates.bookingTermsAndConditions = JSON.stringify(cleaned);
      } catch {
        res.status(400).json({ error: 'Invalid format for bookingTermsAndConditions. Must be a valid JSON array of strings.' });
        return;
      }
    }

    // 1.2 Super Admin only permission check for email templates
    const hasEmailUpdate = EMAIL_SETTING_KEYS.some((k) => updates[k] !== undefined);
    if (hasEmailUpdate) {
      if (req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: 'Permission Denied: Only Super Admin (IQAC) is authorized to customize email templates and content.',
        });
        return;
      }

      if (updates.emailFacultyGuidelines !== undefined) {
        try {
          const parsed = typeof updates.emailFacultyGuidelines === 'string'
            ? JSON.parse(updates.emailFacultyGuidelines)
            : updates.emailFacultyGuidelines;
          if (Array.isArray(parsed)) {
            const cleaned = parsed.map((item: any) => String(item).trim()).filter(Boolean);
            updates.emailFacultyGuidelines = JSON.stringify(cleaned);
          }
        } catch {
          // Keep as string
        }
      }
    }

    // 2. Validate boolean settings strictly
    const booleanKeys = [
      'requireAdminApproval',
      'requireUserApproval',
      'allowWeekendBookings',
      'allowHolidayBookings',
      'emailNotificationsEnabled',
    ];
    for (const bKey of booleanKeys) {
      if (updates[bKey] !== undefined) {
        const valStr = String(updates[bKey]).trim().toLowerCase();
        if (valStr !== 'true' && valStr !== 'false') {
          res.status(400).json({ error: `${bKey} must be a boolean ('true' or 'false').` });
          return;
        }
        updates[bKey] = valStr;
      }
    }

    // 2.1 Validate public upcoming display privacy mode
    if (updates.publicUpcomingDisplay !== undefined) {
      const allowedModes = ['EVENT_TITLE', 'DEPARTMENT_EVENT', 'RESERVED_SLOT'];
      if (!allowedModes.includes(String(updates.publicUpcomingDisplay))) {
        res.status(400).json({
          error: `publicUpcomingDisplay must be one of: ${allowedModes.join(', ')}.`,
        });
        return;
      }
    }

    // 2.2 Validate academic session, accreditation, and domain restrictions
    if (updates.academicSession !== undefined) {
      const sessStr = String(updates.academicSession).trim();
      if (sessStr.length > 80) {
        res.status(400).json({ error: 'academicSession must be at most 80 characters.' });
        return;
      }
      updates.academicSession = sessStr;
    }

    if (updates.accreditationText !== undefined) {
      const accStr = String(updates.accreditationText).trim();
      if (accStr.length > 250) {
        res.status(400).json({ error: 'accreditationText must be at most 250 characters.' });
        return;
      }
      updates.accreditationText = accStr;
    }

    if (updates.allowedEmailDomain !== undefined) {
      const domStr = String(updates.allowedEmailDomain).trim().toLowerCase().replace(/^@/, '');
      if (domStr.length > 100) {
        res.status(400).json({ error: 'allowedEmailDomain must be at most 100 characters.' });
        return;
      }
      updates.allowedEmailDomain = domStr;
    }

    // 3. Validate notice day numerical ranges strictly (reject non-digits like '2abc')
    if (updates.minAdvanceNoticeDays !== undefined) {
      const minStr = String(updates.minAdvanceNoticeDays).trim();
      if (!/^\d+$/.test(minStr)) {
        res.status(400).json({ error: 'minAdvanceNoticeDays must be a non-negative integer between 0 and 365.' });
        return;
      }
      const minDays = parseInt(minStr, 10);
      if (minDays < 0 || minDays > 365) {
        res.status(400).json({ error: 'minAdvanceNoticeDays must be an integer between 0 and 365.' });
        return;
      }
      updates.minAdvanceNoticeDays = String(minDays);
    }

    if (updates.maxAdvanceNoticeDays !== undefined) {
      const maxStr = String(updates.maxAdvanceNoticeDays).trim();
      if (!/^\d+$/.test(maxStr)) {
        res.status(400).json({ error: 'maxAdvanceNoticeDays must be a positive integer between 1 and 730.' });
        return;
      }
      const maxDays = parseInt(maxStr, 10);
      if (maxDays < 1 || maxDays > 730) {
        res.status(400).json({ error: 'maxAdvanceNoticeDays must be an integer between 1 and 730.' });
        return;
      }
      updates.maxAdvanceNoticeDays = String(maxDays);
    }

    // 4. Validate relative relation (min <= max)
    if (updates.minAdvanceNoticeDays !== undefined || updates.maxAdvanceNoticeDays !== undefined) {
      const currentList = await prisma.systemSetting.findMany();
      const currentMap: Record<string, string> = { minAdvanceNoticeDays: '1', maxAdvanceNoticeDays: '90' };
      for (const item of currentList) currentMap[item.key] = item.value;

      const effectiveMin = parseInt(String(updates.minAdvanceNoticeDays ?? currentMap.minAdvanceNoticeDays), 10);
      const effectiveMax = parseInt(String(updates.maxAdvanceNoticeDays ?? currentMap.maxAdvanceNoticeDays), 10);

      if (effectiveMin > effectiveMax) {
        res.status(400).json({
          error: `minAdvanceNoticeDays (${effectiveMin}) cannot be greater than maxAdvanceNoticeDays (${effectiveMax}).`,
        });
        return;
      }
    }

    // 4.1 Validate Notification Recipient Emails (Syntax + Typo/MX Check + OTP Verification when changed)
    const recipientDefaultFallbacks: Record<string, string> = {
      transportManagerEmail: 'estate.admin@sairamce.edu.in',
      principalNotificationEmail: 'principal@sairamce.edu.in',
      messManagerNotificationEmail: 'mess@sairamce.edu.in',
    };
    const touchedRecipientKeys = Object.keys(RECIPIENT_EMAIL_KEYS).filter((k) => updates[k] !== undefined);
    if (touchedRecipientKeys.length > 0) {
      const dbRows = await prisma.systemSetting.findMany({
        where: { key: { in: [...Object.keys(RECIPIENT_EMAIL_KEYS), 'verifiedNotificationEmails'] } },
      });
      const dbMap = Object.fromEntries(dbRows.map((r) => [r.key, r.value]));
      let verifiedMap: Record<string, string> = {};
      if (dbMap.verifiedNotificationEmails) {
        try {
          verifiedMap = JSON.parse(dbMap.verifiedNotificationEmails) || {};
        } catch {
          verifiedMap = {};
        }
      }

      for (const rKey of touchedRecipientKeys) {
        const rawEmail = String(updates[rKey]).trim().toLowerCase();
        const isOptionalMess = rKey === 'messManagerNotificationEmail';
        if (!rawEmail) {
          if (isOptionalMess) {
            updates[rKey] = '';
            continue;
          }
          res.status(400).json({ error: `${RECIPIENT_EMAIL_KEYS[rKey]} is required.` });
          return;
        }

        const domainCheck = await validateEmailWithDomainCheck(rawEmail);
        if (!domainCheck.valid) {
          res.status(400).json({ error: `${RECIPIENT_EMAIL_KEYS[rKey]}: ${domainCheck.error}` });
          return;
        }

        const currentStored = (dbMap[rKey] || recipientDefaultFallbacks[rKey] || '').trim().toLowerCase();
        if (domainCheck.normalizedEmail !== currentStored && verifiedMap[rKey] !== domainCheck.normalizedEmail) {
          res.status(400).json({
            error: `Please verify "${domainCheck.normalizedEmail}" with a 6-digit OTP before saving ${RECIPIENT_EMAIL_KEYS[rKey]}.`,
          });
          return;
        }

        updates[rKey] = domainCheck.normalizedEmail;
      }
    }

    // 4. Upsert validated settings
    for (const [key, value] of Object.entries(updates)) {
      await prisma.systemSetting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      });
    }

    await logActivity(req.user!.id, 'UPDATE_SETTINGS', 'SYSTEM_SETTING', null, 'Updated system settings');

    res.json({ message: 'Settings updated successfully.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save settings.' });
  }
});

export default router;
