import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { logActivity } from '../utils/helpers';
import { getJwtSecret } from '../utils/jwt';
import { authRateLimiter, apiMutationRateLimiter, otpRequestRateLimiter } from '../middleware/rateLimiter';
import { validateAllowedEmail } from '../utils/emailDomainPolicy';
import { sendAccountOtpEmail } from '../utils/emailService';

const router = Router();

// Register
router.post('/register', authRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password, phone, departmentId } = req.body;

    if (!name || !email || !password) {
      res.status(400).json({ error: 'Name, email, and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid institutional email address.' });
      return;
    }

    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    if (!/(?=.*[a-zA-Z])(?=.*[0-9])/.test(password)) {
      res.status(400).json({ error: 'Password must contain at least one letter and one number.' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      res.status(400).json({ error: 'A user with this email address is already registered.' });
      return;
    }

    // Domain verification (Strictly @sairamce.edu.in + testing @gmail.com; Yahoo/Temp/others blocked)
    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const domainCheck = validateAllowedEmail(cleanEmail, domainSetting?.value);
    if (!domainCheck.valid) {
      res.status(400).json({
        error: domainCheck.error,
      });
      return;
    }

    let finalDeptId: string | null = null;
    if (departmentId) {
      const dept = await prisma.department.findUnique({ where: { id: departmentId } });
      if (!dept || dept.status !== 'ACTIVE') {
        res.status(400).json({ error: 'Selected department does not exist or is inactive.' });
        return;
      }
      finalDeptId = dept.id;
    }

    const approvalSetting = await prisma.systemSetting.findUnique({ where: { key: 'requireUserApproval' } });
    // Default to true (safe-by-default for institutional access) unless explicitly configured otherwise
    const requireApproval = approvalSetting ? approvalSetting.value === 'true' : true;
    
    // Security Guard: Anyone registering with a department requesting FACULTY role,
    // or when requireUserApproval is enabled, must be reviewed and activated by an administrator.
    const isFacultyRequest = Boolean(finalDeptId);
    const initialStatus = (requireApproval || isFacultyRequest) ? 'INACTIVE' : 'ACTIVE';
    const assignedRole = finalDeptId ? 'FACULTY' : 'USER';

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        name: name.trim(),
        email: cleanEmail,
        passwordHash,
        phone: phone ? phone.trim() : null,
        departmentId: finalDeptId,
        role: assignedRole,
        status: initialStatus,
      },
      include: { department: true },
    });

    await logActivity(user.id, 'REGISTER', 'USER', user.id, `User ${user.name} registered (${assignedRole}, ${initialStatus}).`);

    if (initialStatus === 'INACTIVE') {
      res.status(201).json({
        message: 'Account registered successfully! An administrator must activate your account before you can log in.',
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        },
      });
      return;
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department?.name,
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Failed to register user.' });
  }
});

// Login
router.post('/login', authRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();

    // Strict Domain Verification (Strictly @sairamce.edu.in + testing @gmail.com; Yahoo/Temp/others blocked)
    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const domainCheck = validateAllowedEmail(cleanEmail, domainSetting?.value);
    if (!domainCheck.valid) {
      res.status(403).json({
        error: `Access Denied: ${domainCheck.error}`,
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { department: true },
    });

    // Constant-time mitigation against user enumeration timing attacks (Layer 04)
    const dummyHash = '$2a$10$e8W/J2tE6aD8bF4sH0iTbe5iU2tL5lU3dO8fI1kM4vO0eP6sQ2v1m';
    const isMatch = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);

    if (!user || !isMatch) {
      res.status(401).json({ error: 'Invalid institutional email or password.' });
      return;
    }

    if (user.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Your institutional account is pending administrator activation.' });
      return;
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    await logActivity(user.id, 'LOGIN', 'USER', user.id, `User ${user.name} logged in.`);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department?.name,
        phone: user.phone,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Failed to log in.' });
  }
});

// Get Current User Profile
router.get('/me', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { department: true },
    });

    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    res.json({
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      department: user.department,
      departmentId: user.departmentId,
      status: user.status,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch user profile.' });
  }
});

// Helper: Cryptographically verify Google ID Token or Access Token with Google servers
interface VerifiedGoogleProfile {
  email: string;
  name?: string;
  picture?: string;
}

async function verifyGoogleAuthToken(token: string): Promise<VerifiedGoogleProfile> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('Google credential token is missing.');
  }

  // 1. Try Google ID Token verification (JWT with 3 parts: header.payload.signature)
  if (cleanToken.split('.').length === 3) {
    try {
      const idTokenRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanToken)}`
      );
      if (idTokenRes.ok) {
        const idData: any = await idTokenRes.json();

        // Validate Google issuer
        const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
        if (!validIssuers.includes(idData.iss)) {
          throw new Error('Untrusted Google token issuer.');
        }

        // Validate verified email presence
        if (!idData.email) {
          throw new Error('Google token does not contain an email address.');
        }
        if (idData.email_verified !== 'true' && idData.email_verified !== true) {
          throw new Error('Google email address is not verified.');
        }

        const configuredClientId = process.env.GOOGLE_CLIENT_ID;
        if (configuredClientId && idData.aud !== configuredClientId) {
          throw new Error('Google token audience does not match this application (untrusted client token).');
        }

        return {
          email: idData.email.trim().toLowerCase(),
          name: idData.name,
          picture: idData.picture,
        };
      }
    } catch (err: any) {
      console.warn('[Google SSO] ID token verification attempt failed:', err.message);
    }
  }

  // 2. Try Google OAuth2 Access Token verification via userinfo endpoint
  try {
    const userinfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${cleanToken}` },
    });
    if (userinfoRes.ok) {
      const userData: any = await userinfoRes.json();
      if (!userData.email) {
        throw new Error('Google user profile does not contain an email address.');
      }
      if (userData.email_verified !== true && userData.email_verified !== 'true') {
        throw new Error('Google account email is not verified.');
      }
      return {
        email: userData.email.trim().toLowerCase(),
        name: userData.name,
        picture: userData.picture,
      };
    }
  } catch (err: any) {
    console.warn('[Google SSO] Access token verification attempt failed:', err.message);
  }

  throw new Error('Invalid, expired, or rejected Google authentication credential.');
}

// Google Institutional SSO Endpoint (Cryptographically verified)
router.post('/google', authRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { token: googleToken, credential, idToken } = req.body;
    const tokenToVerify = googleToken || credential || idToken;

    if (!tokenToVerify || typeof tokenToVerify !== 'string') {
      res.status(401).json({ error: 'Google authentication credential is required.' });
      return;
    }

    // Cryptographically verify token directly with Google API
    let verifiedGoogleUser: VerifiedGoogleProfile;
    try {
      verifiedGoogleUser = await verifyGoogleAuthToken(tokenToVerify);
    } catch (err: any) {
      res.status(401).json({ error: err.message || 'Failed to verify Google credentials.' });
      return;
    }

    const cleanEmail = verifiedGoogleUser.email;
    const verifiedName = verifiedGoogleUser.name;

    // Check domain policy against verified email (@sairamce.edu.in + testing @gmail.com only)
    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const domainCheck = validateAllowedEmail(cleanEmail, domainSetting?.value);

    if (!domainCheck.valid) {
      res.status(403).json({
        error: `Access Restricted: ${domainCheck.error}`,
      });
      return;
    }

    // Auto-detect Department from email prefix if possible (e.g. hod.cse, faculty.ece)
    let matchedDepartmentId: string | null = null;
    const depts = await prisma.department.findMany({ where: { status: 'ACTIVE' } });
    for (const d of depts) {
      const code = d.code.toLowerCase().trim();
      if (cleanEmail.includes(code)) {
        matchedDepartmentId = d.id;
        break;
      }
    }

    let user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { department: true },
    });

    if (!user) {
      // SECURITY GUARD: Never auto-elevate role based on email string!
      // New SSO registrations are assigned standard FACULTY or USER role.
      // Admin / Super Admin roles must be explicitly granted by an existing Super Admin or pre-seeded.
      const assignedRole = matchedDepartmentId ? 'FACULTY' : 'USER';
      const dummyPasswordHash = await bcrypt.hash(`SSO-${Date.now()}-${Math.random()}`, 10);
      user = await prisma.user.create({
        data: {
          email: cleanEmail,
          name: verifiedName || cleanEmail.split('@')[0].replace('.', ' ').toUpperCase(),
          passwordHash: dummyPasswordHash,
          departmentId: matchedDepartmentId,
          role: assignedRole,
          status: 'ACTIVE',
        },
        include: { department: true },
      });

      await logActivity(user.id, 'REGISTER_SSO', 'USER', user.id, `User ${user.name} registered via Sairam Google SSO (${assignedRole}).`);
    } else if (user.status !== 'ACTIVE') {
      res.status(403).json({
        error: 'Your institutional account has been placed on hold. Please contact the Estate Admin.',
      });
      return;
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    await logActivity(user.id, 'LOGIN_SSO', 'USER', user.id, `User ${user.name} signed in via verified Sairam Google Workspace.`);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department?.name,
        phone: user.phone,
      },
    });
  } catch (error) {
    console.error('Google SSO login error:', error);
    res.status(500).json({ error: 'Failed to authenticate via Google.' });
  }
});

// Development / Testing Demo Personas Login (Strictly disabled in production)
router.post('/demo-login', authRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const isProd = process.env.NODE_ENV === 'production';
    const isDemoExplicitlyAllowed = process.env.ALLOW_DEMO_LOGIN === 'true';

    if (isProd && !isDemoExplicitlyAllowed) {
      res.status(403).json({ error: 'Instant demo persona login is strictly disabled in production.' });
      return;
    }

    const { email } = req.body;
    if (!email) {
      res.status(400).json({ error: 'Demo email is required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();

    // Security Guard: Super Admin / Executive demo accounts can NEVER be accessed via demo-login in production
    if (isProd && ['admin@sairamce.edu.in', 'iqac@sairamce.edu.in', 'coo@sairamce.edu.in', 'estate.admin@sairamce.edu.in'].includes(cleanEmail)) {
      res.status(403).json({ error: 'Super Admin credentials must use standard authenticated login in production.' });
      return;
    }

    const ALLOWED_DEMO_EMAILS = [
      'admin@sairamce.edu.in',
      'iqac@sairamce.edu.in',
      'coo@sairamce.edu.in',
      'estate.admin@sairamce.edu.in',
      'principal@sairamce.edu.in',
      'hod.cse@sairamce.edu.in',
      'hod.hs@sairamce.edu.in',
      'amsalakshmim.cse@sairamce.edu.in',
      'aiml.hod@sairamce.edu.in',
      'faculty.ece@sairamce.edu.in',
      'admin@college.edu',
      'faculty@college.edu',
    ];

    if (!ALLOWED_DEMO_EMAILS.includes(cleanEmail)) {
      res.status(403).json({ error: 'Unauthorized demo account request.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { department: true },
    });

    if (!user) {
      res.status(404).json({ error: 'Demo account not found in database. Please run npm run seed.' });
      return;
    }

    if (user.status !== 'ACTIVE') {
      res.status(403).json({ error: 'This demo account is currently inactive.' });
      return;
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    await logActivity(user.id, 'DEMO_LOGIN', 'USER', user.id, `Demo persona login used for ${user.email} (${user.role}).`);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department?.name,
        phone: user.phone,
      },
    });
  } catch (error) {
    console.error('Demo login error:', error);
    res.status(500).json({ error: 'Failed to process demo login.' });
  }
});

// =========================================================================
// ACCOUNT SECURITY: Change Password (No OTP), Forgot Password (Email OTP),
// and Change Email Address (Email OTP Verified)
// =========================================================================

// POST /api/auth/change-password - Logged-in instant password update (Current Password check)
router.post('/change-password', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Current password and new password are required.' });
      return;
    }
    if (String(newPassword).length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const valid = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(String(newPassword), salt);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

    await logActivity(user.id, 'CHANGE_PASSWORD', 'USER', user.id, `User ${user.email} changed their own password.`);
    res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

const findActiveAccountForOtp = async (normalizedEmail: string, res: Response) => {
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user) {
    res.status(404).json({
      error: 'This email is not registered on the portal. Please check your email or register a new account.',
    });
    return null;
  }
  if (user.status !== 'ACTIVE') {
    res.status(403).json({
      error: 'Your account is inactive or pending approval. Please contact the Transport Admin.',
    });
    return null;
  }
  return user;
};

// POST /api/auth/forgot-password/send-otp - Send free 6-digit Email OTP for password recovery
router.post('/forgot-password/send-otp', otpRequestRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const domainCheck = validateAllowedEmail(rawEmail, domainSetting?.value);
    if (!domainCheck.valid) {
      res.status(400).json({ error: domainCheck.error });
      return;
    }

    const user = await findActiveAccountForOtp(domainCheck.normalizedEmail, res);
    if (!user) return;

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = await bcrypt.hash(otpCode, 8);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.accountOtp.updateMany({
      where: { email: user.email, purpose: 'FORGOT_PASSWORD', usedAt: null },
      data: { usedAt: new Date() },
    });

    await prisma.accountOtp.create({
      data: { email: user.email, userId: user.id, purpose: 'FORGOT_PASSWORD', otpHash, expiresAt },
    });

    const mailRes = await sendAccountOtpEmail({
      to: user.email,
      otpCode,
      purpose: 'FORGOT_PASSWORD',
      recipientName: user.name,
    });

    if (!mailRes.delivered) {
      res.status(503).json({
        error:
          mailRes.error ||
          'Unable to deliver OTP email right now. Ensure BREVO_API_KEY + BREVO_SENDER_EMAIL or SMTP settings are configured.',
      });
      return;
    }

    await logActivity(user.id, 'FORGOT_PASSWORD_OTP_SENT', 'USER', user.id, `Password reset OTP sent via ${mailRes.channel} to ${user.email}.`);

    res.json({
      message: `6-digit verification OTP sent to ${user.email} (valid 10 minutes).`,
      ...(process.env.NODE_ENV !== 'production' && mailRes.channel === 'SIMULATED' ? { simulatedOtpPreview: otpCode } : {}),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate password reset OTP.' });
  }
});

// POST /api/auth/forgot-password/reset - Verify 6-digit OTP & set new password
router.post('/forgot-password/reset', authRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!cleanEmail || !otp || !newPassword) {
      res.status(400).json({ error: 'Email, 6-digit OTP, and new password are required.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const otpRecord = await prisma.accountOtp.findFirst({
      where: { email: cleanEmail, purpose: 'FORGOT_PASSWORD', usedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.expiresAt < new Date()) {
      res.status(400).json({ error: 'OTP has expired or does not exist. Please request a fresh OTP.' });
      return;
    }
    if (otpRecord.attempts >= 5) {
      res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
      return;
    }

    const ok = await bcrypt.compare(otp, otpRecord.otpHash);
    if (!ok) {
      await prisma.accountOtp.update({ where: { id: otpRecord.id }, data: { attempts: { increment: 1 } } });
      res.status(400).json({ error: 'Invalid OTP code. Please check your inbox and try again.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    await prisma.$transaction([
      prisma.accountOtp.update({ where: { id: otpRecord.id }, data: { usedAt: new Date() } }),
      prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
    ]);

    await logActivity(user.id, 'RESET_PASSWORD_OTP', 'USER', user.id, `Password reset via verified Email OTP for ${user.email}.`);
    res.json({ message: 'Password reset successfully! You can now sign in with your new password.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to verify OTP and reset password.' });
  }
});

// POST /api/auth/change-email/send-otp - Send OTP to NEW email address (requires currentPassword)
router.post('/change-email/send-otp', authenticate, otpRequestRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rawNewEmail = String(req.body?.newEmail || '').trim().toLowerCase();
    const currentPassword = String(req.body?.currentPassword || '');

    if (!rawNewEmail || !currentPassword) {
      res.status(400).json({ error: 'New email address and current password are required.' });
      return;
    }

    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const domainCheck = validateAllowedEmail(rawNewEmail, domainSetting?.value);
    if (!domainCheck.valid) {
      res.status(400).json({ error: domainCheck.error });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const pwdOk = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!pwdOk) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    if (domainCheck.normalizedEmail === user.email.toLowerCase()) {
      res.status(400).json({ error: 'New email must be different from your current email.' });
      return;
    }

    const collision = await prisma.user.findUnique({ where: { email: domainCheck.normalizedEmail } });
    if (collision) {
      res.status(409).json({ error: 'This email address is already registered to another account.' });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = await bcrypt.hash(otpCode, 8);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.accountOtp.updateMany({
      where: { userId: user.id, purpose: 'CHANGE_EMAIL', usedAt: null },
      data: { usedAt: new Date() },
    });

    await prisma.accountOtp.create({
      data: { email: domainCheck.normalizedEmail, userId: user.id, purpose: 'CHANGE_EMAIL', otpHash, expiresAt },
    });

    const mailRes = await sendAccountOtpEmail({
      to: domainCheck.normalizedEmail,
      otpCode,
      purpose: 'CHANGE_EMAIL',
      recipientName: user.name,
    });

    if (!mailRes.delivered) {
      res.status(503).json({
        error:
          mailRes.error ||
          'Failed to deliver verification OTP to the new email address. Check server email configuration.',
      });
      return;
    }

    res.json({
      message: `Verification OTP sent to ${domainCheck.normalizedEmail} (valid 10 minutes).`,
      ...(process.env.NODE_ENV !== 'production' && mailRes.channel === 'SIMULATED' ? { simulatedOtpPreview: otpCode } : {}),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to send email verification OTP.' });
  }
});

// POST /api/auth/change-email/verify - Verify OTP & update user's login email + refresh JWT
router.post('/change-email/verify', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const cleanNewEmail = String(req.body?.newEmail || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();

    if (!cleanNewEmail || !otp) {
      res.status(400).json({ error: 'New email and 6-digit OTP are required.' });
      return;
    }

    const otpRecord = await prisma.accountOtp.findFirst({
      where: { userId: req.user!.id, email: cleanNewEmail, purpose: 'CHANGE_EMAIL', usedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.expiresAt < new Date()) {
      res.status(400).json({ error: 'OTP expired or invalid. Please request a fresh OTP.' });
      return;
    }
    if (otpRecord.attempts >= 5) {
      res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
      return;
    }

    const ok = await bcrypt.compare(otp, otpRecord.otpHash);
    if (!ok) {
      await prisma.accountOtp.update({ where: { id: otpRecord.id }, data: { attempts: { increment: 1 } } });
      res.status(400).json({ error: 'Invalid verification OTP.' });
      return;
    }

    const collision = await prisma.user.findUnique({ where: { email: cleanNewEmail } });
    if (collision && collision.id !== req.user!.id) {
      res.status(409).json({ error: 'Email already claimed by another account.' });
      return;
    }

    const [, updatedUser] = await prisma.$transaction([
      prisma.accountOtp.update({ where: { id: otpRecord.id }, data: { usedAt: new Date() } }),
      prisma.user.update({
        where: { id: req.user!.id },
        data: { email: cleanNewEmail },
        include: { department: true },
      }),
    ]);

    const token = jwt.sign(
      { id: updatedUser.id, email: updatedUser.email, role: updatedUser.role, name: updatedUser.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    await logActivity(updatedUser.id, 'CHANGE_EMAIL_OTP', 'USER', updatedUser.id, `User updated login email to ${updatedUser.email} via verified OTP.`);

    res.json({
      message: `Login email updated to ${updatedUser.email} successfully!`,
      token,
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        role: updatedUser.role,
        department: updatedUser.department?.name,
        phone: updatedUser.phone,
      },
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update login email.' });
  }
});

// POST /api/auth/login-otp/send - Request an on-demand 6-digit sign-in OTP anytime
router.post('/login-otp/send', otpRequestRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const domainSetting = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const domainCheck = validateAllowedEmail(rawEmail, domainSetting?.value);
    if (!domainCheck.valid) {
      res.status(400).json({ error: domainCheck.error });
      return;
    }

    const user = await findActiveAccountForOtp(domainCheck.normalizedEmail, res);
    if (!user) return;

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = await bcrypt.hash(otpCode, 8);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.accountOtp.updateMany({
      where: { email: user.email, purpose: 'LOGIN_OTP', usedAt: null },
      data: { usedAt: new Date() },
    });

    await prisma.accountOtp.create({
      data: { email: user.email, userId: user.id, purpose: 'LOGIN_OTP', otpHash, expiresAt },
    });

    const mailRes = await sendAccountOtpEmail({
      to: user.email,
      otpCode,
      purpose: 'LOGIN_OTP',
      recipientName: user.name,
    });

    if (!mailRes.delivered) {
      res.status(503).json({
        error:
          mailRes.error ||
          'Unable to send login OTP email. Add BREVO_API_KEY + BREVO_SENDER_EMAIL or SMTP credentials on server.',
      });
      return;
    }

    await logActivity(user.id, 'LOGIN_OTP_SENT', 'USER', user.id, `One-time login OTP sent via ${mailRes.channel} to ${user.email}.`);

    res.json({
      message: `6-digit sign-in OTP sent to ${user.email} (valid 10 minutes).`,
      ...(process.env.NODE_ENV !== 'production' && mailRes.channel === 'SIMULATED' ? { simulatedOtpPreview: otpCode } : {}),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate sign-in OTP.' });
  }
});

// POST /api/auth/login-otp/verify - Verify 6-digit Email OTP and sign user in
router.post('/login-otp/verify', authRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();

    if (!cleanEmail || !otp) {
      res.status(400).json({ error: 'Email and 6-digit OTP are required.' });
      return;
    }

    const otpRecord = await prisma.accountOtp.findFirst({
      where: { email: cleanEmail, purpose: 'LOGIN_OTP', usedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.expiresAt < new Date()) {
      res.status(400).json({ error: 'OTP has expired or does not exist. Click Resend OTP for a fresh code.' });
      return;
    }
    if (otpRecord.attempts >= 5) {
      res.status(429).json({ error: 'Too many invalid OTP attempts. Please click Resend OTP for a fresh code.' });
      return;
    }

    const ok = await bcrypt.compare(otp, otpRecord.otpHash);
    if (!ok) {
      await prisma.accountOtp.update({ where: { id: otpRecord.id }, data: { attempts: { increment: 1 } } });
      res.status(400).json({ error: 'Invalid OTP code. Please check your inbox and try again.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { department: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Account is not active.' });
      return;
    }

    await prisma.accountOtp.update({ where: { id: otpRecord.id }, data: { usedAt: new Date() } });

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    await logActivity(user.id, 'LOGIN_OTP', 'USER', user.id, `User ${user.name} signed in via verified Email OTP.`);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department?.name,
        phone: user.phone,
      },
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to verify sign-in OTP.' });
  }
});

export default router;
