export const INSTITUTIONAL_DOMAIN = 'sairamce.edu.in';
export const TESTING_GMAIL_DOMAIN = 'gmail.com';
export const DEFAULT_ALLOWED_EMAIL_DOMAINS = [INSTITUTIONAL_DOMAIN, TESTING_GMAIL_DOMAIN] as const;

export function isStrictEmailFormat(email: string): boolean {
  const clean = email.trim();
  if (!clean || clean.length > 254) return false;
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(clean);
}

export interface PortalEmailValidation {
  clean: string;
  state: 'valid' | 'invalid' | 'neutral';
  hint: string;
}

export function validatePortalEmail(
  rawEmail: string,
  required = false,
  allowedDomains: readonly string[] = DEFAULT_ALLOWED_EMAIL_DOMAINS
): PortalEmailValidation {
  const clean = rawEmail.trim().toLowerCase();

  if (!clean) {
    return {
      clean,
      state: required ? 'invalid' : 'neutral',
      hint: required ? 'Email address is required' : '',
    };
  }

  if (!isStrictEmailFormat(clean)) {
    return {
      clean,
      state: 'invalid',
      hint: 'Enter a valid email (e.g. name@sairamce.edu.in or name@gmail.com)',
    };
  }

  const domain = clean.split('@')[1];
  if (!allowedDomains.includes(domain)) {
    const allowedText = allowedDomains.map((d) => `@${d}`).join(' or ');
    return {
      clean,
      state: 'invalid',
      hint: `Only ${allowedText} allowed (Yahoo, Temp-Mail & other domains blocked)`,
    };
  }

  if (domain === TESTING_GMAIL_DOMAIN) {
    return {
      clean,
      state: 'valid',
      hint: 'Valid @gmail.com (Testing Mode Active)',
    };
  }

  return {
    clean,
    state: 'valid',
    hint: `Valid @${domain} college email`,
  };
}
