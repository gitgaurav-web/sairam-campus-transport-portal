export const INSTITUTIONAL_EMAIL_DOMAIN = 'sairamce.edu.in';
export const TESTING_GMAIL_DOMAIN = 'gmail.com';

// Controlled flag: enabled now for testing; set ALLOW_TESTING_GMAIL=false (or remove below) to restrict strictly to @sairamce.edu.in
export function isTestingGmailAllowed(): boolean {
  return process.env.ALLOW_TESTING_GMAIL !== 'false';
}

export function getAllowedEmailDomains(configuredPrimary?: string | null): string[] {
  const primary = configuredPrimary?.trim().toLowerCase().replace(/^@/, '') || INSTITUTIONAL_EMAIL_DOMAIN;
  const domains = [primary];
  if (isTestingGmailAllowed() && !domains.includes(TESTING_GMAIL_DOMAIN)) {
    domains.push(TESTING_GMAIL_DOMAIN);
  }
  return domains;
}

export function isStrictEmailSyntax(email: string): boolean {
  const clean = email.trim();
  if (!clean || clean.length > 254) return false;
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(clean);
}

export interface EmailPolicyResult {
  valid: boolean;
  normalizedEmail: string;
  domain?: string;
  error?: string;
}

/**
 * Allows ONLY @sairamce.edu.in (and @gmail.com while testing is active).
 * Rejects Yahoo, Outlook, Temp-Mail, typos (gmial.com, sairamce.ed), and all other domains.
 */
export function validateAllowedEmail(
  rawEmail: string,
  configuredPrimary?: string | null
): EmailPolicyResult {
  const normalizedEmail = rawEmail.trim().toLowerCase();

  if (!isStrictEmailSyntax(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error: 'Enter a valid email address (e.g. name@sairamce.edu.in or name@gmail.com).',
    };
  }

  const domain = normalizedEmail.split('@')[1];
  const allowedDomains = getAllowedEmailDomains(configuredPrimary);

  if (!allowedDomains.includes(domain)) {
    const allowedText = allowedDomains.map((d) => `@${d}`).join(' or ');
    return {
      valid: false,
      normalizedEmail,
      domain,
      error: `Only ${allowedText} email addresses are allowed (Yahoo, Temp-Mail, and other domains are blocked).`,
    };
  }

  return { valid: true, normalizedEmail, domain };
}
