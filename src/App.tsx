import { GraduationCap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { useGlobalFastForwardNumbers } from './components/AnimatedNumber';
import { AuthViews } from './components/AuthViews';
import { CbtExamRunner } from './components/CbtExamRunner';
import { CertificateVerifyView, CourseCatalog, CourseDetailView } from './components/CourseCatalog';
import { CommunityDoubtsHub } from './components/CommunityDoubtsHub';
import { CurrentAffairsHub } from './components/CurrentAffairsHub';
import { CustomDrillBuilder } from './components/CustomDrillBuilder';
import { CmsPageView, ContactView, ExamDetailView, ExamDirectory, SubjectDetailView } from './components/ExamCatalog';
import { ExamArenaHub } from './components/ExamArenaHub';
import { ExamResultView } from './components/ExamResultView';
import { FlashcardsHub } from './components/FlashcardsHub';
import { InstructorDashboard } from './components/InstructorDashboard';
import { LessonPlayer } from './components/LessonPlayer';
import { Navbar, type AppView } from './components/Navbar';
import { Footer, PublicPortal } from './components/PublicPortal';
import { OfflineIndicator } from './components/PwaControls';
import { QuickStudyWidget } from './components/QuickStudyWidget';
import { CartCheckoutView, StorefrontView } from './components/StorefrontAndCheckout';
import { StudentDashboard } from './components/StudentDashboard';
import { TestSeriesCatalog, TestSeriesDetailView } from './components/TestSeriesCatalog';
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

function viewToPath(v: AppView): string | null {
  switch (v.type) {
    case 'home':
      return '/';
    case 'courses':
      return v.categorySlug ? `/courses?category=${encodeURIComponent(v.categorySlug)}` : '/courses';
    case 'course-detail':
      return `/courses/${encodeURIComponent(v.slug)}`;
    case 'test-series':
      return v.categorySlug ? `/test-series?category=${encodeURIComponent(v.categorySlug)}` : '/test-series';
    case 'test-series-detail':
      return `/test-series/${encodeURIComponent(v.slug)}`;
    case 'exams':
      return v.categorySlug ? `/exams?category=${encodeURIComponent(v.categorySlug)}` : '/exams';
    case 'exam-detail':
      return `/exams/${encodeURIComponent(v.slug)}`;
    case 'subject-detail':
      return `/subjects/${encodeURIComponent(v.slug)}`;
    case 'store':
      return '/store';
    case 'contact':
      return '/contact';
    case 'verify-certificate':
      return v.code ? `/verify-certificate?code=${encodeURIComponent(v.code)}` : '/verify-certificate';
    case 'current-affairs':
      return '/current-affairs';
    case 'doubts':
      return '/doubts';
    case 'flashcards':
      return '/flashcards';
    case 'drill-builder':
      return '/drill-builder';
    case 'arena':
      return '/arena';
    case 'page':
      return v.slug === 'current-affairs' ? '/current-affairs' : `/pages/${encodeURIComponent(v.slug)}`;
    default:
      return null;
  }
}

function pathToView(pathname: string, search: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const categorySlug = params.get('category') || undefined;
  const code = params.get('code') || undefined;

  if (clean === '/') return { type: 'home' };
  if (clean === '/courses') return { type: 'courses', categorySlug };
  if (clean.startsWith('/courses/')) {
    const slug = decodeURIComponent(clean.slice('/courses/'.length));
    if (slug) return { type: 'course-detail', slug };
  }
  if (clean === '/test-series') return { type: 'test-series', categorySlug };
  if (clean.startsWith('/test-series/')) {
    const slug = decodeURIComponent(clean.slice('/test-series/'.length));
    if (slug) return { type: 'test-series-detail', slug };
  }
  if (clean === '/exams') return { type: 'exams', categorySlug, initialQuery: params.get('q') || undefined };
  if (clean.startsWith('/exams/')) {
    const slug = decodeURIComponent(clean.slice('/exams/'.length));
    if (slug) return { type: 'exam-detail', slug };
  }
  if (clean.startsWith('/subjects/')) {
    const slug = decodeURIComponent(clean.slice('/subjects/'.length));
    if (slug) return { type: 'subject-detail', slug };
  }
  if (clean === '/store') return { type: 'store' };
  if (clean === '/contact') return { type: 'contact' };
  if (clean === '/verify-certificate') return { type: 'verify-certificate', code };
  if (clean === '/current-affairs' || clean === '/pages/current-affairs') return { type: 'current-affairs' };
  if (clean === '/doubts') return { type: 'doubts' };
  if (clean === '/flashcards') return { type: 'flashcards' };
  if (clean === '/drill-builder') return { type: 'drill-builder' };
  if (clean === '/arena') return { type: 'arena' };
  if (clean.startsWith('/pages/')) {
    const slug = decodeURIComponent(clean.slice('/pages/'.length));
    if (slug) return { type: 'page', slug };
  }
  return { type: 'home' };
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<PublicBootstrap | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [pendingVerifyToken, setPendingVerifyToken] = useState<string | undefined>(undefined);
  const [locale, setLocale] = useState<Locale>('en');
  const [view, setView] = useState<AppView>(() => pathToView(window.location.pathname, window.location.search));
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

  // Sync browser back/forward buttons with view state
  useEffect(() => {
    const onPopState = () => {
      setView(pathToView(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // SEO robots directive, title, meta description, OG tags & canonical URL
  useEffect(() => {
    const isPrivate = ['student', 'instructor', 'admin', 'learn', 'cbt', 'result', 'checkout'].includes(view.type);
    let metaRobots = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.name = 'robots';
      document.head.appendChild(metaRobots);
    }
    metaRobots.content = isPrivate ? 'noindex, nofollow' : 'index, follow';

    const brand = effectiveTheme.brand_name || 'TaiyariDesk';
    const titleMap: Record<AppView['type'], string> = {
      home: `${brand} — Learn • Prepare • Succeed`,
      courses: `Courses | ${brand}`,
      'course-detail': `Course Preview & Syllabus | ${brand}`,
      'test-series': `Test Series & Mock Exams | ${brand}`,
      'test-series-detail': `Test Series Details | ${brand}`,
      exams: `Competitive Examinations | ${brand}`,
      'exam-detail': `Exam Syllabus & Prep | ${brand}`,
      'subject-detail': `Subject Syllabus & Courses | ${brand}`,
      store: `Store & Combo Bundles | ${brand}`,
      contact: `Contact | ${brand}`,
      'verify-certificate': `Verify Certificate | ${brand}`,
      'current-affairs': `Daily Current Affairs & Quiz | ${brand}`,
      doubts: `Student Doubt Forum | ${brand}`,
      flashcards: `Spaced-Repetition Flashcards | ${brand}`,
      'drill-builder': `Custom CBT Drill Builder | ${brand}`,
      arena: `Exam Arena — Live Mock Battles & Leaderboards | ${brand}`,
      page: `${brand}`,
      auth: `Sign In | ${brand}`,
      student: `Student Dashboard | ${brand}`,
      instructor: `Instructor Portal | ${brand}`,
      admin: `Admin Console | ${brand}`,
      learn: `Lesson Player | ${brand}`,
      cbt: `CBT Exam | ${brand}`,
      result: `Exam Result | ${brand}`,
      checkout: `Cart & Checkout | ${brand}`,
    };
    const nextTitle = titleMap[view.type] || brand;
    document.title = nextTitle;

    const desc =
      locale === 'hi'
        ? `${brand} — SSC, रेलवे, शिक्षण और राज्य परीक्षाओं के लिए द्विभाषी ऑनलाइन कोर्स, टेस्ट सीरीज़ और CBT मॉक टेस्ट।`
        : `${brand} — Bilingual online courses, test series, CBT mock exams, and syllabus prep for SSC, Railway, Teaching, and Jharkhand exams.`;

    const setMeta = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    setMeta('name', 'description', desc);
    setMeta('property', 'og:title', nextTitle);
    setMeta('property', 'og:description', desc);

    const path = viewToPath(view);
    if (path && !isPrivate) {
      let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.appendChild(canonical);
      }
      canonical.href = `${window.location.origin}${path.split('?')[0]}`;
    }
  }, [view, locale, effectiveTheme.brand_name]);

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
    const nextPath = viewToPath(nextView);
    if (nextPath && `${window.location.pathname}${window.location.search}` !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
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

        {view.type === 'subject-detail' && (
          <SubjectDetailView slug={view.slug} locale={locale} onNavigate={handleNavigate} />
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

        {view.type === 'test-series-detail' && (
          <TestSeriesDetailView
            slug={view.slug}
            locale={locale}
            user={user}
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

        {view.type === 'current-affairs' && (
          <CurrentAffairsHub locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'doubts' && (
          <CommunityDoubtsHub locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'flashcards' && (
          <FlashcardsHub locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'drill-builder' && (
          <CustomDrillBuilder locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'arena' && (
          <ExamArenaHub locale={locale} user={user} onNavigate={handleNavigate} />
        )}

        {view.type === 'page' &&
          (view.slug === 'current-affairs' ? (
            <CurrentAffairsHub locale={locale} user={user} onNavigate={handleNavigate} />
          ) : (
            <CmsPageView slug={view.slug} locale={locale} onNavigate={handleNavigate} />
          ))}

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

      <QuickStudyWidget locale={locale} currentView={view} onNavigate={handleNavigate} />
      <OfflineIndicator locale={locale} />
    </div>
  );
}
