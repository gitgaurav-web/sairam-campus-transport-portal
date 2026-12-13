import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import { apiRequest } from '../services/api';
import { validatePortalEmail, DEFAULT_ALLOWED_EMAIL_DOMAINS } from '../utils/emailValidation';
import {
  Lock,
  Mail,
  ArrowRight,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Building,
} from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { user, login, loginWithGoogle, loginDemo, updateSessionUser } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/';

  useEffect(() => {
    if (user) {
      navigate(redirect, { replace: true });
    }
  }, [user, navigate, redirect]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPersonaPicker, setShowPersonaPicker] = useState(true);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState(true);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([...DEFAULT_ALLOWED_EMAIL_DOMAINS]);

  // Login via Email OTP Modal State
  const [loginOtpOpen, setLoginOtpOpen] = useState(false);
  const [loginOtpStep, setLoginOtpStep] = useState<'EMAIL' | 'OTP'>('EMAIL');
  const [loginOtpEmail, setLoginOtpEmail] = useState('');
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [loginOtpBusy, setLoginOtpBusy] = useState(false);
  const [loginOtpMsg, setLoginOtpMsg] = useState<string | null>(null);
  const [loginOtpErr, setLoginOtpErr] = useState<string | null>(null);

  const requestLoginOtp = async (targetEmail?: string) => {
    const cleanTarget = (targetEmail ?? loginOtpEmail).trim().toLowerCase();
    setLoginOtpErr(null);
    setLoginOtpMsg(null);
    if (!cleanTarget) {
      setLoginOtpErr('Please enter your registered email address.');
      return;
    }
    try {
      setLoginOtpBusy(true);
      const res = await apiRequest<{ message: string; simulatedOtpPreview?: string }>('/auth/login-otp/send', {
        method: 'POST',
        body: JSON.stringify({ email: cleanTarget }),
      });
      setLoginOtpMsg(
        res.simulatedOtpPreview
          ? `${res.message} (Dev OTP Preview: ${res.simulatedOtpPreview})`
          : res.message
      );
      setLoginOtpStep('OTP');
    } catch (err: any) {
      setLoginOtpErr(err.message || 'Could not send sign-in OTP.');
    } finally {
      setLoginOtpBusy(false);
    }
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestLoginOtp();
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginOtpErr(null);
    setLoginOtpMsg(null);
    try {
      setLoginOtpBusy(true);
      const res = await apiRequest<{ token: string; user: any }>('/auth/login-otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          email: loginOtpEmail.trim().toLowerCase(),
          otp: loginOtpCode.trim(),
        }),
      });
      updateSessionUser(res.token, res.user);
      setLoginOtpOpen(false);
      navigate(redirect);
    } catch (err: any) {
      setLoginOtpErr(err.message || 'Invalid or expired OTP.');
    } finally {
      setLoginOtpBusy(false);
    }
  };

  // Forgot Password (Email OTP) Modal State
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'EMAIL' | 'OTP'>('EMAIL');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);
  const [forgotErr, setForgotErr] = useState<string | null>(null);

  const requestForgotOtp = async (targetEmail?: string) => {
    const cleanTarget = (targetEmail ?? forgotEmail).trim().toLowerCase();
    setForgotErr(null);
    setForgotMsg(null);
    if (!cleanTarget) {
      setForgotErr('Please enter your registered email address.');
      return;
    }
    try {
      setForgotBusy(true);
      const res = await apiRequest<{ message: string; simulatedOtpPreview?: string }>('/auth/forgot-password/send-otp', {
        method: 'POST',
        body: JSON.stringify({ email: cleanTarget }),
      });
      setForgotMsg(
        res.simulatedOtpPreview
          ? `${res.message} (Dev OTP Preview: ${res.simulatedOtpPreview})`
          : res.message
      );
      setForgotStep('OTP');
    } catch (err: any) {
      setForgotErr(err.message || 'Could not send OTP.');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleSendForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestForgotOtp();
  };

  const handleResetPasswordOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErr(null);
    setForgotMsg(null);
    try {
      setForgotBusy(true);
      const res = await apiRequest<{ message: string }>('/auth/forgot-password/reset', {
        method: 'POST',
        body: JSON.stringify({
          email: forgotEmail.trim().toLowerCase(),
          otp: forgotOtp.trim(),
          newPassword: forgotNewPassword,
        }),
      });
      setForgotMsg(res.message);
      setEmail(forgotEmail.trim().toLowerCase());
      setTimeout(() => {
        setForgotOpen(false);
        setForgotStep('EMAIL');
        setForgotOtp('');
        setForgotNewPassword('');
      }, 1500);
    } catch (err: any) {
      setForgotErr(err.message || 'OTP verification failed.');
    } finally {
      setForgotBusy(false);
    }
  };

  useEffect(() => {
    apiRequest<{ demoLoginEnabled?: boolean; allowedEmailDomains?: string[] }>('/health')
      .then((res) => {
        if (typeof res?.demoLoginEnabled === 'boolean') {
          setDemoLoginEnabled(res.demoLoginEnabled);
        }
        if (Array.isArray(res?.allowedEmailDomains) && res.allowedEmailDomains.length > 0) {
          setAllowedDomains(res.allowedEmailDomains);
        }
      })
      .catch(() => {
        // Keep current fallback in dev
      });
  }, []);

  const googleClientId =
    ((import.meta as any).env?.VITE_GOOGLE_CLIENT_ID as string) ||
    '942810506433-51b9mhg7lkmp3cc6s9mseju5aiodnti2.apps.googleusercontent.com';

  const handleGoogleCredentialResponse = async (response: any) => {
    try {
      setLoading(true);
      setError(null);
      const idToken = response.credential;
      if (!idToken) throw new Error('No credential received from Google.');

      const base64Url = idToken.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const payload = JSON.parse(jsonPayload);

      await loginWithGoogle({
        email: payload.email,
        name: payload.name,
        token: idToken,
      });
      navigate(redirect);
    } catch (err: any) {
      setError(err.message || 'Google Institutional verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const triggerGoogleSignIn = () => {
    setError(null);

    if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      try {
        const client = (window as any).google.accounts.oauth2.initTokenClient({
          client_id: googleClientId,
          scope: 'email profile openid',
          callback: async (tokenResponse: any) => {
            if (tokenResponse.error) {
              if (tokenResponse.error !== 'popup_closed_by_user') {
                setError(`Google Sign-in: ${tokenResponse.error_description || tokenResponse.error}`);
              }
              return;
            }
            if (tokenResponse.access_token) {
              try {
                setLoading(true);
                const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
                });
                const profile = await res.json();
                if (!profile.email) {
                  throw new Error('Could not retrieve email from Google account.');
                }
                await loginWithGoogle({
                  email: profile.email,
                  name: profile.name,
                  token: tokenResponse.access_token,
                });
                navigate(redirect);
              } catch (err: any) {
                setError(err.message || 'Google Institutional verification failed.');
              } finally {
                setLoading(false);
              }
            }
          },
        });
        client.requestAccessToken({ prompt: 'select_account' });
        return;
      } catch (err) {
        console.warn('OAuth2 client failed:', err);
      }
    }

    if (typeof window !== 'undefined' && (window as any).google?.accounts?.id) {
      try {
        (window as any).google.accounts.id.initialize({
          client_id: googleClientId,
          callback: handleGoogleCredentialResponse,
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        (window as any).google.accounts.id.prompt();
        return;
      } catch (err) {
        console.warn('Google GSI prompt failed:', err);
      }
    }

    setError('Google Sign-in is initializing. Please check connection and try again.');
  };

  const sairamPersonas = [
    {
      roleTitle: 'College Master Admin (Full Handover Control)',
      name: 'College Master Admin',
      email: 'admin@sairamce.edu.in',
      roleBadge: 'MASTER ADMIN',
      badgeColor: 'bg-purple-900/50 text-purple-300 border-purple-700/60',
      icon: '🛡️',
      desc: 'Full System Handover Account • Users, Passwords, Settings, Fleet & Logs',
      pass: 'admin123',
    },
    {
      roleTitle: 'Transport Superintendent / Manager',
      name: 'Campus Transport Manager',
      email: 'estate.admin@sairamce.edu.in',
      roleBadge: 'TRANSPORT MANAGER',
      badgeColor: 'bg-blue-900/50 text-blue-300 border-blue-700/60',
      icon: '🚌',
      desc: 'Mob: 9840112233 • Fleet Allocation, Drivers, Reminders & Control Center',
      pass: 'password123',
    },
    {
      roleTitle: 'Campus Principal (Stage 2 Final Approver)',
      name: 'Principal (SSCE)',
      email: 'principal@sairamce.edu.in',
      roleBadge: 'PRINCIPAL',
      badgeColor: 'bg-indigo-900/50 text-indigo-300 border-indigo-700/60',
      icon: '🎓',
      desc: 'Stage 2 Approver • Reviews vehicle-allocated requests & dispatches Gate Passes',
      pass: 'principal123',
    },
    {
      roleTitle: 'Chief Operating Officer (Read-Only + Downloads)',
      name: 'Arun Kumar R (COO)',
      email: 'coo@sairamce.edu.in',
      roleBadge: 'COO (READ-ONLY)',
      badgeColor: 'bg-cyan-900/50 text-cyan-300 border-cyan-700/60',
      icon: '📊',
      desc: 'Mob: 9840998877 • View All Fleet, Trips, Reports & Download PDFs/CSVs',
      pass: 'password123',
    },
    {
      roleTitle: 'HOD - Computer Science (CSE)',
      name: 'Dr. Smitha J A',
      email: 'hod.cse@sairamce.edu.in',
      roleBadge: 'HOD / FACULTY',
      badgeColor: 'bg-emerald-900/50 text-emerald-300 border-emerald-700/60',
      icon: '🎓',
      desc: 'Mob: 9626212446 • CSE Department Head',
      pass: 'faculty123',
    },
    {
      roleTitle: 'HOD - Science & Humanities (S&H)',
      name: 'Dr. HARI KRISHNA S',
      email: 'hod.hs@sairamce.edu.in',
      roleBadge: 'HOD / FACULTY',
      badgeColor: 'bg-teal-900/50 text-teal-300 border-teal-700/60',
      icon: '🔬',
      desc: 'Mob: 9845373762 • S&H Department Head',
      pass: 'Hari@123',
    },
    {
      roleTitle: 'CSE Faculty Coordinator',
      name: 'Prof. Amsa Lakshmi M',
      email: 'amsalakshmim.cse@sairamce.edu.in',
      roleBadge: 'FACULTY',
      badgeColor: 'bg-cyan-900/50 text-cyan-300 border-cyan-700/60',
      icon: '👩‍🏫',
      desc: 'Mob: 8545848866 • Faculty Coordinator',
      pass: 'faculty123',
    },
  ];

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const emailCheck = validatePortalEmail(email, true, allowedDomains);
    if (emailCheck.state === 'invalid') {
      setError(emailCheck.hint);
      return;
    }
    setLoading(true);
    try {
      await login(email, password);
      navigate(redirect);
    } catch (err: any) {
      setError(err.message || 'Login failed. Please verify credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectPersona = async (persona: (typeof sairamPersonas)[0]) => {
    setEmail(persona.email);
    setPassword(persona.pass);
    setError(null);
    setLoading(true);
    try {
      await loginDemo(persona.email);
      navigate(redirect);
    } catch (err: any) {
      setError(err.message || 'Persona login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-[92vh] flex items-center justify-center px-4 py-12 sm:px-6 lg:px-8 bg-slate-100 dark:bg-[#060A12] text-slate-900 dark:text-white overflow-hidden transition-colors duration-200">
      {/* Ambient Radial Glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] bg-blue-500/10 dark:bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] h-[340px] bg-amber-400/10 dark:bg-sky-500/10 rounded-full blur-[90px] pointer-events-none" />

      <div className="relative z-10 w-full max-w-[460px] space-y-6">
        {/* Top Branding Header */}
        <div className="text-center space-y-2">
          {/* Sairam College Emblem & Banner */}
          <div className="flex items-center justify-center gap-3 mb-4">
            <img
              src="/brand/sairam-emblem.png"
              alt="Sri Sairam College Seal"
              className="w-14 h-14 object-contain rounded-full bg-white p-0.5 shadow-sm border border-slate-200 dark:border-slate-700"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/images/sairam-seal.png';
              }}
            />
            <div className="text-left leading-tight">
              <span className="text-[11px] font-bold text-blue-900 dark:text-sky-400 italic tracking-wider block">Sri</span>
              <span className="text-2xl font-black text-blue-900 dark:text-sky-400 tracking-tight leading-none block uppercase">
                SAIRAM
              </span>
              <span className="text-[10px] font-bold text-slate-700 dark:text-sky-300 tracking-wider block uppercase">
                COLLEGE OF ENGINEERING
              </span>
              <span className="text-[9px] text-slate-500 dark:text-slate-400 font-medium block">
                Anekal, Bengaluru · sairamce.edu.in
              </span>
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Transport Portal Sign In
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
            Sign in with your college email, password, or 6-digit Email OTP.
          </p>
        </div>

        {/* Theme-Aware Login Card */}
        <div className="rounded-[28px] border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B132B]/85 backdrop-blur-2xl p-6 sm:p-8 shadow-xl shadow-slate-900/5 dark:shadow-blue-950/40 space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-200 text-xs flex items-start gap-2.5 animate-fadeIn">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Email / Password Form */}
          <form onSubmit={handlePasswordLogin} className="space-y-4">
            {/* Field: Institutional Email */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Email Address ({allowedDomains.map((d) => `@${d}`).join(' / ')})
              </label>
              {(() => {
                const emailValidation = email.trim()
                  ? validatePortalEmail(email, true, allowedDomains)
                  : null;
                const borderRing =
                  emailValidation?.state === 'valid'
                    ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                    : emailValidation?.state === 'invalid'
                    ? 'border-rose-500 ring-2 ring-rose-500/20'
                    : 'border-slate-300 dark:border-slate-700/80 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20';

                return (
                  <>
                    <div className="relative group">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 transition group-focus-within:text-blue-600 dark:group-focus-within:text-blue-400" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="faculty.dept@sairamce.edu.in"
                        required
                        className={`w-full pl-10 pr-4 py-2.5 rounded-xl border bg-slate-50 dark:bg-[#131E32] text-slate-900 dark:text-white text-xs font-medium placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden transition ${borderRing}`}
                      />
                    </div>
                    {emailValidation?.state === 'valid' && (
                      <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">✓ {emailValidation.hint}</p>
                    )}
                    {emailValidation?.state === 'invalid' && (
                      <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">✕ {emailValidation.hint}</p>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Field: Password */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(email.trim().toLowerCase());
                    setForgotStep('EMAIL');
                    setForgotErr(null);
                    setForgotMsg(null);
                    setForgotOpen(true);
                  }}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative group">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 transition group-focus-within:text-blue-600 dark:group-focus-within:text-blue-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#131E32] text-slate-900 dark:text-white text-xs font-medium placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 active:scale-[0.99] text-white font-bold text-xs tracking-wide shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>{loading ? 'Signing In...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setLoginOtpEmail(email.trim().toLowerCase());
                setLoginOtpCode('');
                setLoginOtpStep('EMAIL');
                setLoginOtpErr(null);
                setLoginOtpMsg(null);
                setLoginOtpOpen(true);
              }}
              className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-blue-700 dark:text-amber-400" />
              <span>Sign In with Email OTP</span>
            </button>
          </form>

          {/* Divider */}
          <div className="relative my-5 flex items-center justify-center">
            <div className="w-full border-t border-slate-200 dark:border-slate-800" />
            <span className="absolute px-3 bg-white dark:bg-[#0B132B] text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
              OR
            </span>
          </div>

          {/* Google Institutional SSO Button */}
          <button
            type="button"
            onClick={triggerGoogleSignIn}
            disabled={loading}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700/80 hover:border-slate-400 dark:hover:border-slate-600 bg-white hover:bg-slate-50 dark:bg-[#131D2E] dark:hover:bg-[#18253A] text-slate-800 dark:text-white font-bold text-xs tracking-wide transition shadow-xs active:scale-[0.99] disabled:opacity-50 cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          {/* Institutional Verification Active Notice */}
          <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Allowed: {allowedDomains.map((d) => `@${d}`).join(' & ')}
            </span>
          </div>
        </div>

        {/* 1-Click Institutional Demo Personas (Shown only when server permits demo mode) */}
        {demoLoginEnabled && (
          <div className="rounded-2xl border border-slate-800/80 bg-[#0B132B]/60 backdrop-blur-md p-4 space-y-3 ring-1 ring-white/5">
            <button
              type="button"
              onClick={() => setShowPersonaPicker(!showPersonaPicker)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-300 hover:text-white transition cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Quick 1-Click Institutional Demo Personas</span>
              </div>
              {showPersonaPicker ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
            </button>

            {showPersonaPicker && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 animate-fadeIn">
                {sairamPersonas.map((persona) => (
                  <button
                    key={persona.email}
                    type="button"
                    onClick={() => handleSelectPersona(persona)}
                    disabled={loading}
                    className="p-2.5 rounded-xl border border-slate-800/90 hover:border-blue-500/80 bg-[#131E32]/70 hover:bg-[#18263E] text-left transition group cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm">{persona.icon}</span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${persona.badgeColor}`}>
                        {persona.roleBadge}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-white mt-1 group-hover:text-blue-400 transition truncate">
                      {persona.name}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">{persona.email}</p>
                    <div className="flex items-center justify-between text-[9px] text-slate-400 pt-1 mt-1 border-t border-slate-800/60">
                      <span className="text-slate-400 truncate">{persona.desc}</span>
                      <span className="text-amber-400 font-mono font-bold shrink-0 ml-1">🔑 {persona.pass}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer Note */}
        <p className="text-center text-[10px] text-slate-500">
          Sri Sairam College of Engineering • Central Fleet &amp; Transport Management
        </p>
      </div>

      {/* Forgot Password via Free Email OTP Modal */}
      {forgotOpen && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setForgotOpen(false); }}
          className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto"
        >
          <div className="w-full max-w-md my-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1628] p-6 space-y-4 shadow-2xl text-slate-900 dark:text-white">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Reset Password via Email OTP</h3>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Close ✕
              </button>
            </div>

            {forgotErr && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span>{forgotErr}</span>
              </div>
            )}
            {forgotMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-700 dark:text-emerald-200">
                {forgotMsg}
              </div>
            )}

            {forgotStep === 'EMAIL' ? (
              <form onSubmit={handleSendForgotOtp} className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Enter your registered email to receive a 6-digit recovery OTP.
                </p>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    if (forgotErr) setForgotErr(null);
                  }}
                  placeholder="your.name@sairamce.edu.in"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#131E32] text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={forgotBusy}
                  className="w-full py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white disabled:opacity-50 text-xs font-bold cursor-pointer"
                >
                  {forgotBusy ? 'Checking Email...' : 'Send Recovery OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPasswordOtp} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">6-Digit OTP</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={forgotOtp}
                    onChange={(e) => setForgotOtp(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#131E32] text-xs font-mono tracking-widest text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">New Password (Min 8 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#131E32] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Didn&apos;t receive code?</span>
                  <button
                    type="button"
                    disabled={forgotBusy}
                    onClick={() => requestForgotOtp(forgotEmail)}
                    className="text-[11px] font-bold text-blue-700 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {forgotBusy ? 'Sending...' : 'Resend OTP'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setForgotStep('EMAIL')}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 text-xs font-bold cursor-pointer"
                  >
                    {forgotBusy ? 'Verifying...' : 'Verify & Reset'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Login via On-Demand Email OTP Modal */}
      {loginOtpOpen && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setLoginOtpOpen(false); }}
          className="fixed inset-0 z-[120] flex items-start sm:items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto"
        >
          <div className="w-full max-w-md my-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1628] p-6 space-y-4 shadow-2xl text-slate-900 dark:text-white">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Sign In with Email OTP</h3>
              <button
                type="button"
                onClick={() => setLoginOtpOpen(false)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Close ✕
              </button>
            </div>

            {loginOtpErr && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span>{loginOtpErr}</span>
              </div>
            )}
            {loginOtpMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-700 dark:text-emerald-200">
                {loginOtpMsg}
              </div>
            )}

            {loginOtpStep === 'EMAIL' ? (
              <form onSubmit={handleSendLoginOtp} className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Enter your email ({allowedDomains.map((d) => `@${d}`).join(' / ')}) to get a 6-digit OTP.
                </p>
                <input
                  type="email"
                  required
                  value={loginOtpEmail}
                  onChange={(e) => {
                    setLoginOtpEmail(e.target.value);
                    if (loginOtpErr) setLoginOtpErr(null);
                  }}
                  placeholder="your.name@sairamce.edu.in"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#131E32] text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={loginOtpBusy}
                  className="w-full py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white disabled:opacity-50 text-xs font-bold cursor-pointer"
                >
                  {loginOtpBusy ? 'Checking Email...' : 'Send Login OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyLoginOtp} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    6-Digit OTP sent to {loginOtpEmail}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={loginOtpCode}
                    onChange={(e) => setLoginOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#131E32] text-xs font-mono tracking-widest text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Need a fresh OTP?</span>
                  <button
                    type="button"
                    disabled={loginOtpBusy}
                    onClick={() => requestLoginOtp(loginOtpEmail)}
                    className="text-[11px] font-bold text-blue-700 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {loginOtpBusy ? 'Sending...' : 'Resend OTP'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setLoginOtpStep('EMAIL')}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Change Email
                  </button>
                  <button
                    type="submit"
                    disabled={loginOtpBusy}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 text-xs font-bold cursor-pointer"
                  >
                    {loginOtpBusy ? 'Signing In...' : 'Verify & Sign In'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default LoginPage;
