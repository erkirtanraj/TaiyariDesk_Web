import {
  DEFAULT_NAV_ITEMS,
  sanitizeNavIcon,
  sanitizeNavItems,
  serializeNavItems,
  type NavIconKey,
} from './navConfig';
import {
  CATALOG_BACKGROUND_IMAGE_URL,
  setActiveCardPaletteMode,
  type CardPaletteMode,
} from './catalogMedia';
import type { NumberCountupSpeed } from './animatedNumber';

export interface SiteThemeSettings {
  // Brand & Identity
  brand_name: string;
  brand_tagline_en: string;
  brand_tagline_hi: string;
  website_title: string;
  domain_name: string;
  logo_url: string;
  brand_icon: NavIconKey;
  brand_icon_style: 'badge' | 'plain';

  // Header & Menu Styling
  header_bg_color: string;
  header_text_color: string;
  header_active_color: string;
  header_cta_bg_color: string;
  header_cta_text_color: string;
  header_sticky: '1' | '0';
  show_rgb_bar: '1' | '0';
  show_nav_icons: '1' | '0';
  nav_icon_position: 'left' | 'top';
  nav_layout: 'center' | 'left' | 'right';
  nav_items_json: string;
  show_header_language_switcher: '1' | '0';
  default_locale: 'en' | 'hi';

  // Announcement Strip
  announcement_enabled: '1' | '0';
  announcement_text_en: string;
  announcement_text_hi: string;
  announcement_bg_color: string;
  announcement_text_color: string;

  // Global RGB & Brand Palette
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  rgb_red_color: string;
  rgb_green_color: string;
  rgb_blue_color: string;
  canvas_bg_color: string;

  // Interactive Motion, Number Counter, Card Palette & Media Controls
  enable_hover_animations: '1' | '0';
  enable_page_loading_animation: '1' | '0';
  enable_number_countup: '1' | '0';
  number_countup_speed: NumberCountupSpeed;
  card_palette_mode: CardPaletteMode;
  show_card_images: '1' | '0';
  show_section_bg_image: '1' | '0';
  catalog_bg_image_url: string;

  // Footer & Admin Sidebar Styling
  footer_bg_color: string;
  footer_text_color: string;
  admin_sidebar_bg_color: string;
  admin_sidebar_text_color: string;
  admin_sidebar_active_color: string;

  // Typography & Layout
  body_text_align: 'justify' | 'left';
  font_scale: 'compact' | 'normal' | 'comfortable';
  ui_radius: 'sharp' | 'rounded' | 'soft';

  // Contact, SEO & SMTP
  contact_email: string;
  contact_phone: string;
  contact_address_en: string;
  contact_address_hi: string;
  seo_meta_description_en: string;
  seo_meta_description_hi: string;
  smtp_host: string;
  smtp_port: string;
  smtp_from_name: string;
  smtp_from_email: string;
}

export const DEFAULT_SITE_SETTINGS: SiteThemeSettings = {
  brand_name: 'TaiyariDesk',
  brand_tagline_en: 'Learn • Prepare • Succeed',
  brand_tagline_hi: 'सीखें • तैयारी करें • सफल हों',
  website_title: 'TaiyariDesk — Competitive Exam Preparation Portal',
  domain_name: 'taiyaridesk.in',
  logo_url: '',
  brand_icon: 'graduation-cap',
  brand_icon_style: 'badge',

  header_bg_color: '#1e3a8a',
  header_text_color: '#ffffff',
  header_active_color: '#fde047',
  header_cta_bg_color: '#15803d',
  header_cta_text_color: '#ffffff',
  header_sticky: '1',
  show_rgb_bar: '1',
  show_nav_icons: '1',
  nav_icon_position: 'left',
  nav_layout: 'center',
  nav_items_json: serializeNavItems(DEFAULT_NAV_ITEMS),
  show_header_language_switcher: '1',
  default_locale: 'en',

  announcement_enabled: '0',
  announcement_text_en: 'New SSC CGL, RRB NTPC & JSSC 2026 Bilingual CBT Mock Tests are now live!',
  announcement_text_hi: 'नए SSC CGL, RRB NTPC और JSSC 2026 द्विभाषी CBT मॉक टेस्ट अब लाइव हैं!',
  announcement_bg_color: '#1e3a8a',
  announcement_text_color: '#ffffff',

  primary_color: '#1d4ed8',
  secondary_color: '#0f172a',
  accent_color: '#15803d',
  rgb_red_color: '#dc2626',
  rgb_green_color: '#15803d',
  rgb_blue_color: '#1d4ed8',
  canvas_bg_color: '#f8fafc',

  enable_hover_animations: '1',
  enable_page_loading_animation: '1',
  enable_number_countup: '1',
  number_countup_speed: 'fast',
  card_palette_mode: 'rgb_cycle',
  show_card_images: '1',
  show_section_bg_image: '1',
  catalog_bg_image_url: '',

  footer_bg_color: '#020617',
  footer_text_color: '#cbd5e1',
  admin_sidebar_bg_color: '#0f172a',
  admin_sidebar_text_color: '#e2e8f0',
  admin_sidebar_active_color: '#1d4ed8',

  body_text_align: 'justify',
  font_scale: 'normal',
  ui_radius: 'rounded',

  contact_email: 'support@taiyaridesk.in',
  contact_phone: '+91 80024 19000',
  contact_address_en: 'Kanke Road, Ranchi, Jharkhand 834008 & Mukherjee Nagar, New Delhi',
  contact_address_hi: 'कांके रोड, रांची, झारखंड 834008 एवं मुखर्जी नगर, नई दिल्ली',
  seo_meta_description_en:
    'Bilingual competitive exam preparation for SSC, Railway, Teaching, JSSC, JPSC, and State Government examinations.',
  seo_meta_description_hi:
    'SSC, रेलवे, शिक्षण, JSSC, JPSC और राज्य सरकारी परीक्षाओं के लिए द्विभाषी ऑनलाइन तैयारी मंच।',
  smtp_host: 'mail.taiyaridesk.in',
  smtp_port: '587',
  smtp_from_name: 'TaiyariDesk',
  smtp_from_email: 'noreply@taiyaridesk.in',
};

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  swatches: [string, string, string];
  values: Partial<SiteThemeSettings>;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'classic-rgb',
    name: 'Classic White RGB',
    description: 'Clean white header with dark slate links and Royal Blue active highlights.',
    swatches: ['#ffffff', '#1d4ed8', '#15803d'],
    values: {
      header_bg_color: '#ffffff',
      header_text_color: '#334155',
      header_active_color: '#1d4ed8',
      header_cta_bg_color: '#1d4ed8',
      header_cta_text_color: '#ffffff',
      primary_color: '#1d4ed8',
      accent_color: '#15803d',
      rgb_red_color: '#dc2626',
      rgb_green_color: '#15803d',
      rgb_blue_color: '#1d4ed8',
      footer_bg_color: '#020617',
      footer_text_color: '#cbd5e1',
      admin_sidebar_bg_color: '#0f172a',
      admin_sidebar_text_color: '#e2e8f0',
      admin_sidebar_active_color: '#1d4ed8',
      show_rgb_bar: '1',
    },
  },
  {
    id: 'royal-blue-nav',
    name: 'Royal Blue Header',
    description: 'Deep Royal Blue navigation bar with crisp white links and Emerald CTA button.',
    swatches: ['#1e3a8a', '#ffffff', '#15803d'],
    values: {
      header_bg_color: '#1e3a8a',
      header_text_color: '#e2e8f0',
      header_active_color: '#fde047',
      header_cta_bg_color: '#15803d',
      header_cta_text_color: '#ffffff',
      primary_color: '#1d4ed8',
      accent_color: '#15803d',
      footer_bg_color: '#0f172a',
      footer_text_color: '#cbd5e1',
      admin_sidebar_bg_color: '#172554',
      admin_sidebar_text_color: '#e2e8f0',
      admin_sidebar_active_color: '#15803d',
      show_rgb_bar: '1',
    },
  },
  {
    id: 'emerald-academy',
    name: 'Emerald Green Header',
    description: 'Academic forest emerald header with bright white links and high-contrast Blue CTA.',
    swatches: ['#14532d', '#ffffff', '#1d4ed8'],
    values: {
      header_bg_color: '#14532d',
      header_text_color: '#ecfdf5',
      header_active_color: '#fde047',
      header_cta_bg_color: '#ffffff',
      header_cta_text_color: '#14532d',
      primary_color: '#15803d',
      accent_color: '#1d4ed8',
      footer_bg_color: '#052e16',
      footer_text_color: '#d1fae5',
      admin_sidebar_bg_color: '#052e16',
      admin_sidebar_text_color: '#ecfdf5',
      admin_sidebar_active_color: '#15803d',
      show_rgb_bar: '1',
    },
  },
  {
    id: 'crimson-scholar',
    name: 'Crimson Red Header',
    description: 'Bold crimson government-portal header with crisp white links and clean slate footer.',
    swatches: ['#991b1b', '#ffffff', '#1e3a8a'],
    values: {
      header_bg_color: '#991b1b',
      header_text_color: '#fef2f2',
      header_active_color: '#fde047',
      header_cta_bg_color: '#ffffff',
      header_cta_text_color: '#991b1b',
      primary_color: '#dc2626',
      accent_color: '#15803d',
      footer_bg_color: '#1e1b2e',
      footer_text_color: '#e2e8f0',
      admin_sidebar_bg_color: '#450a0a',
      admin_sidebar_text_color: '#fef2f2',
      admin_sidebar_active_color: '#dc2626',
      show_rgb_bar: '1',
    },
  },
  {
    id: 'obsidian-dark',
    name: 'Midnight Slate Header',
    description: 'High-contrast charcoal header with crisp sky active links and Royal Blue button.',
    swatches: ['#0f172a', '#38bdf8', '#2563eb'],
    values: {
      header_bg_color: '#0f172a',
      header_text_color: '#e2e8f0',
      header_active_color: '#38bdf8',
      header_cta_bg_color: '#2563eb',
      header_cta_text_color: '#ffffff',
      primary_color: '#1d4ed8',
      accent_color: '#15803d',
      footer_bg_color: '#020617',
      footer_text_color: '#cbd5e1',
      admin_sidebar_bg_color: '#0f172a',
      admin_sidebar_text_color: '#e2e8f0',
      admin_sidebar_active_color: '#2563eb',
      show_rgb_bar: '1',
    },
  },
];

export const COLOR_SETTING_KEYS = [
  'header_bg_color',
  'header_text_color',
  'header_active_color',
  'header_cta_bg_color',
  'header_cta_text_color',
  'announcement_bg_color',
  'announcement_text_color',
  'primary_color',
  'secondary_color',
  'accent_color',
  'rgb_red_color',
  'rgb_green_color',
  'rgb_blue_color',
  'canvas_bg_color',
  'footer_bg_color',
  'footer_text_color',
  'admin_sidebar_bg_color',
  'admin_sidebar_text_color',
  'admin_sidebar_active_color',
] as const;

export function sanitizeHex(value: unknown, fallback: string): string {
  const s = String(value ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    const r = s[1];
    const g = s[2];
    const b = s[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback.toLowerCase();
}

export function sanitizeSafeLogoUrl(value: unknown): string {
  const s = String(value ?? '').trim().slice(0, 400);
  if (!s) return '';
  if (s.startsWith('/')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return s;
  } catch {
    return '';
  }
  return '';
}

export function mergeSiteSettings(raw: Record<string, string | undefined> | null | undefined): SiteThemeSettings {
  const src = raw || {};
  const merged: SiteThemeSettings = { ...DEFAULT_SITE_SETTINGS };

  const stringKeys: Array<keyof SiteThemeSettings> = [
    'brand_name',
    'brand_tagline_en',
    'brand_tagline_hi',
    'website_title',
    'domain_name',
    'announcement_text_en',
    'announcement_text_hi',
    'contact_email',
    'contact_phone',
    'contact_address_en',
    'contact_address_hi',
    'seo_meta_description_en',
    'seo_meta_description_hi',
    'smtp_host',
    'smtp_port',
    'smtp_from_name',
    'smtp_from_email',
  ];

  for (const key of stringKeys) {
    if (typeof src[key] === 'string' && src[key]!.trim().length > 0) {
      (merged as unknown as Record<string, string>)[key] = src[key]!.trim();
    }
  }

  merged.logo_url = sanitizeSafeLogoUrl(src.logo_url);
  merged.brand_icon = sanitizeNavIcon(src.brand_icon, DEFAULT_SITE_SETTINGS.brand_icon);
  merged.brand_icon_style = src.brand_icon_style === 'plain' ? 'plain' : 'badge';

  for (const key of COLOR_SETTING_KEYS) {
    merged[key] = sanitizeHex(src[key], DEFAULT_SITE_SETTINGS[key]);
  }

  merged.header_sticky = src.header_sticky === '0' ? '0' : '1';
  merged.show_rgb_bar = src.show_rgb_bar === '0' ? '0' : '1';
  merged.show_nav_icons = src.show_nav_icons === '0' ? '0' : '1';
  merged.nav_icon_position = src.nav_icon_position === 'top' ? 'top' : 'left';
  merged.nav_layout = src.nav_layout === 'left' || src.nav_layout === 'right' ? src.nav_layout : 'center';
  merged.nav_items_json = serializeNavItems(sanitizeNavItems(src.nav_items_json));
  merged.show_header_language_switcher = src.show_header_language_switcher === '0' ? '0' : '1';
  merged.default_locale = src.default_locale === 'hi' ? 'hi' : 'en';
  merged.announcement_enabled = src.announcement_enabled === '1' ? '1' : '0';
  merged.enable_hover_animations = src.enable_hover_animations === '0' ? '0' : '1';
  merged.enable_page_loading_animation = src.enable_page_loading_animation === '0' ? '0' : '1';
  merged.enable_number_countup = src.enable_number_countup === '0' ? '0' : '1';
  merged.number_countup_speed =
    src.number_countup_speed === 'normal' || src.number_countup_speed === 'cinematic'
      ? src.number_countup_speed
      : 'fast';
  merged.card_palette_mode =
    src.card_palette_mode === 'blue' ||
    src.card_palette_mode === 'green' ||
    src.card_palette_mode === 'red' ||
    src.card_palette_mode === 'neutral'
      ? src.card_palette_mode
      : 'rgb_cycle';
  merged.show_card_images = src.show_card_images === '0' ? '0' : '1';
  merged.show_section_bg_image = src.show_section_bg_image === '0' ? '0' : '1';
  merged.catalog_bg_image_url = sanitizeSafeLogoUrl(src.catalog_bg_image_url);
  merged.body_text_align = src.body_text_align === 'left' ? 'left' : 'justify';
  merged.font_scale =
    src.font_scale === 'compact' || src.font_scale === 'comfortable' ? src.font_scale : 'normal';
  merged.ui_radius =
    src.ui_radius === 'sharp' || src.ui_radius === 'soft' ? src.ui_radius : 'rounded';

  return merged;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = sanitizeHex(hex, '#000000').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const bright = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function isDarkColor(hex: string): boolean {
  return relativeLuminance(hex) < 0.35;
}

export function buildCssVariableMap(settings: SiteThemeSettings): Record<string, string> {
  const fontPct =
    settings.font_scale === 'compact' ? '95%' : settings.font_scale === 'comfortable' ? '106%' : '100%';
  const radiusPx =
    settings.ui_radius === 'sharp' ? '6px' : settings.ui_radius === 'soft' ? '16px' : '12px';

  const headerBorder = isDarkColor(settings.header_bg_color)
    ? 'rgba(255, 255, 255, 0.14)'
    : '#e2e8f0';

  const sidebarDark = isDarkColor(settings.admin_sidebar_bg_color);
  const sidebarBorder = sidebarDark ? 'rgba(255, 255, 255, 0.12)' : '#e2e8f0';
  const sidebarHover = sidebarDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.05)';
  const sidebarMuted = sidebarDark ? 'rgba(226, 232, 240, 0.68)' : '#64748b';
  const sidebarDanger = sidebarDark ? '#fca5a5' : '#b91c1c';
  const sidebarActiveText = isDarkColor(settings.admin_sidebar_active_color) ? '#ffffff' : '#0f172a';

  return {
    '--brand-primary': settings.primary_color,
    '--brand-secondary': settings.secondary_color,
    '--brand-accent': settings.accent_color,
    '--rgb-red': settings.rgb_red_color,
    '--rgb-green': settings.rgb_green_color,
    '--rgb-blue': settings.rgb_blue_color,
    '--surface-canvas': settings.canvas_bg_color,
    '--header-bg': settings.header_bg_color,
    '--header-text': settings.header_text_color,
    '--header-active': settings.header_active_color,
    '--header-border': headerBorder,
    '--header-cta-bg': settings.header_cta_bg_color,
    '--header-cta-text': settings.header_cta_text_color,
    '--announcement-bg': settings.announcement_bg_color,
    '--announcement-text': settings.announcement_text_color,
    '--footer-bg': settings.footer_bg_color,
    '--footer-text': settings.footer_text_color,
    '--admin-sidebar-bg': settings.admin_sidebar_bg_color,
    '--admin-sidebar-text': settings.admin_sidebar_text_color,
    '--admin-sidebar-active': settings.admin_sidebar_active_color,
    '--admin-sidebar-active-text': sidebarActiveText,
    '--admin-sidebar-border': sidebarBorder,
    '--admin-sidebar-hover': sidebarHover,
    '--admin-sidebar-muted': sidebarMuted,
    '--admin-sidebar-danger': sidebarDanger,
    '--body-text-align': settings.body_text_align,
    '--ui-font-scale': fontPct,
    '--ui-radius': radiusPx,
    '--catalog-bg-image': `url("${(settings.catalog_bg_image_url || CATALOG_BACKGROUND_IMAGE_URL).replace(/["\\()\r\n]/g, '')}")`,
  };
}

export function applyThemeToDocument(raw: Record<string, string | undefined>): SiteThemeSettings {
  const settings = mergeSiteSettings(raw);
  setActiveCardPaletteMode(settings.card_palette_mode);
  if (typeof document === 'undefined') return settings;

  const root = document.documentElement;
  const vars = buildCssVariableMap(settings);
  for (const [prop, value] of Object.entries(vars)) {
    root.style.setProperty(prop, value);
  }
  root.style.fontSize = vars['--ui-font-scale'];
  root.dataset.bodyAlign = settings.body_text_align;
  root.dataset.uiRadius = settings.ui_radius;
  root.dataset.hoverAnim = settings.enable_hover_animations;
  root.dataset.pageAnim = settings.enable_page_loading_animation;
  root.dataset.numberCountup = settings.enable_number_countup;
  root.dataset.countupSpeed = settings.number_countup_speed;
  root.dataset.cardPalette = settings.card_palette_mode;
  root.dataset.cardImages = settings.show_card_images;
  root.dataset.sectionBg = settings.show_section_bg_image;

  if (settings.website_title) {
    document.title = settings.website_title;
  }
  if (settings.seo_meta_description_en) {
    let metaDesc = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.name = 'description';
      document.head.appendChild(metaDesc);
    }
    metaDesc.content = settings.seo_meta_description_en;
  }

  return settings;
}
