import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logActivity } from '../utils/helpers';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { validateAllowedEmail } from '../utils/emailDomainPolicy';
import { sendUrgentReminderEmail, isLiveEmailConfigured, deliverOutboundEmail, buildCollegeEmailHeaderHtml } from '../utils/emailService';

const RECIPIENT_EMAIL_LABELS: Record<string, string> = {
  transportManagerEmail: 'Transport Manager Alert Email',
  principalNotificationEmail: 'Principal Approval Copy Email',
  cooNotificationEmail: 'COO Approval Copy Email',
  messManagerNotificationEmail: 'Mess / Food Manager Email',
  storeNotificationEmail: 'Store Manager Email',
  iqacNotificationEmail: 'IQAC Archive Email',
};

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

export const DEFAULT_TM_REMINDER_24H_TEMPLATE = `🚨 *URGENT TRANSPORT APPROVAL REMINDER (24H LEFT)* 🚨

Dear Transport Manager,
The following campus vehicle requisition is still *PENDING* your vehicle & driver allocation, and the trip is scheduled in less than 24 hours:

🔖 *Booking ID:* {bookingId}
📌 *Trip Title:* {tripTitle}
👤 *Requested By:* {coordinatorName}
📅 *Departure:* {departureDate} at {departureTime}
📍 *Route:* {route}

⏳ *Action Required:* Please assign an available vehicle & driver immediately and forward to the Principal:
🔗 {reviewUrl}

— Sri Sairam Campus Transport Desk`;

export const DEFAULT_PRINCIPAL_REMINDER_12H_TEMPLATE = `🏛️ *URGENT PRINCIPAL APPROVAL REMINDER (12H LEFT)* 🏛️

Respected Principal Sir/Madam,
The following vehicle requisition has been allocated a fleet unit by the Transport Manager, and is awaiting your final sanction with less than 12 hours remaining before departure:

🔖 *Booking ID:* {bookingId}
📌 *Trip Title:* {tripTitle}
👤 *Requested By:* {coordinatorName}
📅 *Departure:* {departureDate} at {departureTime}
📍 *Route:* {route}
🚌 *Allocated Unit:* {vehicleName} (Driver: {driverInfo})

⏳ *Action Required:* Please review and grant final Approval or Rejection as soon as possible:
🔗 {reviewUrl}

— Sri Sairam Campus Transport Desk`;

export interface FoodMenuCatalog {
  morning: string[];
  lunch: string[];
  dinner: string[];
}

export const DEFAULT_FOOD_MENU_CATALOG: FoodMenuCatalog = {
  morning: ['Idli, Vada & Sambar', 'Ven Pongal & Chutney'],
  lunch: ['Lemon Rice & Curd Rice', 'Veg Meals (Chapati, Rice & Sambar)'],
  dinner: ['Chapati & Paneer Kurma', 'Veg Pulao & Raita'],
};

export const DEFAULT_STORE_ITEMS_CATALOG: string[] = [
  'College Banner & Standee',
  'PA System / Cordless Mic',
  '20L Drinking Water Cans (2 Nos)',
  'First Aid & Medical Box',
  'Chief Guest Mementos / Bouquets',
];

const normalizeStoreItemsCatalog = (raw: any): string[] | null => {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const rawArr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : null;
    if (!rawArr) return null;
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const entry of rawArr) {
      const val = String(entry || '').trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(val);
      if (cleaned.length >= 40) break;
    }
    return cleaned.length ? cleaned : null;
  } catch {
    return null;
  }
};

const normalizeFoodMenuCatalog = (raw: any): FoodMenuCatalog | null => {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') return null;
    const cleanList = (arr: any) =>
      Array.isArray(arr)
        ? Array.from(new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 30)
        : [];
    const morning = cleanList(parsed.morning);
    const lunch = cleanList(parsed.lunch);
    const dinner = cleanList(parsed.dinner);
    return {
      morning: morning.length ? morning : [...DEFAULT_FOOD_MENU_CATALOG.morning],
      lunch: lunch.length ? lunch : [...DEFAULT_FOOD_MENU_CATALOG.lunch],
      dinner: dinner.length ? dinner : [...DEFAULT_FOOD_MENU_CATALOG.dinner],
    };
  } catch {
    return null;
  }
};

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
  'foodMenuCatalog',
  'storeItemsCatalog',
  'transportManagerEmail',
  'principalNotificationEmail',
  'cooNotificationEmail',
  'messManagerNotificationEmail',
  'messManagerPhone',
  'iqacNotificationEmail',
  'storeNotificationEmail',
  'slaRemindersEnabled',
  'transportManagerPhone',
  'principalPhone',
  'tmReminder24hTemplate',
  'principalReminder12hTemplate',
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
      foodMenuCatalog: JSON.stringify(DEFAULT_FOOD_MENU_CATALOG),
      storeItemsCatalog: JSON.stringify(DEFAULT_STORE_ITEMS_CATALOG),
      transportManagerEmail: 'estate.admin@sairamce.edu.in',
      principalNotificationEmail: 'principal@sairamce.edu.in',
      cooNotificationEmail: 'coo@sairamce.edu.in',
      messManagerNotificationEmail: 'mess@sairamce.edu.in',
      messManagerPhone: '',
      iqacNotificationEmail: 'iqac@sairamce.edu.in',
      storeNotificationEmail: 'store@sairamce.edu.in',
      slaRemindersEnabled: 'true',
      transportManagerPhone: '9840112233',
      principalPhone: '',
      tmReminder24hTemplate: DEFAULT_TM_REMINDER_24H_TEMPLATE,
      principalReminder12hTemplate: DEFAULT_PRINCIPAL_REMINDER_12H_TEMPLATE,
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

    res.json(settingsMap);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve settings.' });
  }
});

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

    // 1.1 Master Admin & Transport Manager permission check for bookingTermsAndConditions (Option B)
    if (updates.bookingTermsAndConditions !== undefined) {
      if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role || '')) {
        res.status(403).json({
          error: 'Permission Denied: Only Master Admin or Transport Manager can modify Facility Booking Terms & Conditions.',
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

    // 1.2 Master Admin & Transport Manager permission check for email templates (Option B)
    const hasEmailUpdate = EMAIL_SETTING_KEYS.some((k) => updates[k] !== undefined);
    if (hasEmailUpdate) {
      if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role || '')) {
        res.status(403).json({
          error: 'Permission Denied: Only Master Admin or Transport Manager can customize email templates and content.',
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

    if (updates.foodMenuCatalog !== undefined) {
      const normalizedMenu = normalizeFoodMenuCatalog(updates.foodMenuCatalog);
      if (!normalizedMenu) {
        res.status(400).json({ error: 'foodMenuCatalog must be a valid { morning, lunch, dinner } object.' });
        return;
      }
      updates.foodMenuCatalog = JSON.stringify(normalizedMenu);
    }

    if (updates.storeItemsCatalog !== undefined) {
      const normalizedStore = normalizeStoreItemsCatalog(updates.storeItemsCatalog);
      if (!normalizedStore) {
        res.status(400).json({ error: 'storeItemsCatalog must be a non-empty array of store item names.' });
        return;
      }
      updates.storeItemsCatalog = JSON.stringify(normalizedStore);
    }

    // 2. Validate boolean settings strictly
    const booleanKeys = [
      'requireAdminApproval',
      'requireUserApproval',
      'allowWeekendBookings',
      'allowHolidayBookings',
      'emailNotificationsEnabled',
      'slaRemindersEnabled',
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

    // 4.1 Validate Notification Recipient Emails (Strictly @sairamce.edu.in + testing @gmail.com only; no OTP needed)
    const touchedRecipientKeys = Object.keys(RECIPIENT_EMAIL_LABELS).filter((k) => updates[k] !== undefined);
    if (touchedRecipientKeys.length > 0) {
      const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
      const configuredPrimary = updates.allowedEmailDomain ?? domainSetting?.value;

      for (const rKey of touchedRecipientKeys) {
        const rawEmail = String(updates[rKey]).trim().toLowerCase();
        const isOptional = rKey === 'messManagerNotificationEmail' || rKey === 'storeNotificationEmail';
        if (!rawEmail) {
          if (isOptional) {
            updates[rKey] = '';
            continue;
          }
          res.status(400).json({ error: `${RECIPIENT_EMAIL_LABELS[rKey]} is required.` });
          return;
        }

        const domainCheck = validateAllowedEmail(rawEmail, configuredPrimary);
        if (!domainCheck.valid) {
          res.status(400).json({ error: `${RECIPIENT_EMAIL_LABELS[rKey]}: ${domainCheck.error}` });
          return;
        }

        updates[rKey] = domainCheck.normalizedEmail;
      }
    }

    if (updates.messManagerPhone !== undefined) {
      const cleanPhone = String(updates.messManagerPhone).trim();
      if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 10) {
        res.status(400).json({ error: 'Food / Mess Manager Mobile must be a valid 10+ digit phone number.' });
        return;
      }
      updates.messManagerPhone = cleanPhone;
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

// PUT /api/settings/food-menu - Update editable Morning/Lunch/Dinner menu catalog (Admin, Transport Manager, or COO)
router.put(
  '/food-menu',
  authenticate,
  requireRole('ADMIN', 'SUPER_ADMIN', 'EXECUTIVE'),
  apiMutationRateLimiter,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const rawMenu = req.body?.foodMenuCatalog ?? req.body;
      const normalizedMenu = normalizeFoodMenuCatalog(rawMenu);
      if (!normalizedMenu) {
        res.status(400).json({ error: 'Please provide valid morning, lunch, and dinner food item lists.' });
        return;
      }

      const serialized = JSON.stringify(normalizedMenu);
      await prisma.systemSetting.upsert({
        where: { key: 'foodMenuCatalog' },
        update: { value: serialized },
        create: { key: 'foodMenuCatalog', value: serialized },
      });

      await logActivity(
        req.user!.id,
        'UPDATE_FOOD_MENU',
        'SYSTEM_SETTING',
        null,
        `Updated Food Menu Catalog (${normalizedMenu.morning.length} Morning, ${normalizedMenu.lunch.length} Lunch, ${normalizedMenu.dinner.length} Dinner items)`
      );

      res.json({
        message: 'Food & Mess menu catalog updated successfully!',
        foodMenuCatalog: serialized,
        menu: normalizedMenu,
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update food menu catalog.' });
    }
  }
);

// PUT /api/settings/store-items - Update editable Store / Logistics quick-pick options (College Admin & Transport Admin)
router.put(
  '/store-items',
  authenticate,
  requireRole('ADMIN', 'SUPER_ADMIN'),
  apiMutationRateLimiter,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const rawItems = req.body?.storeItemsCatalog ?? req.body?.items ?? req.body;
      const normalizedStore = normalizeStoreItemsCatalog(rawItems);
      if (!normalizedStore) {
        res.status(400).json({ error: 'Please provide at least one valid Store / Logistics item.' });
        return;
      }

      const serialized = JSON.stringify(normalizedStore);
      await prisma.systemSetting.upsert({
        where: { key: 'storeItemsCatalog' },
        update: { value: serialized },
        create: { key: 'storeItemsCatalog', value: serialized },
      });

      await logActivity(
        req.user!.id,
        'UPDATE_STORE_CATALOG',
        'SYSTEM_SETTING',
        null,
        `Updated Store / Logistics Items Catalog (${normalizedStore.length} items)`
      );

      res.json({
        message: 'Store / Logistics catalog updated successfully!',
        storeItemsCatalog: serialized,
        items: normalizedStore,
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update store catalog.' });
    }
  }
);

// POST /api/settings/test-email - Send an instant live SMTP verification email (Master Admin / Transport Manager)
router.post('/test-email', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rawTarget = String(req.body?.to || req.user?.email || '').trim().toLowerCase();
    const check = validateAllowedEmail(rawTarget);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const emailStatus = isLiveEmailConfigured();
    const msgText = `Hello ${req.user?.name || 'Admin'},\n\nThis is a live verification test sent from the Sri Sairam Campus Transport Portal Admin Control Center.\n\nBrevo HTTPS API: ${emailStatus.brevoConfigured ? 'ACTIVE (Free 300/day)' : 'Not Configured'}\nGmail SMTP: ${emailStatus.smtpConfigured ? 'ACTIVE' : 'Not Configured'}\nTested By: ${req.user?.email}\nTimestamp: ${new Date().toISOString()}`;

    const result = await deliverOutboundEmail({
      to: check.normalizedEmail,
      subject: 'Sri Sairam Transport Portal — System Handover Email Health Test',
      text: msgText,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 640px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; background: #ffffff;">
          ${buildCollegeEmailHeaderHtml({
            title: 'System Handover Email Health Test',
            subtitle: 'Central Transport & Fleet Control Center',
            gradientCss: 'background: linear-gradient(135deg, #0f2b5c, #1d4ed8);',
          })}
          <div style="padding: 24px;">
            <pre style="white-space: pre-wrap; font-family: inherit; font-size: 14px; line-height: 1.6; color: #1e293b; margin: 0;">${msgText}</pre>
          </div>
          <div style="background: #f8fafc; padding: 14px 24px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #64748b;">
            Sri Sairam College of Engineering — Campus Fleet &amp; Transport Control Center
          </div>
        </div>
      `,
    });

    await logActivity(req.user!.id, 'TEST_SMTP_EMAIL', 'SYSTEM_SETTING', null, `Tested email dispatch to ${check.normalizedEmail} (channel=${result.channel}, delivered=${result.delivered})`);

    if (!result.delivered) {
      res.status(502).json({
        success: false,
        ...emailStatus,
        channel: result.channel,
        error: `Email delivery failed via ${result.channel}: ${result.error || 'Connection or auth error'}. Configure BREVO_API_KEY (HTTPS port 443) or check SMTP credentials.`,
      });
      return;
    }

    res.json({
      success: true,
      ...emailStatus,
      channel: result.channel,
      to: check.normalizedEmail,
      message: emailStatus.anyConfigured
        ? `Live test email dispatched via ${result.channel} to ${check.normalizedEmail}.`
        : `Neither BREVO_API_KEY nor SMTP credentials configured on server (simulated log written for ${check.normalizedEmail}).`,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to run SMTP test.' });
  }
});

export default router;
