import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { t } from '../lib/i18n';
import type { AuthUser, Locale } from '../types';

export type AppView =
  | { type: 'home' }
  | { type: 'courses'; categorySlug?: string }
  | { type: 'course-detail'; slug: string }
  | { type: 'learn'; slug: string; lessonId?: number }
  | { type: 'verify-certificate'; code?: string }
  | { type: 'exams'; categorySlug?: string; initialQuery?: string }
  | { type: 'exam-detail'; slug: string }
  | { type: 'test-series'; categorySlug?: string }
  | { type: 'store' }
  | { type: 'checkout' }
  | { type: 'cbt'; attemptId: number }
  | { type: 'result'; attemptId: number }
  | { type: 'page'; slug: string }
  | { type: 'contact' }
  | { type: 'auth'; mode?: 'login' | 'register' | 'setup-admin' | 'forgot' }
  | { type: 'student' }
  | { type: 'instructor' }
  | { type: 'admin' };

interface NavbarProps {
  brandName: string;
  locale: Locale;
  user: AuthUser | null;
  currentView: AppView;
  onNavigate: (view: AppView) => void;
}

export function Navbar({ brandName, locale, user, currentView, onNavigate }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const isGlobalAdmin = Boolean(
    user &&
      (user.roles.includes('super_admin') ||
        user.roles.includes('admin') ||
        (user.permissions.includes('dashboard.view') && !user.roles.includes('instructor')))
  );
  const isScopedInstructor = Boolean(
    user && !isGlobalAdmin && (user.roles.includes('instructor') || user.permissions.includes('lms.instructor'))
  );

  const go = (view: AppView) => {
    setMobileOpen(false);
    onNavigate(view);
  };

  // Strict 5-link top navigation contract: Courses, Test Series, Plans & Store, Exams, Contact
  const navItems: Array<{ label: string; view: AppView; active: boolean }> = [
    {
      label: t(locale, 'navCourses'),
      view: { type: 'courses' },
      active:
        currentView.type === 'courses' ||
        currentView.type === 'course-detail' ||
        currentView.type === 'learn' ||
        currentView.type === 'verify-certificate',
    },
    {
      label: t(locale, 'navCatalog'),
      view: { type: 'test-series' },
      active: currentView.type === 'test-series' || currentView.type === 'result',
    },
    {
      label: locale === 'hi' ? 'प्लान व स्टोर' : 'Plans & Store',
      view: { type: 'store' },
      active: currentView.type === 'store' || currentView.type === 'checkout',
    },
    {
      label: t(locale, 'navExams'),
      view: { type: 'exams' },
      active: currentView.type === 'exams' || currentView.type === 'exam-detail',
    },
    {
      label: t(locale, 'navContact'),
      view: { type: 'contact' },
      active: currentView.type === 'contact',
    },
  ];

  const primaryAction = () => {
    if (!user) {
      go({ type: 'auth', mode: 'login' });
    } else if (isGlobalAdmin) {
      go({ type: 'admin' });
    } else if (isScopedInstructor) {
      go({ type: 'instructor' });
    } else {
      go({ type: 'student' });
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => go({ type: 'home' })}
          className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {brandName}
        </button>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => go(item.view)}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                item.active
                  ? 'text-blue-700 font-semibold border-b-2 border-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary CTA button */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={primaryAction}
            style={{ backgroundColor: 'var(--brand-primary)' }}
            className="px-4 py-2 text-sm font-semibold text-white rounded-lg hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!user
              ? t(locale, 'signIn')
              : isGlobalAdmin
              ? t(locale, 'adminPanel')
              : isScopedInstructor
              ? locale === 'hi'
                ? 'शिक्षक पोर्टल'
                : 'Instructor Portal'
              : t(locale, 'studentPortal')}
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 px-4 py-3 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => go(item.view)}
              className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
