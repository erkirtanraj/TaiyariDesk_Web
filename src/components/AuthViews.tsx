import {
  CheckCircle2,
  Gift,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  Phone,
  ShieldCheck,
  Target,
  User,
  UserPlus,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest, setAuthToken } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { AuthUser, ExamItem, Locale } from '../types';
import type { AppView } from './Navbar';

interface AuthViewsProps {
  initialMode?: 'login' | 'register' | 'forgot';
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
}: AuthViewsProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'setup-admin' | 'forgot'>(initialMode);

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
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-lg mx-auto px-4 pt-8 pb-14">
      <div className="bg-gradient-to-b from-white via-blue-50/35 to-blue-50/75 border border-blue-200/90 rounded-2xl overflow-hidden shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="bg-gradient-to-r from-[#1d4ed8] via-[#1e3a8a] to-[#047857] px-6 py-5 text-white">
          <p className="text-[11px] font-semibold tracking-wide text-amber-200 no-justify">
            {locale === 'hi' ? 'TaiyariDesk एकीकृत लॉगिन पोर्टल' : 'TaiyariDesk Unified Access Portal'}
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white mt-0.5">
            {mode === 'login'
              ? locale === 'hi'
                ? 'अपने खाते में साइन इन करें'
                : 'Sign In to Your Account'
              : mode === 'register'
              ? locale === 'hi'
                ? 'नया छात्र खाता बनाएं'
                : 'Create Your Student Account'
              : mode === 'setup-admin'
              ? locale === 'hi'
                ? 'प्रारंभिक पोर्टल सेटअप'
                : 'First-Time Portal Setup'
              : locale === 'hi'
              ? 'पासवर्ड रीसेट करें'
              : 'Reset Your Password'}
          </h1>
        </div>
        <div className="p-6 sm:p-8">
        {/* Clean 2-Tab Segmented Auth Switcher (Sign In & Register only) */}
        <div className="flex items-center gap-1 p-1 bg-white/90 border border-blue-200/70 rounded-lg mb-6 shadow-xs">
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setMode('login');
            }}
            className={`flex-1 py-2 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              mode === 'login' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900 hover:bg-blue-50/70'
            }`}
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {locale === 'hi' ? 'साइन इन' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setMode('register');
            }}
            className={`flex-1 py-2 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              mode === 'register' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900 hover:bg-emerald-50/70'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {locale === 'hi' ? 'पंजीकरण' : 'Register'}
          </button>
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
              <h2 className="font-display text-2xl font-bold text-slate-900">
                {locale === 'hi' ? `${brandName} में साइन इन करें` : `Sign in to ${brandName}`}
              </h2>
              <p className="text-sm text-slate-600 mt-1 no-justify">
                {locale === 'hi'
                  ? 'छात्र, शिक्षक, एडमिन और सुपर एडमिन सभी यहाँ से साइन इन कर सकते हैं।'
                  : 'Students, Instructors, Admins, and Super Admins can all sign in here.'}
              </p>
            </div>
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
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
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="w-full py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              {busy ? 'Signing in...' : locale === 'hi' ? 'साइन इन करें' : 'Sign In'}
            </button>

            {adminSetupRequired && (
              <div className="pt-3 border-t border-blue-200/70 text-center">
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setMode('setup-admin');
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-blue-800 hover:underline cursor-pointer"
                >
                  {locale === 'hi'
                    ? 'पहली बार पोर्टल सेटअप कर रहे हैं? प्रारंभिक एडमिन खाता बनाएं'
                    : 'First-time portal setup? Initialize admin account'}
                </button>
              </div>
            )}
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                {locale === 'hi' ? 'नया छात्र खाता बनाएं' : 'Create Student Account'}
              </h2>
              <p className="text-sm text-slate-600 mt-1 no-justify">
                {locale === 'hi'
                  ? 'निःशुल्क खाता बनाएं और हिंदी व अंग्रेजी में पाठ्यक्रम ट्रैक करें।'
                  : 'Register free to track target exams, bilingual syllabi, and updates.'}
              </p>
            </div>
            <div>
              <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="reg-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Rahul Kumar"
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="reg-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="reg-exam" className="block text-xs font-semibold text-slate-700 mb-1">
                Target Examination (Optional)
              </label>
              <div className="relative">
                <Target className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <select
                  id="reg-exam"
                  value={targetExamId}
                  onChange={(e) => setTargetExamId(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select primary exam goal</option>
                  {popularExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {pickLocale(locale, ex.name_en, ex.name_hi)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="reg-referral" className="block text-xs font-semibold text-slate-700 mb-1">
                {locale === 'hi' ? 'रेफरल कोड (वैकल्पिक)' : 'Referral Code (Optional)'}
              </label>
              <div className="relative">
                <Gift className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="reg-referral"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="e.g. TDRAHUL12"
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Password (min 8 chars, letter + number)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="w-full py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              {busy ? 'Creating Account...' : locale === 'hi' ? 'पंजीकरण पूरा करें' : 'Create Student Account'}
            </button>
          </form>
        )}

        {mode === 'setup-admin' && adminSetupRequired && (
          <form onSubmit={handleSetupAdmin} className="space-y-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                {locale === 'hi' ? 'प्रारंभिक एडमिन सेटअप' : 'Initialize Portal Admin'}
              </h2>
              <p className="text-sm text-slate-600 mt-1 no-justify">
                {locale === 'hi'
                  ? 'केवल एक बार के लिए मुख्य एडमिन खाता बनाएं। इसके बाद सभी एडमिन सामान्य साइन इन से लॉगिन कर सकेंगे।'
                  : 'One-time setup to create the initial administrator account. Afterwards, Super Admins and Admins sign in using the standard Sign In tab.'}
              </p>
            </div>
            <div>
              <label htmlFor="admin-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Administrator Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="admin-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Platform Administrator"
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Administrator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@taiyaridesk.in"
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Strong Password (min 8 chars, letter + number)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="admin-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {busy ? 'Initializing...' : 'Create Initial Admin Account'}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <KeyRound className="w-5 h-5 text-blue-700" />
              <h2 className="font-display text-xl font-bold">Password Reset</h2>
            </div>

            {resetStep === 'request' ? (
              <form onSubmit={handleForgotRequest} className="space-y-4">
                <p className="text-sm text-slate-600 no-justify">
                  Enter your registered email address to issue a time-limited password reset code.
                </p>
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  {busy ? 'Issuing Reset Code...' : 'Request Reset Code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetConfirm} className="space-y-4">
                <div>
                  <label htmlFor="reset-token" className="block text-xs font-semibold text-slate-700 mb-1">
                    Reset Code
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="reset-token"
                      required
                      value={resetTokenInput}
                      onChange={(e) => setResetTokenInput(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-semibold text-slate-700 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="reset-new-password"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  {busy ? 'Updating...' : 'Set New Password'}
                </button>
              </form>
            )}
          </div>
        )}
        </div>
      </div>
      </div>
    </main>
  );
}
