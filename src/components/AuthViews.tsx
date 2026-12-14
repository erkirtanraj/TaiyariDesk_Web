import { ArrowLeft, CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest, setAuthToken } from '../lib/api';
import { pickLocale, t } from '../lib/i18n';
import type { AuthUser, ExamItem, Locale } from '../types';
import type { AppView } from './Navbar';

interface AuthViewsProps {
  initialMode?: 'login' | 'register' | 'setup-admin' | 'forgot';
  initialReferralCode?: string;
  adminSetupRequired: boolean;
  popularExams: ExamItem[];
  brandName: string;
  locale: Locale;
  onAuthSuccess: (user: AuthUser, verificationToken?: string) => void;
  onNavigate: (view: AppView) => void;
}

export function AuthViews({
  initialMode = 'login',
  initialReferralCode = '',
  adminSetupRequired,
  popularExams,
  brandName,
  locale,
  onAuthSuccess,
  onNavigate,
}: AuthViewsProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'setup-admin' | 'forgot'>(
    initialMode === 'setup-admin' && !adminSetupRequired ? 'login' : initialMode
  );

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [targetExamId, setTargetExamId] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [infoMessage, setInfoMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const resetMessages = () => {
    setError('');
    setInfoMessage('');
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: AuthUser;
        verificationToken?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: {
          name,
          email,
          phone,
          password,
          preferred_locale: locale,
          target_exam_id: targetExamId ? Number(targetExamId) : null,
          referral_code: referralCode.trim() ? referralCode.trim().toUpperCase() : undefined,
        },
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user, res.verificationToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetupAdmin = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/setup-admin', {
        method: 'POST',
        body: { name, email, password },
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Super Admin setup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotRequest = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string; resetToken?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email },
      });
      setInfoMessage(res.message);
      if (res.resetToken) {
        setResetTokenInput(res.resetToken);
      }
      setResetStep('confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start password reset.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetConfirm = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { token: resetTokenInput, password },
      });
      setInfoMessage('Password updated successfully. You can now sign in with your new password.');
      setPassword('');
      setResetStep('request');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="max-w-lg mx-auto px-4 py-12">
      <button
        type="button"
        onClick={() => onNavigate({ type: 'home' })}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        {t(locale, 'backToHome')}
      </button>

      {/* First-Run Super Admin Setup Callout (when no Super Admin exists yet) */}
      {adminSetupRequired && mode !== 'setup-admin' && (
        <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-amber-950 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
              First-Run Super Admin Setup Available
            </p>
            <p className="text-xs text-amber-900 leading-relaxed">
              No Super Admin account has been claimed yet. Claim the initial Super Admin account to manage roles, exam categories, and CMS settings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setMode('setup-admin');
            }}
            className="px-3 py-1.5 text-xs font-semibold bg-amber-900 text-white rounded-lg whitespace-nowrap shrink-0 hover:bg-amber-800 cursor-pointer"
          >
            Claim Admin
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        {/* Segmented Auth Mode Tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setMode('login');
            }}
            className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {locale === 'hi' ? 'लॉगिन' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setMode('register');
            }}
            className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {locale === 'hi' ? 'छात्र पंजीकरण' : 'Student Register'}
          </button>
          {adminSetupRequired && (
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setMode('setup-admin');
              }}
              className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'setup-admin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Super Admin
            </button>
          )}
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}
        {infoMessage && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{infoMessage}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {locale === 'hi' ? `${brandName} में लॉगिन करें` : `Sign in to ${brandName}`}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {locale === 'hi'
                  ? 'अपने छात्र या एडमिन खाते से प्रवेश करें।'
                  : 'Access your student dashboard or administrative console.'}
              </p>
            </div>
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setResetStep('request');
                    setMode('forgot');
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="w-full py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Signing in...' : locale === 'hi' ? 'लॉगिन करें' : 'Sign In'}
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {locale === 'hi' ? 'नया छात्र खाता बनाएं' : 'Create Student Account'}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {locale === 'hi'
                  ? 'निःशुल्क खाता बनाएं और हिंदी व अंग्रेजी में पाठ्यक्रम ट्रैक करें।'
                  : 'Register free to track target exams, bilingual syllabi, and updates.'}
              </p>
            </div>
            <div>
              <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="reg-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rahul Kumar"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number
                </label>
                <input
                  id="reg-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="reg-exam" className="block text-xs font-semibold text-slate-700 mb-1">
                Target Examination (Optional)
              </label>
              <select
                id="reg-exam"
                value={targetExamId}
                onChange={(e) => setTargetExamId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select primary exam goal</option>
                {popularExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {pickLocale(locale, ex.name_en, ex.name_hi)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reg-referral" className="block text-xs font-semibold text-slate-700 mb-1">
                {locale === 'hi' ? 'रेफरल कोड (वैकल्पिक)' : 'Referral Code (Optional)'}
              </label>
              <input
                id="reg-referral"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="e.g. TDRAHUL12"
                className="w-full px-3.5 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Password (min 8 chars, letter + number)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="w-full py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Creating Account...' : locale === 'hi' ? 'पंजीकरण पूरा करें' : 'Create Student Account'}
            </button>
          </form>
        )}

        {mode === 'setup-admin' && adminSetupRequired && (
          <form onSubmit={handleSetupAdmin} className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Initialize Super Admin
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                One-time setup to claim the Super Admin account with your chosen password. This route locks automatically once claimed.
              </p>
            </div>
            <div>
              <label htmlFor="admin-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Administrator Name
              </label>
              <input
                id="admin-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Platform Administrator"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Super Admin Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@taiyaridesk.in"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Strong Password (min 8 chars, letter + number)
              </label>
              <input
                id="admin-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Initializing...' : 'Claim Super Admin Account'}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <KeyRound className="w-5 h-5 text-blue-700" />
              <h1 className="font-display text-xl font-bold">Password Reset</h1>
            </div>

            {resetStep === 'request' ? (
              <form onSubmit={handleForgotRequest} className="space-y-4">
                <p className="text-sm text-slate-600">
                  Enter your registered email address to issue a time-limited password reset code.
                </p>
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
                >
                  {busy ? 'Issuing Reset Code...' : 'Request Reset Code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetConfirm} className="space-y-4">
                <div>
                  <label htmlFor="reset-token" className="block text-xs font-semibold text-slate-700 mb-1">
                    Reset Code
                  </label>
                  <input
                    id="reset-token"
                    required
                    value={resetTokenInput}
                    onChange={(e) => setResetTokenInput(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-semibold text-slate-700 mb-1">
                    New Password
                  </label>
                  <input
                    id="reset-new-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
                >
                  {busy ? 'Updating...' : 'Set New Password'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
