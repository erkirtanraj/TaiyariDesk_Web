import { GraduationCap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { useGlobalFastForwardNumbers } from './components/AnimatedNumber';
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
import { setActiveCardPaletteMode } from './lib/catalogMedia';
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
  const [pageLoadingBarActive, setPageLoadingBarActive] = useState(true);
  const localeUserChangedRef = useRef(false);
  const pageStageRef = useRef<HTMLDivElement | null>(null);

  const pageTransitionKey = useMemo(() => JSON.stringify(view), [view]);

  const activeRawSettings = previewSettings || bootstrap?.settings || {};
  const effectiveTheme = useMemo(() => mergeSiteSettings(activeRawSettings), [activeRawSettings]);
  setActiveCardPaletteMode(effectiveTheme.card_palette_mode);

  const handleUserChangeLocale = useCallback((next: Locale) => {
    localeUserChangedRef.current = true;
    setLocale(next);
  }, []);

  useEffect(() => {
    if (effectiveTheme.enable_page_loading_animation !== '1') {
      setPageLoadingBarActive(false);
      return;
    }
    setPageLoadingBarActive(true);
    const timer = window.setTimeout(() => setPageLoadingBarActive(false), 520);
    return () => window.clearTimeout(timer);
  }, [pageTransitionKey, effectiveTheme.enable_page_loading_animation]);

  useGlobalFastForwardNumbers(
    pageStageRef,
    `${pageTransitionKey}:${locale}:${effectiveTheme.number_countup_speed}`,
    view.type !== 'cbt' && Boolean(bootstrap) && effectiveTheme.enable_number_countup === '1',
    effectiveTheme.number_countup_speed
  );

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
      const applied = applyThemeToDocument(pub.settings);
      if (!localeUserChangedRef.current && !authStatus.user) {
        setLocale(applied.default_locale);
      }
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
      <div className="min-h-screen academic-bg-section flex flex-col items-center justify-center p-6">
        <div className="page-loading-bar" aria-hidden="true" />
        <div className="bg-white/95 border border-blue-200/80 rounded-2xl px-8 py-7 shadow-md flex flex-col items-center gap-4 page-enter-animate">
          <div className="relative flex items-center justify-center">
            <span className="page-loader-ring" aria-hidden="true" />
            <span className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-700 via-blue-600 to-emerald-600 text-white flex items-center justify-center shadow-sm">
              <GraduationCap className="w-6 h-6" aria-hidden="true" />
            </span>
          </div>
          <div className="text-center space-y-1">
            <p className="font-display text-lg font-bold text-slate-900 no-justify">TaiyariDesk</p>
            <p className="text-xs font-medium text-slate-500 no-justify">
              {locale === 'hi' ? 'पोर्टल लोड हो रहा है...' : 'Loading TaiyariDesk...'}
            </p>
          </div>
          <div className="w-44 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="page-loader-shimmer h-full w-full" />
          </div>
        </div>
      </div>
    );
  }

  const brandName = effectiveTheme.brand_name || 'TaiyariDesk';
  const isDistractionFreeCbt = view.type === 'cbt';
  const pageAnimEnabled = effectiveTheme.enable_page_loading_animation === '1';

  return (
    <div
      className="min-h-screen flex flex-col text-slate-900"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      {pageAnimEnabled && pageLoadingBarActive && (
        <div key={`bar-${pageTransitionKey}`} className="page-loading-bar" aria-hidden="true" />
      )}

      {!isDistractionFreeCbt && (
        <Navbar
          brandName={brandName}
          themeSettings={effectiveTheme}
          locale={locale}
          onChangeLocale={handleUserChangeLocale}
          user={user}
          currentView={view}
          onNavigate={handleNavigate}
        />
      )}

      <div ref={pageStageRef} key={pageTransitionKey} className={`flex-1 ${pageAnimEnabled ? 'page-enter-animate' : ''}`}>
        {view.type === 'home' && (
          <PublicPortal
            bootstrap={bootstrap}
            locale={locale}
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
            onChangeLocale={handleUserChangeLocale}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'result' && user && (
          <ExamResultView
            attemptId={view.attemptId}
            locale={locale}
            onChangeLocale={handleUserChangeLocale}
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
            onChangeLocale={handleUserChangeLocale}
            onUserUpdated={setUser}
            onSignOut={handleSignOut}
            onNavigate={handleNavigate}
          />
        )}

        {view.type === 'instructor' && user && (
          <InstructorDashboard
            user={user}
            locale={locale}
            onChangeLocale={handleUserChangeLocale}
            onSignOut={handleSignOut}
          />
        )}

        {view.type === 'admin' && user && (
          <AdminDashboard
            user={user}
            locale={locale}
            onChangeLocale={handleUserChangeLocale}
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
          onChangeLocale={handleUserChangeLocale}
          onNavigate={handleNavigate}
        />
      )}
    </div>
  );
}
