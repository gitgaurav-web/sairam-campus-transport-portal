import dns from 'dns/promises';
import crypto from 'crypto';

export const RECIPIENT_EMAIL_KEYS: Record<string, string> = {
  transportManagerEmail: 'Transport Manager Alert Email',
  principalNotificationEmail: 'Principal Approval Copy Email',
  messManagerNotificationEmail: 'Mess / Catering Manager Email',
};

const TYPO_DOMAIN_SUGGESTIONS: Record<string, string> = {
  'gmial.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gnail.com': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'sairamce.ed': 'sairamce.edu.in',
  'sairamce.edu.im': 'sairamce.edu.in',
  'sairam.edu.im': 'sairamce.edu.in',
  'sairamce.edu': 'sairamce.edu.in',
};

export function isStrictEmailSyntax(email: string): boolean {
  const clean = email.trim();
  if (!clean || clean.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export async function validateEmailWithDomainCheck(
  rawEmail: string
): Promise<{ valid: boolean; normalizedEmail: string; error?: string }> {
  const normalizedEmail = rawEmail.trim().toLowerCase();

  if (!isStrictEmailSyntax(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error: 'Enter a valid email address (e.g. name@domain.com).',
    };
  }

  const domain = normalizedEmail.split('@')[1];
  if (TYPO_DOMAIN_SUGGESTIONS[domain]) {
    return {
      valid: false,
      normalizedEmail,
      error: `Domain "${domain}" looks like a typo. Did you mean "@${TYPO_DOMAIN_SUGGESTIONS[domain]}"?`,
    };
  }

  try {
    const mxPromise = dns.resolveMx(domain);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('DNS_TIMEOUT')), 4000)
    );
    const records = await Promise.race([mxPromise, timeoutPromise]);
    if (!records || records.length === 0) {
      return {
        valid: false,
        normalizedEmail,
        error: `Domain "${domain}" has no mail server (MX record not found).`,
      };
    }
  } catch (err: any) {
    const code = err?.code || err?.message;
    const isResolverUnavailable =
      code === 'DNS_TIMEOUT' ||
      code === 'ETIMEOUT' ||
      code === 'EAI_AGAIN' ||
      code === 'ECONNREFUSED' ||
      code === 'EREFUSED' ||
      code === 'ESERVFAIL';

    if (isResolverUnavailable) {
      // Fallback to OS native DNS resolver (reliable on Windows & restricted DNS environments)
      try {
        await dns.lookup(domain);
        return { valid: true, normalizedEmail };
      } catch (lookupErr: any) {
        if (lookupErr?.code === 'EAI_AGAIN' || lookupErr?.code === 'ETIMEOUT') {
          return { valid: true, normalizedEmail };
        }
        return {
          valid: false,
          normalizedEmail,
          error: `Domain "${domain}" does not exist or cannot receive emails.`,
        };
      }
    }

    return {
      valid: false,
      normalizedEmail,
      error: `Domain "${domain}" cannot receive emails (invalid or unreachable mail domain).`,
    };
  }

  return { valid: true, normalizedEmail };
}

interface PendingOtpEntry {
  otpHash: string;
  expiresAt: number;
  attempts: number;
}

const pendingOtpMap = new Map<string, PendingOtpEntry>();
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function hashOtpCode(otp: string): string {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

export function createEmailOtpChallenge(settingKey: string, email: string): string {
  const mapKey = `${settingKey}:${email.trim().toLowerCase()}`;
  const otp = String(crypto.randomInt(100000, 1000000));
  pendingOtpMap.set(mapKey, {
    otpHash: hashOtpCode(otp),
    expiresAt: Date.now() + OTP_TTL_MS,
    attempts: 0,
  });
  return otp;
}

export function clearEmailOtpChallenge(settingKey: string, email: string): void {
  pendingOtpMap.delete(`${settingKey}:${email.trim().toLowerCase()}`);
}

export function verifyEmailOtpChallenge(
  settingKey: string,
  email: string,
  submittedOtp: string
): { verified: boolean; error?: string } {
  const mapKey = `${settingKey}:${email.trim().toLowerCase()}`;
  const entry = pendingOtpMap.get(mapKey);

  if (!entry) {
    return { verified: false, error: 'No active OTP found for this email. Click "Send OTP" first.' };
  }

  if (Date.now() > entry.expiresAt) {
    pendingOtpMap.delete(mapKey);
    return { verified: false, error: 'OTP has expired. Please request a new 6-digit code.' };
  }

  entry.attempts += 1;
  if (entry.attempts > MAX_OTP_ATTEMPTS) {
    pendingOtpMap.delete(mapKey);
    return { verified: false, error: 'Too many invalid OTP attempts. Please request a new code.' };
  }

  const submittedHash = hashOtpCode(submittedOtp.trim());
  const matches = crypto.timingSafeEqual(
    Buffer.from(submittedHash, 'hex'),
    Buffer.from(entry.otpHash, 'hex')
  );

  if (!matches) {
    const remaining = MAX_OTP_ATTEMPTS - entry.attempts;
    return {
      verified: false,
      error: `Incorrect OTP code (${remaining} attempt${remaining === 1 ? '' : 's'} remaining).`,
    };
  }

  pendingOtpMap.delete(mapKey);
  return { verified: true };
}
