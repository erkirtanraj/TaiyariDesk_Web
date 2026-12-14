import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthViews } from './components/AuthViews';
import { CbtExamRunner } from './components/CbtExamRunner';
import { CertificateVerifyView, CourseCatalog, CourseDetailView } from './components/CourseCatalog';
import { CmsPageView, ContactView, ExamDetailView, ExamDirectory } from './components/ExamCatalog';
import { ExamResultView } from './components/ExamResultView';
import { InstructorDashboard } from './components/InstructorDashboard';
import { LessonPlayer } from './components/LessonPlayer';
import { Navbar, type AppView } from './components/Navbar';
import { Footer, PublicPortal } from './components/PublicPortal';
import { CartCheckoutView, StorefrontView } from './components/StorefrontAndCheckout';
import { StudentDashboard } from './components/StudentDashboard';
import { TestSeriesCatalog } from './components/TestSeriesCatalog';
import { apiRequest, setAuthToken } from './lib/api';
import { applyThemeToDocument, mergeSiteSettings } from './lib/themeSettings';
import type { AuthUser, Locale, PublicBootstrap } from './types';

function isGlobalAdminUser(u: AuthUser | null): boolean {
  if (!u) return false;
  return (
    u.roles.includes('super_admin') ||
    u.roles.includes('admin') ||
    (u.permissions.includes('dashboard.view') && !u.roles.includes('instructor'))
  );
}

function isScopedInstructorUser(u: AuthUser | null): boolean {
  if (!u) return false;
  return !isGlobalAdminUser(u) && (u.roles.includes('instructor') || u.permissions.includes('lms.instructor'));
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<PublicBootstrap | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [pendingVerifyToken, setPendingVerifyToken] = useState<string | undefined>(undefined);
  const [locale, setLocale] = useState<Locale>('en');
  const [view, setView] = useState<AppView>({ type: 'home' });
  const [referralCodeParam, setReferralCodeParam] = useState<string>('');
  const [previewSettings, setPreviewSettings] = useState<Record<string, string> | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref && ref.trim()) {
      setReferralCodeParam(ref.trim().toUpperCase());
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const [pub, authStatus] = await Promise.all([
        apiRequest<PublicBootstrap>('/api/public/bootstrap'),
        apiRequest<{ adminSetupRequired: boolean; user: AuthUser | null }>('/api/auth/status'),
      ]);
      setBootstrap(pub);
      setPreviewSettings(null);
      setAdminSetupRequired(authStatus.adminSetupRequired);
      if (authStatus.user) {
        setUser(authStatus.user);
      }
      applyThemeToDocument(pub.settings);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to TaiyariDesk server.');
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!bootstrap) return;
    applyThemeToDocument(previewSettings || bootstrap.settings);
  }, [bootstrap, previewSettings]);

  // SEO robots directive: noindex private student/instructor/admin/classroom/checkout screens
  useEffect(() => {
    const isPrivate = ['student', 'instructor', 'admin', 'learn', 'cbt', 'result', 'checkout'].includes(view.type);
    let metaRobots = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.name = 'robots';
      document.head.appendChild(metaRobots);
    }
    metaRobots.content = isPrivate ? 'noindex, nofollow' : 'index, follow';
  }, [view.type]);

  const handleNavigate = (nextView: AppView) => {
    if (nextView.type === 'admin') {
      if (!user) {
        setView({ type: 'auth', mode: 'login' });
        return;
      }
      if (!isGlobalAdminUser(user)) {
        setView(isScopedInstructorUser(user) ? { type: 'instructor' } : { type: 'student' });
        return;
      }
    }
    if (nextView.type === 'instructor') {
      if (!user) {
        setView({ type: 'auth', mode: 'login' });
        return;
      }
      if (!isScopedInstructorUser(user) && !isGlobalAdminUser(user)) {
        setView({ type: 'student' });
        return;
      }
    }
    if ((nextView.type === 'student' || nextView.type === 'cbt' || nextView.type === 'result') && !user) {
      setView({ type: 'auth', mode: 'login' });
      return;
    }
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAuthSuccess = (authedUser: AuthUser, verificationToken?: string) => {
    setUser(authedUser);
    setAdminSetupRequired(false);
    setPendingVerifyToken(verificationToken);
    if (authedUser.preferred_locale === 'hi' || authedUser.preferred_locale === 'en') {
      setLocale(authedUser.preferred_locale);
    }
    if (isGlobalAdminUser(authedUser)) {
      setView({ type: 'admin' });
    } else if (isScopedInstructorUser(authedUser)) {
      setView({ type: 'instructor' });
    } else {
      setView({ type: 'student' });
    }
    loadBootstrap();
  };

  const handleSignOut = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setPendingVerifyToken(undefined);
    setView({ type: 'home' });
    loadBootstrap();
  };

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
          <h1 className="font-display text-xl font-bold text-slate-900">Unable to load TaiyariDesk</h1>
          <p className="text-sm text-slate-600">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError('');
              loadBootstrap();
            }}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!bootstrap) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm font-medium text-slate-500">Loading TaiyariDesk...</p>
      </div>
    );
  }

  const activeRawSettings = previewSettings || bootstrap.settings;
  const effectiveTheme = mergeSiteSettings(activeRawSettings);
  const brandName = effectiveTheme.brand_name || 'TaiyariDesk';
  const isDistractionFreeCbt = view.type === 'cbt';

  return (
    <div
      className="min-h-screen flex flex-col text-slate-900"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      {!isDistractionFreeCbt && (
        <Navbar
          brandName={brandName}
          themeSettings={effectiveTheme}
          locale={locale}
          user={user}
          currentView={view}
          onNavigate={handleNavigate}
        />
      )}

      <div className="flex-1">
        {view.type === 'home' && (
          <PublicPortal
            bootstrap={bootstrap}
            locale={locale}
            onChangeLocale={setLocale}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'courses' && (
          <CourseCatalog
            locale={locale}
            initialCategory={view.categorySlug}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'course-detail' && (
          <CourseDetailView
            slug={view.slug}
            locale={locale}
            user={user}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'learn' && (
          <LessonPlayer
            slug={view.slug}
            initialLessonId={view.lessonId}
            locale={locale}
            user={user}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'verify-certificate' && (
          <CertificateVerifyView
            initialCode={view.code}
            locale={locale}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'exams' && (
          <ExamDirectory
            categories={bootstrap.categories}
            locale={locale}
            initialCategory={view.categorySlug}
            initialQuery={view.initialQuery}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'exam-detail' && (
          <ExamDetailView slug={view.slug} locale={locale} onNavigate={handleNavigate} />
        )}

        {view.type === 'test-series' && (
          <TestSeriesCatalog
            categories={bootstrap.categories}
            locale={locale}
            user={user}
            initialCategory={view.categorySlug}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'store' && (
          <StorefrontView locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'checkout' && (
          <CartCheckoutView locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'cbt' && user && (
          <CbtExamRunner
            attemptId={view.attemptId}
            user={user}
            locale={locale}
            onChangeLocale={setLocale}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'result' && user && (
          <ExamResultView
            attemptId={view.attemptId}
            locale={locale}
            onChangeLocale={setLocale}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'page' && (
          <CmsPageView slug={view.slug} locale={locale} onNavigate={handleNavigate} />
        )}

        {view.type === 'contact' && (
          <ContactView settings={bootstrap.settings} locale={locale} onNavigate={handleNavigate} />
        )}

        {view.type === 'auth' && (
          <AuthViews
            initialMode={view.mode}
            initialReferralCode={referralCodeParam}
            adminSetupRequired={adminSetupRequired}
            popularExams={bootstrap.popularExams}
            brandName={brandName}
            locale={locale}
            onAuthSuccess={handleAuthSuccess}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'student' && user && (
          <StudentDashboard
            user={user}
            locale={locale}
            pendingVerificationToken={pendingVerifyToken}
            onChangeLocale={setLocale}
            onUserUpdated={setUser}
            onSignOut={handleSignOut}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'instructor' && user && (
          <InstructorDashboard
            user={user}
            locale={locale}
            onChangeLocale={setLocale}
            onSignOut={handleSignOut}
          />
        )}

        {view.type === 'admin' && user && (
          <AdminDashboard
            user={user}
            locale={locale}
            onChangeLocale={setLocale}
            onSettingsUpdated={loadBootstrap}
            onLivePreviewSettings={setPreviewSettings}
            onSignOut={handleSignOut}
          />
        )}
      </div>

      {!isDistractionFreeCbt && (
        <Footer
          bootstrap={{ ...bootstrap, settings: activeRawSettings }}
          locale={locale}
          onChangeLocale={setLocale}
          onNavigate={handleNavigate}
        />
      )}
    </div>
  );
}
