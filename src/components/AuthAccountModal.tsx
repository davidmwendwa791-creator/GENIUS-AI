import { KeyRound, Loader2, Mail, Phone, ShieldAlert, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { COUNTRY_CODES } from '../lib/countries.ts';
import type { AccountType, UserProfile } from '../types/genius.ts';

interface AuthAccountModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function AuthAccountModal({
  open,
  onClose,
  onAuthenticated,
  onNotify,
}: AuthAccountModalProps) {
  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [countryCode, setCountryCode] = useState('+254');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('individual');
  const [companyName, setCompanyName] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    apiFetch<{ configured: boolean }>('/api/auth/google/status')
      .then((res) => setGoogleConfigured(res.configured))
      .catch(() => setGoogleConfigured(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;

      const payload = event.data as { type?: string; message?: string } | undefined;
      if (!payload?.type) return;

      if (payload.type === 'OAUTH_AUTH_ERROR') {
        setGoogleLoading(false);
        setErrorMsg(payload.message || 'Google Sign-In did not complete.');
        return;
      }

      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        try {
          const res = await fetch('/api/auth/google/exchange', {
            method: 'POST',
            credentials: 'include',
          });
          const json = (await res.json()) as { token?: string; user?: UserProfile; error?: string };
          if (!res.ok || !json.token || !json.user) {
            throw new Error(json.error || 'Could not complete Google Sign-In.');
          }
          setAuthToken(json.token);
          onAuthenticated(json.user);
          onClose();
          onNotify(`Welcome, ${json.user.fullName}.`);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In exchange failed.');
        } finally {
          setGoogleLoading(false);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, onAuthenticated, onClose, onNotify]);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
      onClose();
      onNotify(`Welcome back, ${res.user.fullName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          password,
          countryCode,
          phoneNumber,
          accountType,
          companyName,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
      onClose();
      onNotify(`Welcome to GENIUS AI, ${res.user.fullName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      onNotify(res.message);
      setTab('login');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Password recovery unavailable.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignInClick = async () => {
    if (!googleConfigured) {
      setErrorMsg(
        'Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets. Please register or sign in with email and password below.'
      );
      return;
    }

    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const res = await fetch('/api/auth/google/url', { credentials: 'include' });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        throw new Error(json.error || 'Could not initialize Google Sign-In.');
      }

      const popup = window.open(json.url, 'genius_google_oauth', 'width=540,height=680');
      if (!popup) {
        setGoogleLoading(false);
        setErrorMsg('Please allow pop-ups in your browser to complete Google Sign-In.');
        return;
      }
      popupRef.current = popup;

      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setGoogleLoading(false);
        }
      }, 500);
    } catch (err) {
      setGoogleLoading(false);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to launch Google Sign-In.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-4 backdrop-blur-sm">
      <div className="surface-porcelain max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl p-6">
        <div className="flex items-start justify-between gap-3 border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
          <div>
            <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
              GENIUS AI Account
            </p>
            <h2 className="text-xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
              {tab === 'login'
                ? 'Sign In to Your Workspace'
                : tab === 'register'
                  ? 'Create Your Account'
                  : 'Password Recovery'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-[#42352F] transition hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-[#F3E9DC] p-1 dark:bg-[#211B1B]">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'login'
                ? 'bg-[#FFFDF9] text-[#211B1B] shadow-sm dark:bg-[#302626] dark:text-[#E8CEA0]'
                : 'text-[#42352F] dark:text-[#A99B8F]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'register'
                ? 'bg-[#FFFDF9] text-[#211B1B] shadow-sm dark:bg-[#302626] dark:text-[#E8CEA0]'
                : 'text-[#42352F] dark:text-[#A99B8F]'
            }`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('forgot');
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'forgot'
                ? 'bg-[#FFFDF9] text-[#211B1B] shadow-sm dark:bg-[#302626] dark:text-[#E8CEA0]'
                : 'text-[#42352F] dark:text-[#A99B8F]'
            }`}
          >
            Recover
          </button>
        </div>

        {errorMsg && (
          <div className="surface-blush mt-4 flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {tab !== 'forgot' && (
          <button
            type="button"
            disabled={googleLoading}
            onClick={handleGoogleSignInClick}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] py-2.5 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] disabled:opacity-60 dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:hover:border-[#D8B77C]/60"
          >
            {googleLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#D8B77C]" />
            ) : (
              <Mail className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
            )}
            <span>
              {googleLoading
                ? 'Connecting to Google...'
                : `Continue with Google ${googleConfigured === false ? '(Requires OAuth Setup)' : ''}`}
            </span>
          </button>
        )}

        {tab === 'login' && (
          <form onSubmit={handleLogin} className="mt-4 space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="btn-champagne flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              <span>Sign In</span>
            </button>
          </form>
        )}

        {tab === 'register' && (
          <form onSubmit={handleRegister} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                Full Name
              </label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Amina Wanjiku"
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="amina@company.co.ke"
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                International Phone Number
              </label>
              <div className="flex gap-2">
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-36 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-2 text-xs font-medium text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={`${c.iso}-${c.code}`} value={c.code}>
                      {c.iso} {c.code}
                    </option>
                  ))}
                </select>
                <div className="relative flex-1">
                  <Phone className="absolute top-2.5 left-3 h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                  <input
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="712 345 678"
                    className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] py-2 pr-3 pl-9 text-sm font-mono text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Account Type
                </label>
                <select
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as AccountType)}
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                >
                  <option value="individual">Individual</option>
                  <option value="student">Student</option>
                  <option value="professional">Professional</option>
                  <option value="creator">Creator</option>
                  <option value="business">Business</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Organization (Opt.)
                </label>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Company / School"
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                Password (min 8 chars)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-champagne flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              <span>Create GENIUS AI Account</span>
            </button>
          </form>
        )}

        {tab === 'forgot' && (
          <form onSubmit={handleForgotPassword} className="mt-4 space-y-4">
            <p className="text-xs leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
              Enter your registered email address to request password recovery instructions.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="btn-obsidian w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
            >
              {loading ? 'Checking...' : 'Request Recovery Link'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
