import nodemailer, { Transporter } from 'nodemailer';
import path from 'path';
import fs from 'fs';
import { prisma } from '../prisma';
import { generateBookingPdfBuffer, BookingPdfData } from './pdfGenerator';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST?.trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER?.trim();
  let pass = process.env.SMTP_PASS?.trim();
  if (host && host.includes('gmail.com') && pass) {
    pass = pass.replace(/\s+/g, '');
  }

  if (host && user && pass) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: {
        user,
        pass,
      },
    });
    return transporter;
  }

  return null;
}

export function isLiveEmailConfigured(): { brevoConfigured: boolean; smtpConfigured: boolean; anyConfigured: boolean } {
  const brevoConfigured = Boolean(process.env.BREVO_API_KEY?.trim());
  const smtpConfigured = Boolean(
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  );
  return {
    brevoConfigured,
    smtpConfigured,
    anyConfigured: brevoConfigured || smtpConfigured,
  };
}

function parseFromHeader(fromHeader: string): { name: string; email: string } {
  const match = fromHeader.match(/^(.*?)<([^>]+)>/);
  if (match) {
    return {
      name: match[1].trim().replace(/^"|"$/g, '') || 'Sri Sairam Transport Desk',
      email: match[2].trim(),
    };
  }
  return {
    name: 'Sri Sairam Transport Desk',
    email: process.env.BREVO_SENDER_EMAIL?.trim() || process.env.SMTP_USER?.trim() || 'transport@sairamce.edu.in',
  };
}

/**
 * Dual Free Email Delivery:
 * 1) Brevo HTTPS REST API (Port 443 — 300/day FREE, never blocked on Render Free Plan)
 * 2) Gmail / Custom Nodemailer SMTP fallback
 */
export async function deliverOutboundEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: any[];
}): Promise<{ delivered: boolean; channel: 'BREVO' | 'SMTP' | 'SIMULATED'; error?: string }> {
  const fromAddress =
    process.env.SMTP_FROM?.trim() ||
    (process.env.BREVO_SENDER_EMAIL?.trim()
      ? `Sri Sairam Transport Desk <${process.env.BREVO_SENDER_EMAIL.trim()}>`
      : 'Sri Sairam Transport Desk <transport@sairamce.edu.in>');

  let brevoError: string | undefined;
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    try {
      const sender = parseFromHeader(fromAddress);
      if (process.env.BREVO_SENDER_EMAIL?.trim()) {
        sender.email = process.env.BREVO_SENDER_EMAIL.trim();
      }
      const toList = opts.to
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean)
        .map((email) => ({ email }));

      const brevoAttachments = (opts.attachments || [])
        .filter((a) => Buffer.isBuffer(a?.content) && a?.filename)
        .map((a) => ({
          name: a.filename,
          content: (a.content as Buffer).toString('base64'),
        }));

      const payload: any = {
        sender,
        to: toList,
        subject: opts.subject,
        htmlContent: opts.html,
      };
      if (opts.text) payload.textContent = opts.text;
      if (brevoAttachments.length > 0) payload.attachment = brevoAttachments;

      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (resp.ok) {
        console.log(`[EmailService:BREVO] Delivered "${opts.subject}" to [${opts.to}]`);
        return { delivered: true, channel: 'BREVO' };
      } else {
        const errBody = await resp.text().catch(() => '');
        brevoError = `Brevo HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`;
        console.warn(`[EmailService:BREVO] Non-OK (${resp.status}): ${errBody}`);
      }
    } catch (brevoErr: any) {
      brevoError = brevoErr?.message || 'Brevo network request failed';
      console.warn('[EmailService:BREVO] Request failed, trying SMTP fallback:', brevoErr);
    }
  }

  const activeTransporter = getTransporter();
  if (activeTransporter) {
    try {
      await activeTransporter.sendMail({
        from: fromAddress,
        to: opts.to,
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
        attachments: opts.attachments,
      });
      console.log(`[EmailService:SMTP] Delivered "${opts.subject}" to [${opts.to}]`);
      return { delivered: true, channel: 'SMTP' };
    } catch (smtpErr: any) {
      console.error(`[EmailService:SMTP] Failed sending to [${opts.to}]:`, smtpErr);
      return { delivered: false, channel: 'SMTP', error: smtpErr?.message || 'SMTP delivery failed' };
    }
  }

  if (process.env.NODE_ENV === 'production') {
    const prodErr =
      brevoError ||
      'No email transport configured on server. Add BREVO_API_KEY + BREVO_SENDER_EMAIL or SMTP credentials in Render Environment.';
    console.error(`[EmailService:PRODUCTION_UNCONFIGURED] Failed to deliver "${opts.subject}" to [${opts.to}]: ${prodErr}`);
    return { delivered: false, channel: brevoKey ? 'BREVO' : 'SIMULATED', error: prodErr };
  }

  console.log(`[EmailService:SIMULATED] To: ${opts.to} | Subject: ${opts.subject}`);
  return { delivered: true, channel: 'SIMULATED' };
}

export function getCollegeLogoUrl(): string {
  const base = (process.env.CLIENT_URL || 'https://sairam-campus-transport-portal.onrender.com')
    .trim()
    .replace(/\/+$/, '');
  const publicBase = base.includes('localhost') || base.includes('127.0.0.1')
    ? 'https://sairam-campus-transport-portal.onrender.com'
    : base;
  return `${publicBase}/images/sairam-seal.png`;
}

export function buildCollegeEmailHeaderHtml(opts: {
  title: string;
  subtitle: string;
  gradientCss?: string;
}): string {
  const logoUrl = escapeHtml(getCollegeLogoUrl());
  const bg = opts.gradientCss || 'background-color: #0f2b5c;';
  return `
    <div style="${bg} padding: 20px 22px; text-align: left; color: #ffffff;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse;">
        <tr>
          <td style="width: 68px; vertical-align: middle; padding-right: 14px;">
            <img src="${logoUrl}" alt="Sri Sairam College Seal" width="54" height="54" style="display: block; width: 54px; height: 54px; border-radius: 50%; border: 2px solid #ffffff; background-color: #ffffff; object-fit: contain;" />
          </td>
          <td style="vertical-align: middle;">
            <div style="font-size: 10.5px; text-transform: uppercase; letter-spacing: 1px; color: #bfdbfe; font-weight: 700; margin: 0 0 3px;">
              Sri Sairam College of Engineering
            </div>
            <h1 style="margin: 0; font-size: 18px; font-weight: 800; color: #ffffff; letter-spacing: 0.2px; line-height: 1.25;">
              ${escapeHtml(opts.title)}
            </h1>
            <p style="margin: 3px 0 0; font-size: 11.5px; color: #dbeafe; line-height: 1.3;">
              ${escapeHtml(opts.subtitle)}
            </p>
          </td>
        </tr>
      </table>
    </div>
  `;
}

export function getSealImagePath(): string | null {
  const possiblePaths = [
    path.resolve(__dirname, '../../assets/seal.png'),
    path.resolve(process.cwd(), 'assets/seal.png'),
    path.resolve(process.cwd(), 'server/assets/seal.png'),
    path.resolve(__dirname, '../../../client/public/images/sairam-seal.png'),
    path.resolve(process.cwd(), 'client/public/images/sairam-seal.png'),
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export interface EmailConfig {
  headerTitle: string;
  headerSubtitle: string;
  approvedHeadline: string;
  approvedMessage: string;
  pendingHeadline: string;
  pendingMessage: string;
  rejectedHeadline: string;
  rejectedMessage: string;
  cancelledHeadline: string;
  cancelledMessage: string;
  guidelinesTitle: string;
  facultyGuidelines: string[];
  footerLine1: string;
  footerLine2: string;
}

export const DEFAULT_EMAIL_CONFIG: EmailConfig = {
  headerTitle: 'SRI SAIRAM COLLEGE OF ENGINEERING',
  headerSubtitle: 'Central Transport Office • Official Campus Fleet & Transit Service',
  approvedHeadline: 'Your Fleet Vehicle Requisition is Confirmed!',
  approvedMessage: 'Great news! Your trip requisition for {vehicleName} has been approved by the Transport Administration. Your official Trip Gate Pass & Requisition Slip is attached to this email as a PDF.',
  pendingHeadline: 'Trip Requisition Received & Under Review',
  pendingMessage: 'Thank you for submitting your trip requisition. Your booking request for {vehicleName} has been received and is currently under review by the Central Transport Office. You will receive a confirmation once it is approved.',
  rejectedHeadline: 'Trip Requisition Could Not Be Approved',
  rejectedMessage: 'We regret to inform you that your trip requisition request for {vehicleName} on {bookingDate} could not be approved at this time.',
  cancelledHeadline: 'Fleet Vehicle Requisition Cancelled',
  cancelledMessage: 'This is to inform you that your requisition for {vehicleName} on {bookingDate} has been cancelled. The vehicle has been released back into the fleet pool.',
  guidelinesTitle: 'Important Guidelines for Trip Coordinator:',
  facultyGuidelines: [
    'Gate Pass: Please present the attached PDF Gate Pass at Campus Gate 1 Security Bay before trip departure.',
    'Driver & Logbook: Verify vehicle odometer reading and sign the driver logbook before departure and upon return.',
    'Punctuality: Ensure all passengers assemble at the designated pickup bay 15 minutes prior to scheduled departure.',
    'Safety & Cleanliness: Seatbelts are mandatory for all passengers. Littering or consuming food inside the vehicle is strictly prohibited.',
  ],
  footerLine1: 'Central Transport & Fleet Office • Sri Sairam College of Engineering',
  footerLine2: 'Sai Leo Nagar, Guddanahalli Village, Anekal, Bengaluru, Karnataka • Helpdesk: transport@sairamce.edu.in',
};

export async function getEmailConfig(): Promise<EmailConfig> {
  try {
    const list = await prisma.systemSetting.findMany();
    const map: Record<string, string> = {};
    for (const item of list) {
      map[item.key] = item.value;
    }

    let guidelines = DEFAULT_EMAIL_CONFIG.facultyGuidelines;
    if (map.emailFacultyGuidelines) {
      try {
        const parsed = JSON.parse(map.emailFacultyGuidelines);
        if (Array.isArray(parsed) && parsed.length > 0) {
          guidelines = parsed.map((item: any) => String(item).trim()).filter(Boolean);
        }
      } catch {
        const lines = map.emailFacultyGuidelines.split('\n').map((l) => l.trim()).filter(Boolean);
        if (lines.length > 0) guidelines = lines;
      }
    }

    return {
      headerTitle: map.emailHeaderTitle || DEFAULT_EMAIL_CONFIG.headerTitle,
      headerSubtitle: map.emailHeaderSubtitle || DEFAULT_EMAIL_CONFIG.headerSubtitle,
      approvedHeadline: map.emailApprovedHeadline || DEFAULT_EMAIL_CONFIG.approvedHeadline,
      approvedMessage: map.emailApprovedMessage || DEFAULT_EMAIL_CONFIG.approvedMessage,
      pendingHeadline: map.emailPendingHeadline || DEFAULT_EMAIL_CONFIG.pendingHeadline,
      pendingMessage: map.emailPendingMessage || DEFAULT_EMAIL_CONFIG.pendingMessage,
      rejectedHeadline: map.emailRejectedHeadline || DEFAULT_EMAIL_CONFIG.rejectedHeadline,
      rejectedMessage: map.emailRejectedMessage || DEFAULT_EMAIL_CONFIG.rejectedMessage,
      cancelledHeadline: map.emailCancelledHeadline || DEFAULT_EMAIL_CONFIG.cancelledHeadline,
      cancelledMessage: map.emailCancelledMessage || DEFAULT_EMAIL_CONFIG.cancelledMessage,
      guidelinesTitle: map.emailGuidelinesTitle || DEFAULT_EMAIL_CONFIG.guidelinesTitle,
      facultyGuidelines: guidelines,
      footerLine1: map.emailFooterLine1 || DEFAULT_EMAIL_CONFIG.footerLine1,
      footerLine2: map.emailFooterLine2 || DEFAULT_EMAIL_CONFIG.footerLine2,
    };
  } catch {
    return DEFAULT_EMAIL_CONFIG;
  }
}

export function interpolateTemplate(template: string, vars: Record<string, string>): string {
  if (!template) return '';
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    return vars[key] !== undefined ? vars[key] : match;
  });
}

async function isEmailNotificationsEnabled(): Promise<boolean> {
  try {
    const setting = await prisma.systemSetting.findUnique({
      where: { key: 'emailNotificationsEnabled' },
    });
    if (!setting) return true;
    return setting.value === 'true';
  } catch {
    return true;
  }
}

async function getDesignatedNotificationEmails(): Promise<{
  transportManagerEmail: string;
  principalEmail: string;
  cooEmail: string;
  messManagerEmail: string;
  iqacEmail: string;
  storeEmail: string;
}> {
  try {
    const [tmSetting, principalSetting, cooSetting, messSetting, iqacSetting, storeSetting] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: 'transportManagerEmail' } }),
      prisma.systemSetting.findUnique({ where: { key: 'principalNotificationEmail' } }),
      prisma.systemSetting.findUnique({ where: { key: 'cooNotificationEmail' } }),
      prisma.systemSetting.findUnique({ where: { key: 'messManagerNotificationEmail' } }),
      prisma.systemSetting.findUnique({ where: { key: 'iqacNotificationEmail' } }),
      prisma.systemSetting.findUnique({ where: { key: 'storeNotificationEmail' } }),
    ]);

    return {
      transportManagerEmail: tmSetting?.value?.trim() || 'estate.admin@sairamce.edu.in',
      principalEmail: principalSetting?.value?.trim() || 'principal@sairamce.edu.in',
      cooEmail: cooSetting?.value?.trim() || 'coo@sairamce.edu.in',
      messManagerEmail: messSetting?.value?.trim() || 'mess@sairamce.edu.in',
      iqacEmail: iqacSetting?.value?.trim() || 'iqac@sairamce.edu.in',
      storeEmail: storeSetting?.value?.trim() || 'store@sairamce.edu.in',
    };
  } catch {
    return {
      transportManagerEmail: 'estate.admin@sairamce.edu.in',
      principalEmail: 'principal@sairamce.edu.in',
      cooEmail: 'coo@sairamce.edu.in',
      messManagerEmail: 'mess@sairamce.edu.in',
      iqacEmail: 'iqac@sairamce.edu.in',
      storeEmail: 'store@sairamce.edu.in',
    };
  }
}

export interface BookingEmailPayload {
  to: string;
  recipientName: string;
  bookingId: string;
  eventName: string;
  tripTitle?: string;
  hallName: string;
  vehicleName?: string;
  vehicleRegistrationNo?: string;
  preferredVehicleType?: string;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  pickupLocation?: string;
  dropLocation?: string;
  googleMapUrl?: string;
  hallLocation?: string;
  departmentName?: string;
  bookingDate: string;
  endDate?: string | null;
  timeSlot: string;
  startTime?: string;
  endTime?: string;
  bookingType?: string;
  status: 'PENDING' | 'PENDING_PRINCIPAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  rejectionReason?: string;
  coordinatorName?: string;
  contactNumber?: string;
  email?: string;
  passengerCount?: number;
  participantCount?: number;
  guestCount?: number;
  mementoCount?: number;
  purpose?: string;
  description?: string;
  specialRequirements?: string | string[];
  foodRequired?: boolean;
  foodDetails?: string | null;
  storeRequired?: boolean;
  storeDetails?: string | null;
  adminNotes?: string;
  pdfBuffer?: Buffer;
  facultyEmail?: string;
}

export function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendBookingNotificationEmail(payload: BookingEmailPayload): Promise<boolean> {
  const enabled = await isEmailNotificationsEnabled();
  if (!enabled) {
    return false;
  }

  const {
    to,
    recipientName,
    bookingId,
    eventName,
    hallName,
    hallLocation,
    departmentName,
    bookingDate,
    endDate,
    timeSlot,
    startTime = '09:00',
    endTime = '17:00',
    bookingType = 'FULL_DAY',
    status,
    rejectionReason,
    coordinatorName,
    contactNumber = '',
    email = '',
    participantCount = 0,
    guestCount = 0,
    mementoCount = 0,
    purpose = '',
    description = '',
    specialRequirements = [],
    foodRequired = false,
    foodDetails = '',
    storeRequired = false,
    storeDetails = '',
    adminNotes,
    facultyEmail,
  } = payload;

  const { transportManagerEmail, principalEmail, cooEmail, messManagerEmail, iqacEmail, storeEmail } =
    await getDesignatedNotificationEmails();
  const hasFoodRequisition = Boolean(foodRequired && foodDetails && foodDetails.trim());
  const hasStoreRequisition = Boolean(storeRequired && storeDetails && storeDetails.trim());

  // Generate official PDF Gate Pass Buffer ONLY on Final Approval (or if caller passed explicit buffer)
  let pdfBuffer: Buffer | null = payload.pdfBuffer || null;
  if (!pdfBuffer && status === 'APPROVED') {
    try {
      const pdfData: BookingPdfData = {
        bookingId,
        eventName,
        hallName,
        vehicleName: payload.vehicleName || payload.hallName,
        vehicleRegistrationNo: payload.vehicleRegistrationNo,
        assignedDriverName: payload.assignedDriverName,
        assignedDriverPhone: payload.assignedDriverPhone,
        hallLocation,
        departmentName,
        bookingDate,
        endDate,
        startTime,
        endTime,
        bookingType,
        status,
        coordinatorName: coordinatorName || recipientName,
        contactNumber,
        email: email || to,
        participantCount,
        guestCount,
        mementoCount,
        purpose,
        description,
        specialRequirements,
        foodRequired: hasFoodRequisition,
        foodDetails: foodDetails || undefined,
        storeRequired: hasStoreRequisition,
        storeDetails: storeDetails || undefined,
        adminNotes,
        rejectionReason,
      };
      pdfBuffer = await generateBookingPdfBuffer(pdfData);
    } catch (err) {
      console.error(`[EmailService] Failed to generate PDF pass for ${bookingId}:`, err);
    }
  }

  // Strict 2-Stage Email Routing Rules:
  // - PENDING: ONLY to Transport Manager (Stage 1: pick Vehicle & Driver)
  // - PENDING_PRINCIPAL: ONLY to Principal (Stage 2: Principal Approves or Rejects)
  // - APPROVED: Applicant + Transport Manager + Principal + COO + IQAC (+ Mess if Food, + Store if Store), ALL with SAME PDF
  // - REJECTED: ONLY to Applicant with rejection reason
  // - CANCELLED: Applicant + Transport Manager (+ Mess if Food, + Store if Store)
  const recipientList: { email: string; roleTag: string }[] = [];
  const addUniqueRecipient = (addr: string | undefined | null, roleTag: string) => {
    if (!addr || !addr.trim()) return;
    const clean = addr.trim();
    if (!recipientList.some((r) => r.email.toLowerCase() === clean.toLowerCase())) {
      recipientList.push({ email: clean, roleTag });
    }
  };

  if (status === 'PENDING') {
    addUniqueRecipient(transportManagerEmail, 'TRANSPORT_MANAGER');
  } else if (status === 'PENDING_PRINCIPAL') {
    addUniqueRecipient(principalEmail, 'PRINCIPAL');
  } else if (status === 'REJECTED') {
    addUniqueRecipient(to, 'APPLICANT_COORDINATOR');
    addUniqueRecipient(facultyEmail, 'FACULTY_USER');
  } else if (status === 'APPROVED') {
    addUniqueRecipient(to, 'APPLICANT_COORDINATOR');
    addUniqueRecipient(facultyEmail, 'FACULTY_USER');
    addUniqueRecipient(transportManagerEmail, 'TRANSPORT_MANAGER');
    addUniqueRecipient(principalEmail, 'PRINCIPAL');
    addUniqueRecipient(cooEmail, 'COO');
    addUniqueRecipient(iqacEmail, 'IQAC');
    if (hasFoodRequisition) {
      addUniqueRecipient(messManagerEmail, 'MESS_MANAGER');
    }
    if (hasStoreRequisition) {
      addUniqueRecipient(storeEmail, 'STORE_MANAGER');
    }
  } else if (status === 'CANCELLED') {
    addUniqueRecipient(to, 'APPLICANT_COORDINATOR');
    addUniqueRecipient(facultyEmail, 'FACULTY_USER');
    addUniqueRecipient(transportManagerEmail, 'TRANSPORT_MANAGER');
    if (hasFoodRequisition) {
      addUniqueRecipient(messManagerEmail, 'MESS_MANAGER');
    }
    if (hasStoreRequisition) {
      addUniqueRecipient(storeEmail, 'STORE_MANAGER');
    }
  }

  if (recipientList.length === 0) {
    console.warn(`[EmailService] No recipients resolved for booking ${bookingId} (${status}). Skipping email.`);
    return false;
  }

  const fromAddress = process.env.SMTP_FROM || 'Sri Sairam Transport Desk <transport@sairamce.edu.in>';
  const emailConfig = await getEmailConfig();

  const effectiveGreetingName =
    status === 'PENDING'
      ? 'Transport Manager'
      : status === 'PENDING_PRINCIPAL'
      ? 'Principal'
      : recipientName;
  const safeRecipient = escapeHtml(effectiveGreetingName);
  const safeBookingId = escapeHtml(bookingId);
  const safeEventName = escapeHtml(eventName);
  const vehicleDisplayName = payload.vehicleName || payload.hallName || 'Pending Manager Assignment';
  const safeVehicleName = escapeHtml(vehicleDisplayName);
  const safePreferredType = escapeHtml(payload.preferredVehicleType || '');
  const safeDriverInfo = payload.assignedDriverName
    ? escapeHtml(`${payload.assignedDriverName}${payload.assignedDriverPhone ? ` (${payload.assignedDriverPhone})` : ''}`)
    : '';
  const safeLocation = escapeHtml(payload.pickupLocation ? `${payload.pickupLocation} ➔ ${payload.dropLocation || 'Destination'}` : (hallLocation || 'Campus Transport Bay'));
  const rawMapUrl = (payload.googleMapUrl || '').trim();
  const safeMapHref = rawMapUrl && /^https?:\/\//i.test(rawMapUrl)
    ? escapeHtml(rawMapUrl)
    : payload.dropLocation
    ? escapeHtml(`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(payload.pickupLocation || 'Sri Sairam College of Engineering, Bengaluru')}&destination=${encodeURIComponent(payload.dropLocation)}&travelmode=driving`)
    : '';
  const safeDate = escapeHtml(bookingDate + (endDate && endDate !== bookingDate ? ` to ${endDate}` : ''));
  const safeTimeSlot = escapeHtml(timeSlot);
  const safeStatus = escapeHtml(status);
  const safeReason = escapeHtml(rejectionReason);
  const safeAdminNotes = escapeHtml(adminNotes);
  const safeDescription = escapeHtml(description);
  const safePurpose = escapeHtml(purpose);
  const safeFoodDetails = hasFoodRequisition ? escapeHtml(foodDetails) : '';
  const safeStoreDetails = hasStoreRequisition ? escapeHtml(storeDetails) : '';
  const clientPortalBase = (
    process.env.RENDER_EXTERNAL_URL ||
    process.env.CLIENT_URL ||
    'https://sairam-campus-transport-portal.onrender.com'
  ).split(',')[0].trim().replace(/\/$/, '');
  const principalReviewUrl = `${clientPortalBase}/admin/pending?booking=${encodeURIComponent(bookingId)}`;
  const safeCoordinator = escapeHtml(coordinatorName || recipientName);
  const safeContact = escapeHtml(contactNumber);
  const safeDept = escapeHtml(departmentName || 'Academic Unit');

  const templateVars: Record<string, string> = {
    bookingId: safeBookingId,
    hallName: safeVehicleName,
    vehicleName: safeVehicleName,
    eventName: safeEventName,
    bookingDate: safeDate,
    recipientName: safeRecipient,
    departmentName: safeDept,
    status: safeStatus,
    coordinatorName: safeCoordinator,
  };

  let subject = `Trip Update: ${vehicleDisplayName} [${bookingId}]`;
  let headline = `Your Vehicle Trip Requisition`;
  let leadParagraph = `Please find the latest update regarding your collegiate trip requisition below.`;
  let statusColor = '#2563EB';

  if (status === 'APPROVED') {
    subject = `Approved Trip & Gate Pass: ${vehicleDisplayName} on ${bookingDate} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.approvedHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.approvedMessage, templateVars);
    statusColor = '#059669';
  } else if (status === 'PENDING') {
    subject = `[Stage 1 Action Required] New Vehicle Requisition (${purpose || 'TRIP'}) on ${bookingDate} [${bookingId}]`;
    headline = `New Vehicle Requisition — Assign Vehicle & Driver`;
    leadParagraph = `A new transport requisition (${safeBookingId}) has been submitted by ${safeCoordinator} (${safeDept}) for ${safeDate}. Please log in to the Transport Portal to select an available vehicle & driver and forward it to the Principal for approval.`;
    statusColor = '#D97706';
  } else if (status === 'PENDING_PRINCIPAL') {
    subject = `[Principal Approval Required] Vehicle Assigned (${vehicleDisplayName}) on ${bookingDate} [${bookingId}]`;
    headline = `Vehicle Allocated — Awaiting Principal Approval`;
    leadParagraph = `The Transport Manager has allocated <strong>${safeVehicleName}</strong> (Driver: <strong>${safeDriverInfo || 'Assigned'}</strong>) for requisition ${safeBookingId} requested by ${safeCoordinator} (${safeDept}). Please review and grant final Approval or Rejection in the Principal Queue.`;
    statusColor = '#7C3AED';
  } else if (status === 'REJECTED') {
    subject = `Requisition Rejected: ${eventName} on ${bookingDate} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.rejectedHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.rejectedMessage, templateVars);
    statusColor = '#DC2626';
  } else if (status === 'CANCELLED') {
    subject = `Trip Cancelled: ${vehicleDisplayName} on ${bookingDate} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.cancelledHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.cancelledMessage, templateVars);
    statusColor = '#475569';
  }

  // Parse equipment list
  let reqItems: string[] = [];
  if (Array.isArray(specialRequirements)) {
    reqItems = specialRequirements;
  } else if (typeof specialRequirements === 'string') {
    try {
      const parsed = JSON.parse(specialRequirements);
      if (Array.isArray(parsed)) reqItems = parsed;
      else reqItems = [specialRequirements];
    } catch {
      reqItems = specialRequirements ? [specialRequirements] : [];
    }
  }

  const logoUrl = escapeHtml(getCollegeLogoUrl());

  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
      <!-- Top Branding Header with Hosted College Seal Logo -->
      <div style="background-color: #0f2b5c; padding: 22px 20px; text-align: center; color: #ffffff;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto; text-align: left;">
          <tr>
            <td style="vertical-align: middle; padding-right: 16px;">
              <img src="${logoUrl}" alt="Sri Sairam College Seal" width="56" height="56" style="display: block; width: 56px; height: 56px; border-radius: 50%; border: 2px solid #ffffff; background-color: #ffffff; object-fit: contain; box-shadow: 0 2px 6px rgba(0,0,0,0.25);" />
            </td>
            <td style="vertical-align: middle;">
              <h1 style="margin: 0; font-size: 19px; font-weight: 800; color: #ffffff; letter-spacing: 0.3px; line-height: 1.25;">
                ${escapeHtml(emailConfig.headerTitle)}
              </h1>
              <p style="margin: 4px 0 0; font-size: 12px; color: #93c5fd; letter-spacing: 0.3px; line-height: 1.2;">
                ${escapeHtml(emailConfig.headerSubtitle)}
              </p>
            </td>
          </tr>
        </table>
      </div>

      <!-- Status Banner -->
      <div style="background-color: ${statusColor}; padding: 12px 24px; text-align: center; color: #ffffff;">
        <span style="font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">${headline}</span>
      </div>

      <div style="padding: 28px 24px;">
        <p style="font-size: 15px; color: #0f172a; margin: 0 0 12px;">Dear <strong>${safeRecipient}</strong>,</p>
        <p style="font-size: 14px; color: #334155; margin: 0 0 22px; line-height: 1.6;">${leadParagraph}</p>

        <!-- Main Details Table -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px;">
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; width: 160px; font-weight: 500;">Booking Reference:</td>
            <td style="padding: 10px 0; font-weight: 700; color: #1d4ed8; font-family: monospace; font-size: 15px;">${safeBookingId}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Event Name:</td>
            <td style="padding: 10px 0; font-weight: 700; color: #0f172a; font-size: 14px;">${safeEventName}</td>
          </tr>
          ${safePurpose ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Purpose / Objective:</td>
            <td style="padding: 10px 0; color: #334155;">${safePurpose}</td>
          </tr>
          ` : ''}
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Assigned Fleet Unit:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeVehicleName} ${payload.vehicleRegistrationNo ? `<span style="font-size: 12px; color: #1d4ed8; font-weight: 700;">[${escapeHtml(payload.vehicleRegistrationNo)}]</span>` : ''} <span style="font-size: 12px; color: #64748b; font-weight: 400;">(${safeLocation})</span></td>
          </tr>
          ${safeMapHref ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Route Google Map:</td>
            <td style="padding: 10px 0;"><a href="${safeMapHref}" target="_blank" rel="noopener noreferrer" style="color: #1d4ed8; font-weight: 700; text-decoration: none;">📍 View Route / Pin in Google Maps &nearr;</a></td>
          </tr>
          ` : ''}
          ${safePreferredType && status === 'PENDING' ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Preferred Category:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #475569;">${safePreferredType}</td>
          </tr>
          ` : ''}
          ${safeDriverInfo ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Assigned Driver:</td>
            <td style="padding: 10px 0; font-weight: 700; color: #059669;">${safeDriverInfo}</td>
          </tr>
          ` : ''}
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Date & Schedule:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeDate} &bull; ${safeTimeSlot}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Host Department:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeDept}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Coordinator In-charge:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeCoordinator} ${safeContact ? `<span style="color: #64748b; font-weight: 400;">(&bull; Phone: ${safeContact})</span>` : ''}</td>
          </tr>
          ${safeDescription ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500; vertical-align: top;">Event Description:</td>
            <td style="padding: 10px 0; color: #334155; line-height: 1.5;">${safeDescription}</td>
          </tr>
          ` : ''}
          <tr>
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Status:</td>
            <td style="padding: 10px 0; font-weight: 800; color: ${statusColor}; font-size: 14px;">${safeStatus}</td>
          </tr>
        </table>

        <!-- Logistics & Store Requisition Summary -->
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin-bottom: 22px;">
          <h3 style="margin: 0 0 10px; font-size: 12px; font-weight: 700; color: #0f2b5c; text-transform: uppercase; letter-spacing: 0.5px;">
            📦 Event Scale &amp; Store Requisition Summary
          </h3>
          <table style="width: 100%; font-size: 12px; border-collapse: collapse;">
            <tr>
              <td style="padding: 5px 0; color: #64748b; width: 45%;">Expected Attendees:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">👥 ${participantCount || 0} Persons</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b;">Chief Guests & Dignitaries:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #b45309;">🎖️ ${guestCount || 0} Dignitaries</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b;">Mementos / Shawls:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #7e22ce;">🏆 ${mementoCount || 0} Units</td>
            </tr>
            ${reqItems.length > 0 ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; vertical-align: top;">Requested AV & Equipment:</td>
              <td style="padding: 5px 0; font-weight: 600; color: #1d4ed8;">⚡ ${reqItems.map(escapeHtml).join(' &bull; ')}</td>
            </tr>
            ` : ''}
          </table>
        </div>

        <!-- Mess / Food Catering Requisition Box (Only when requested) -->
        ${safeFoodDetails ? `
        <div style="background-color: #fff7ed; border: 2px solid #fdba74; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #9a3412;">
          <strong style="display: block; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px; color: #c2410c;">🍽️ Mess / Food &amp; Catering Requisition (Food Manager SMS + Copy):</strong>
          <span style="white-space: pre-wrap; line-height: 1.5; font-weight: 600;">${safeFoodDetails}</span>
        </div>
        ` : ''}

        <!-- Store / Logistics Requisition Box (Only when requested) -->
        ${safeStoreDetails ? `
        <div style="background-color: #f5f3ff; border: 2px solid #c4b5fd; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #5b21b6;">
          <strong style="display: block; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px; color: #6d28d9;">📦 Store / Logistics Requisition (Store Manager Copy):</strong>
          <span style="white-space: pre-wrap; line-height: 1.5; font-weight: 600;">${safeStoreDetails}</span>
        </div>
        ` : ''}

        ${status === 'PENDING_PRINCIPAL' ? `
        <div style="text-align: center; margin: 22px 0;">
          <a href="${escapeHtml(principalReviewUrl)}" style="display: inline-block; padding: 12px 26px; background-color: #6d28d9; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; border-radius: 10px;">
            Open Principal Approval Queue (Approve / Reject) →
          </a>
        </div>
        ` : ''}

        <!-- Official Admin Notice / Notes (if present) -->
        ${safeAdminNotes ? `
        <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #92400e;">
          <strong style="display: block; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">📌 Official Admin Instructions / Store Notice:</strong>
          <span>${safeAdminNotes}</span>
        </div>
        ` : ''}

        <!-- Rejection / Cancellation Reason (if present) -->
        ${safeReason ? `
        <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #991b1b;">
          <strong style="display: block; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">⚠️ Reason / Administrative Remarks:</strong>
          <span>${safeReason}</span>
        </div>
        ` : ''}

        ${pdfBuffer ? `
        <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 14px 16px; font-size: 13px; color: #065f46; margin-bottom: 22px;">
          <span>📎 <strong>Official PDF Gate Pass &amp; Entry Ticket Attached:</strong> Please download or print the attached gate pass. It contains the security QR code and verified admission details.</span>
        </div>
        ` : ''}

        <!-- Important Guidelines in Simple English -->
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; font-size: 12px; color: #475569; line-height: 1.5;">
          <strong style="display: block; color: #0f172a; margin-bottom: 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">
            📋 ${escapeHtml(emailConfig.guidelinesTitle)}
          </strong>
          <ul style="margin: 0; padding-left: 18px;">
            ${emailConfig.facultyGuidelines.map((item) => `<li style="margin-bottom: 4px;">${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      </div>

      <!-- Footer -->
      <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #64748b; line-height: 1.4;">
        <span>${escapeHtml(emailConfig.footerLine1)}</span><br />
        <span style="color: #94a3b8;">${escapeHtml(emailConfig.footerLine2)}</span>
      </div>
    </div>
  `;

  const mailAttachments: any[] = [];
  if (pdfBuffer) {
    mailAttachments.push({
      filename: `Gate-Pass-${safeBookingId}.pdf`,
      content: pdfBuffer,
      contentType: 'application/pdf',
    });
  }

  const recipientEmails = recipientList.map((r) => r.email).join(', ');

  const { delivered } = await deliverOutboundEmail({
    to: recipientEmails,
    subject,
    html: htmlContent,
    attachments: mailAttachments,
  });
  return delivered;
}

export interface UrgentReminderEmailPayload {
  to: string;
  recipientRoleLabel: string;
  bookingId: string;
  subject: string;
  messageText: string;
  reviewUrl: string;
  waMeUrl?: string;
}

/**
 * 100% Free Automated SLA Deadline Reminder Email (24h Transport Manager / 12h Principal)
 * Sends the editable reminder message + 1-click portal approval link & free WhatsApp forward link.
 */
export async function sendUrgentReminderEmail(payload: UrgentReminderEmailPayload): Promise<boolean> {
  const enabled = await isEmailNotificationsEnabled();
  if (!enabled || !payload.to?.trim()) return false;

  const safeMsgHtml = escapeHtml(payload.messageText).replace(/\n/g, '<br />');
  const safeUrl = escapeHtml(payload.reviewUrl);
  const safeWaUrl = payload.waMeUrl ? escapeHtml(payload.waMeUrl) : '';

  const htmlContent = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 640px; margin: 0 auto; border: 2px solid #dc2626; border-radius: 14px; overflow: hidden; background: #ffffff; color: #0f172a;">
      ${buildCollegeEmailHeaderHtml({
        title: payload.subject,
        subtitle: 'Central Transport Desk • Automated SLA Deadline Reminder',
        gradientCss: 'background: linear-gradient(135deg, #991b1b, #dc2626);',
      })}
      <div style="padding: 24px;">
        <p style="margin: 0 0 14px; font-size: 13px; color: #475569;">
          Attention <strong>${escapeHtml(payload.recipientRoleLabel)}</strong> — Automated Approval Reminder for Booking <strong>${escapeHtml(payload.bookingId)}</strong>:
        </p>
        <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 10px; padding: 16px; font-size: 13.5px; line-height: 1.6; color: #1e293b; margin-bottom: 20px;">
          ${safeMsgHtml}
        </div>
        <div>
          <a href="${safeUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 8px; font-weight: 700; font-size: 13px;">
            Review &amp; Approve Now ➔
          </a>
          ${safeWaUrl ? `
          <a href="${safeWaUrl}" style="display: inline-block; background: #16a34a; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 8px; font-weight: 700; font-size: 13px; margin-left: 8px;">
            Forward on WhatsApp (Free) ➔
          </a>` : ''}
        </div>
      </div>
      <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 12px 20px; text-align: center; font-size: 11px; color: #64748b;">
        Message template can be edited anytime by Transport Manager under System Settings.
      </div>
    </div>
  `;

  const { delivered } = await deliverOutboundEmail({
    to: payload.to.trim(),
    subject: payload.subject,
    text: payload.messageText,
    html: htmlContent,
  });
  return delivered;
}

/**
 * Send 100% Free 6-Digit Security OTP for Forgot Password or Email Change Verification.
 */
export async function sendAccountOtpEmail(opts: {
  to: string;
  otpCode: string;
  purpose: 'FORGOT_PASSWORD' | 'CHANGE_EMAIL' | 'LOGIN_OTP';
  recipientName?: string;
}): Promise<{ delivered: boolean; channel: 'BREVO' | 'SMTP' | 'SIMULATED'; error?: string }> {
  const title =
    opts.purpose === 'FORGOT_PASSWORD'
      ? 'Password Reset Verification OTP'
      : opts.purpose === 'LOGIN_OTP'
      ? 'One-Time Portal Sign-In OTP'
      : 'New Email Verification OTP';
  const desc =
    opts.purpose === 'FORGOT_PASSWORD'
      ? 'Use this 6-digit verification code to reset your Sri Sairam Campus Transport Portal password.'
      : opts.purpose === 'LOGIN_OTP'
      ? 'Use this 6-digit verification code to sign in to your Sri Sairam Campus Transport Portal account.'
      : 'Use this 6-digit verification code to confirm and switch your portal login email address.';

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 540px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; background: #ffffff; color: #0f172a;">
      ${buildCollegeEmailHeaderHtml({
        title,
        subtitle: 'Central Transport & Fleet Portal • Security Verification',
        gradientCss: 'background: linear-gradient(135deg, #0f2b5c, #1e3a8a);',
      })}
      <div style="padding: 24px; text-align: center;">
        <p style="font-size: 13px; color: #475569; margin: 0 0 18px;">
          Hello <strong>${escapeHtml(opts.recipientName || 'Campus User')}</strong>,<br />
          ${escapeHtml(desc)}
        </p>
        <div style="margin: 0 auto 14px; display: inline-block; padding: 14px 30px; background: #eff6ff; border: 2px dashed #2563eb; border-radius: 12px;">
          <div style="font-family: 'JetBrains Mono', Consolas, monospace; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #1d4ed8; user-select: all; -webkit-user-select: all; -moz-user-select: all; cursor: pointer;">${escapeHtml(opts.otpCode)}</div>
        </div>
        <div style="margin: 0 0 12px;">
          <span style="display: inline-block; padding: 7px 16px; border-radius: 999px; background: #1d4ed8; color: #ffffff; font-size: 11.5px; font-weight: 700; letter-spacing: 0.3px;">
            📋 Tap / Click the OTP Code Above to Copy
          </span>
        </div>
        <p style="font-size: 11.5px; color: #64748b; margin: 10px 0 0;">
          This OTP expires in <strong>10 minutes</strong>. Do not share it with anyone.
        </p>
      </div>
    </div>
  `;

  return deliverOutboundEmail({
    to: opts.to,
    subject: `[${opts.otpCode}] ${title} — Sri Sairam Transport Portal`,
    text: `${title}: Your 6-digit OTP is ${opts.otpCode} (valid for 10 minutes).`,
    html,
  });
}

/**
 * Sends a Principal Query / In-Person Meeting Request email to the booking applicant
 * without rejecting the trip, so Principal can approve after clarification/meeting.
 */
export async function sendPrincipalClarificationEmail(opts: {
  to: string[];
  recipientName: string;
  bookingId: string;
  eventName: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  pickupLocation?: string;
  dropLocation?: string;
  messageText: string;
  remark?: string;
  principalName?: string;
  portalTrackUrl?: string;
}): Promise<{ delivered: boolean; channel: 'BREVO' | 'SMTP' | 'SIMULATED'; error?: string }> {
  const recipients = Array.from(
    new Set((opts.to || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))
  );
  if (!recipients.length) {
    return { delivered: false, channel: 'SIMULATED', error: 'No applicant email address found.' };
  }

  const safeMsgHtml = escapeHtml(opts.messageText).replace(/\n/g, '<br />');
  const cleanRemark = (opts.remark || '').trim();
  const safeRemarkHtml = cleanRemark ? escapeHtml(cleanRemark).replace(/\n/g, '<br />') : '';
  const routeText = `${opts.pickupLocation || 'Campus Gate 1'} -> ${opts.dropLocation || 'Destination'}`;
  const clientUrlBase = (
    process.env.CLIENT_URL ||
    process.env.APP_URL ||
    'https://sairam-campus-transport-portal.onrender.com'
  )
    .trim()
    .replace(/\/+$/, '');
  const trackUrl =
    opts.portalTrackUrl || `${clientUrlBase}/track-status?booking=${encodeURIComponent(opts.bookingId)}`;

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; background: #ffffff; color: #0f172a;">
      ${buildCollegeEmailHeaderHtml({
        title: 'Principal Clarification / Meeting Request',
        subtitle: 'Central Transport Desk • Action Required Before Approval',
        gradientCss: 'background: linear-gradient(135deg, #0f2b5c, #1d4ed8);',
      })}
      <div style="padding: 24px; space-y: 16px;">
        <p style="margin: 0 0 14px; font-size: 13.5px; color: #334155;">
          Dear <strong>${escapeHtml(opts.recipientName || 'Applicant')}</strong>,
        </p>
        <p style="margin: 0 0 16px; font-size: 13px; color: #475569; line-height: 1.5;">
          <strong>${escapeHtml(opts.principalName || 'The Principal')}</strong> has reviewed your vehicle requisition <strong>${escapeHtml(opts.bookingId)}</strong> and sent the following message before granting final approval:
        </p>
        <div style="background: #eff6ff; border: 1.5px solid #93c5fd; border-radius: 10px; padding: 16px; font-size: 13.5px; line-height: 1.6; color: #0f172a; margin-bottom: 14px;">
          ${safeMsgHtml}
        </div>
        ${safeRemarkHtml ? `
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 12px 14px; font-size: 12.5px; color: #78350f; margin-bottom: 14px;">
          <strong>Optional Remark:</strong> ${safeRemarkHtml}
        </div>` : ''}
        <table style="width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 18px; background: #f8fafc; border-radius: 8px;">
          <tr>
            <td style="padding: 8px 12px; color: #64748b; width: 130px;">Booking ID:</td>
            <td style="padding: 8px 12px; font-weight: 700; font-family: monospace; color: #1d4ed8;">${escapeHtml(opts.bookingId)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748b;">Trip / Purpose:</td>
            <td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(opts.eventName)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748b;">Date &amp; Time:</td>
            <td style="padding: 8px 12px;">${escapeHtml(opts.bookingDate)} (${escapeHtml(opts.startTime)} - ${escapeHtml(opts.endTime)})</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748b;">Route:</td>
            <td style="padding: 8px 12px;">${escapeHtml(routeText)}</td>
          </tr>
        </table>
        <p style="margin: 0 0 16px; font-size: 12px; color: #475569;">
          Your requisition remains active in <strong>Pending Principal Review</strong>. Once you meet / clarify with the Principal, your request can be approved directly without re-booking.
        </p>
        <a href="${escapeHtml(trackUrl)}" style="display: inline-block; background: #0f2b5c; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: 700; font-size: 12.5px;">
          View Live Booking Status ➔
        </a>
      </div>
    </div>
  `;

  return deliverOutboundEmail({
    to: recipients.join(', '),
    subject: `[Principal Meeting / Clarification Needed] ${opts.eventName} (${opts.bookingId})`,
    text: `Dear ${opts.recipientName},\n\nRegarding Booking ${opts.bookingId} (${opts.eventName} on ${opts.bookingDate}):\n${opts.messageText}${cleanRemark ? `\nRemark: ${cleanRemark}` : ''}\n\nYour booking remains Pending Principal Review until you meet/clarify with the Principal.\nTrack: ${trackUrl}`,
    html,
  });
}
