import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { pickLocale, t } from '../lib/i18n';
import { sanitizeNavItems, type NavBarItemConfig, type NavTargetKey } from '../lib/navConfig';
import { DEFAULT_SITE_SETTINGS, type SiteThemeSettings } from '../lib/themeSettings';
import type { AuthUser, Locale } from '../types';
import { NavIcon } from './NavIcon';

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
  themeSettings?: SiteThemeSettings;
  locale: Locale;
  user: AuthUser | null;
  currentView: AppView;
  onNavigate: (view: AppView) => void;
}

function targetToView(target: NavTargetKey): AppView {
  switch (target) {
    case 'home':
      return { type: 'home' };
    case 'courses':
      return { type: 'courses' };
    case 'test-series':
      return { type: 'test-series' };
    case 'store':
      return { type: 'store' };
    case 'exams':
      return { type: 'exams' };
    case 'current-affairs':
      return { type: 'page', slug: 'current-affairs' };
    case 'verify-certificate':
      return { type: 'verify-certificate' };
    case 'contact':
      return { type: 'contact' };
  }
}

function isTargetActive(target: NavTargetKey, currentView: AppView): boolean {
  switch (target) {
    case 'home':
      return currentView.type === 'home';
    case 'courses':
      return (
        currentView.type === 'courses' ||
        currentView.type === 'course-detail' ||
        currentView.type === 'learn'
      );
    case 'test-series':
      return currentView.type === 'test-series' || currentView.type === 'result';
    case 'store':
      return currentView.type === 'store' || currentView.type === 'checkout';
    case 'exams':
      return currentView.type === 'exams' || currentView.type === 'exam-detail';
    case 'current-affairs':
      return currentView.type === 'page' && currentView.slug === 'current-affairs';
    case 'verify-certificate':
      return currentView.type === 'verify-certificate';
    case 'contact':
      return currentView.type === 'contact';
  }
}

export function Navbar({
  brandName,
  themeSettings = DEFAULT_SITE_SETTINGS,
  locale,
  user,
  currentView,
  onNavigate,
}: NavbarProps) {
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

  const configuredItems: NavBarItemConfig[] = sanitizeNavItems(themeSettings.nav_items_json).filter(
    (item) => item.visible
  );

  const navItems = configuredItems.map((item) => ({
    id: item.id,
    label: pickLocale(locale, item.label_en, item.label_hi),
    icon: item.icon,
    view: targetToView(item.target),
    active: isTargetActive(item.target, currentView),
  }));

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

  const isSticky = themeSettings.header_sticky !== '0';
  const showRgbBar = themeSettings.show_rgb_bar !== '0';
  const showNavIcons = themeSettings.show_nav_icons !== '0';
  const isTopIcon = themeSettings.nav_icon_position === 'top';
  const showAnnouncement = themeSettings.announcement_enabled === '1';
  const announcementText = pickLocale(
    locale,
    themeSettings.announcement_text_en,
    themeSettings.announcement_text_hi
  );

  const navPositionClass =
    themeSettings.nav_layout === 'left'
      ? 'mr-auto'
      : themeSettings.nav_layout === 'right'
      ? 'ml-auto'
      : 'mx-auto';

  return (
    <header
      className={`${isSticky ? 'sticky top-0' : 'relative'} z-40 site-header-themed transition-colors duration-200`}
    >
      {showRgbBar && <div className="rgb-accent-bar" aria-hidden="true" />}

      {showAnnouncement && announcementText && (
        <div className="site-announcement-bar px-4 py-1.5 text-center text-xs font-medium leading-snug">
          <p className="max-w-7xl mx-auto text-center no-justify truncate">{announcementText}</p>
        </div>
      )}

      <div
        className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
          isTopIcon && showNavIcons ? 'h-16' : 'h-15'
        } flex items-center justify-between gap-4 lg:gap-7`}
      >
        {/* Zone 1: Brand Icon/Logo + Wordmark */}
        <button
          type="button"
          onClick={() => go({ type: 'home' })}
          className="site-brand-link inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {themeSettings.logo_url ? (
            <img
              src={themeSettings.logo_url}
              alt=""
              className="h-7 w-7 rounded object-contain shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : themeSettings.brand_icon !== 'none' ? (
            themeSettings.brand_icon_style === 'badge' ? (
              <span
                style={{
                  backgroundColor: 'var(--header-cta-bg)',
                  color: 'var(--header-cta-text)',
                }}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg shrink-0 shadow-xs"
              >
                <NavIcon name={themeSettings.brand_icon} className="w-4.5 h-4.5" />
              </span>
            ) : (
              <span style={{ color: 'var(--header-active)' }} className="inline-flex items-center shrink-0">
                <NavIcon name={themeSettings.brand_icon} className="w-5 h-5" />
              </span>
            )
          ) : null}
          <span>{brandName}</span>
        </button>

        {/* Zone 2: Dynamic Navigation Links with Configurable Icons & Layout */}
        <nav
          aria-label="Primary navigation"
          className={`hidden md:flex items-center ${
            navItems.length > 5 ? 'gap-5' : 'gap-6 lg:gap-7'
          } text-sm font-medium ${navPositionClass}`}
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.view)}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer inline-flex items-center ${
                isTopIcon && showNavIcons ? 'flex-col gap-0.5 text-xs leading-tight' : 'gap-1.5'
              } ${item.active ? 'site-nav-link-active' : 'site-nav-link'}`}
            >
              {showNavIcons && item.icon !== 'none' && (
                <NavIcon name={item.icon} className="w-4 h-4 shrink-0 opacity-90" />
              )}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Zone 3: Primary CTA Button + Mobile Drawer Toggle */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={primaryAction}
            className="site-header-cta px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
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
            className="site-mobile-menu-btn md:hidden p-2.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="site-mobile-drawer md:hidden px-4 py-3 space-y-1 shadow-sm">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.view)}
              className={`w-full text-left px-3.5 py-2.5 min-h-[44px] rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2.5 ${
                item.active ? 'site-mobile-link-active' : 'site-mobile-link'
              }`}
            >
              {showNavIcons && item.icon !== 'none' && (
                <NavIcon name={item.icon} className="w-4 h-4 shrink-0 opacity-90" />
              )}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
