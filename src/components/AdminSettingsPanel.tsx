import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  Globe,
  Mail,
  Navigation,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import {
  ALLOWED_NAV_ICON_KEYS,
  BRAND_ICON_OPTIONS,
  NAV_ICON_LABELS,
  reorderNavItems,
  sanitizeNavItems,
  serializeNavItems,
  type NavBarItemConfig,
  type NavIconKey,
} from '../lib/navConfig';
import {
  getContrastRatio,
  mergeSiteSettings,
  sanitizeHex,
  THEME_PRESETS,
  type SiteThemeSettings,
} from '../lib/themeSettings';
import type { Locale } from '../types';
import { NavIcon } from './NavIcon';

type SettingsSubTab = 'header' | 'navbar' | 'theme' | 'brand' | 'smtp';

interface AdminSettingsPanelProps {
  initialSettings: Record<string, string>;
  canManage: boolean;
  locale: Locale;
  onSaved: (next: Record<string, string>) => void;
  onLivePreview: (draft: Record<string, string> | null) => void;
  onFlash: (type: 'ok' | 'err', text: string) => void;
}

interface ColorFieldProps {
  id: string;
  label: string;
  hint?: string;
  value: string;
  disabled?: boolean;
  onChange: (hex: string) => void;
}

function ColorPickerField({ id, label, hint, value, disabled, onChange }: ColorFieldProps) {
  const safeHex = sanitizeHex(value, '#1d4ed8');
  return (
    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/60 space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold text-slate-800">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          disabled={disabled}
          value={safeHex}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-11 rounded-md border border-slate-300 bg-white cursor-pointer shrink-0 disabled:opacity-50"
        />
        <input
          aria-label={`${label} hex value`}
          type="text"
          disabled={disabled}
          value={value}
          maxLength={7}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => onChange(sanitizeHex(e.target.value, safeHex))}
          className="w-full px-2.5 py-1.5 font-mono text-xs bg-white border border-slate-300 rounded-lg text-slate-800 uppercase"
        />
      </div>
      {hint && <p className="text-[11px] text-slate-500 no-justify leading-snug">{hint}</p>}
    </div>
  );
}

export function AdminSettingsPanel({
  initialSettings,
  canManage,
  locale,
  onSaved,
  onLivePreview,
  onFlash,
}: AdminSettingsPanelProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>('header');
  const [draft, setDraft] = useState<SiteThemeSettings>(() => mergeSiteSettings(initialSettings));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const onLivePreviewRef = useRef(onLivePreview);
  onLivePreviewRef.current = onLivePreview;

  useEffect(() => {
    setDraft(mergeSiteSettings(initialSettings));
    setDirty(false);
  }, [initialSettings]);

  // Sync live preview cleanly after state commits (never inside a state updater)
  useEffect(() => {
    if (dirty) {
      onLivePreviewRef.current(draft as unknown as Record<string, string>);
    }
  }, [draft, dirty]);

  // Clear unsaved live preview only when unmounting the settings studio
  useEffect(() => {
    return () => {
      onLivePreviewRef.current(null);
    };
  }, []);

  const updateField = <K extends keyof SiteThemeSettings>(key: K, value: SiteThemeSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const applyPreset = (values: Partial<SiteThemeSettings>) => {
    setDraft((prev) =>
      mergeSiteSettings({
        ...(prev as unknown as Record<string, string>),
        ...(values as Record<string, string>),
      })
    );
    setDirty(true);
  };

  const navItems: NavBarItemConfig[] = sanitizeNavItems(draft.nav_items_json);
  const visibleNavItems = navItems.filter((item) => item.visible);

  const updateNavItems = (nextItems: NavBarItemConfig[]) => {
    updateField('nav_items_json', serializeNavItems(nextItems));
  };

  const handleToggleNavItem = (index: number, checked: boolean) => {
    const visibleCount = navItems.filter((i) => i.visible).length;
    if (!checked && visibleCount <= 1) {
      onFlash('err', 'At least one navigation bar item must remain visible.');
      return;
    }
    const next = navItems.map((item, i) => (i === index ? { ...item, visible: checked } : item));
    updateNavItems(next);
  };

  const handleEditNavItem = <K extends keyof NavBarItemConfig>(
    index: number,
    key: K,
    value: NavBarItemConfig[K]
  ) => {
    const next = navItems.map((item, i) => (i === index ? { ...item, [key]: value } : item));
    updateNavItems(next);
  };

  const handleMoveNavItem = (index: number, direction: -1 | 1) => {
    updateNavItems(reorderNavItems(navItems, index, direction));
  };

  const handleDiscardPreview = () => {
    setDraft(mergeSiteSettings(initialSettings));
    setDirty(false);
    onLivePreviewRef.current(null);
    onFlash('ok', locale === 'hi' ? 'असहेजे गए बदलाव रद्द किए गए।' : 'Unsaved theme preview discarded.');
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSaving(true);
    try {
      const payload = mergeSiteSettings(draft as unknown as Record<string, string>);
      const res = await apiRequest<{ ok: boolean; settings: Record<string, string> }>('/api/admin/settings', {
        method: 'PUT',
        body: { settings: payload },
      });
      setDraft(mergeSiteSettings(res.settings));
      setDirty(false);
      onLivePreviewRef.current(null);
      onSaved(res.settings);
      onFlash(
        'ok',
        locale === 'hi'
          ? 'हेडर, नेव बार, आइकन और वेबसाइट सेटिंग्स सहेजी और लाइव लागू की गईं।'
          : 'Header menu colors, nav bar icons, theme, and system settings saved and applied live.'
      );
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetTheme = async () => {
    if (!canManage) return;
    setResetting(true);
    try {
      const res = await apiRequest<{ ok: boolean; settings: Record<string, string> }>(
        '/api/admin/settings/reset-theme',
        { method: 'POST' }
      );
      setDraft(mergeSiteSettings(res.settings));
      setDirty(false);
      onLivePreviewRef.current(null);
      onSaved(res.settings);
      onFlash(
        'ok',
        locale === 'hi'
          ? 'थीम, हेडर रंग और नेव बार आइकन डिफ़ॉल्ट पर रीसेट किए गए।'
          : 'Header menu colors, nav bar icons, and visual theme reset to defaults.'
      );
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to reset theme.');
    } finally {
      setResetting(false);
    }
  };

  const navContrast = getContrastRatio(draft.header_bg_color, draft.header_text_color);
  const ctaContrast = getContrastRatio(draft.header_cta_bg_color, draft.header_cta_text_color);

  const subTabs: Array<{ id: SettingsSubTab; label: string; icon: typeof Palette }> = [
    { id: 'header', label: locale === 'hi' ? 'हेडर व मेनू रंग' : 'Header & Colors', icon: Palette },
    { id: 'navbar', label: locale === 'hi' ? 'नेव बार व आइकन' : 'Nav Bar & Icons', icon: Navigation },
    { id: 'theme', label: locale === 'hi' ? 'RGB थीम व लेआउट' : 'RGB Theme & Layout', icon: SlidersHorizontal },
    { id: 'brand', label: locale === 'hi' ? 'ब्रांड, संपर्क व SEO' : 'Brand, Contact & SEO', icon: Globe },
    { id: 'smtp', label: locale === 'hi' ? 'ईमेल व SMTP' : 'Email & SMTP', icon: Mail },
  ];

  const previewNavAlignClass =
    draft.nav_layout === 'left'
      ? 'mr-auto'
      : draft.nav_layout === 'right'
      ? 'ml-auto'
      : 'mx-auto';

  const renderLiveHeaderPreview = () => (
    <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      <div className="bg-slate-100 px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-blue-700" />
          Live Header, Nav Bar & Icon Preview
        </span>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
          <span className={navContrast >= 4.5 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
            Menu Contrast: {navContrast}:1 {navContrast >= 4.5 ? '✓ AA' : '⚠ Low'}
          </span>
          <span className={ctaContrast >= 4.5 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
            Button Contrast: {ctaContrast}:1 {ctaContrast >= 4.5 ? '✓ AA' : '⚠ Low'}
          </span>
        </div>
      </div>

      <div>
        {draft.show_rgb_bar === '1' && <div className="rgb-accent-bar" />}
        {draft.announcement_enabled === '1' && (
          <div
            style={{
              backgroundColor: draft.announcement_bg_color,
              color: draft.announcement_text_color,
            }}
            className="px-4 py-1.5 text-center text-xs font-medium truncate"
          >
            {locale === 'hi' ? draft.announcement_text_hi : draft.announcement_text_en}
          </div>
        )}
        <div
          style={{
            backgroundColor: draft.header_bg_color,
            color: draft.header_text_color,
          }}
          className="px-4 sm:px-6 min-h-14 py-2 flex items-center justify-between gap-4 border-b border-black/10"
        >
          <div className="flex items-center gap-2 font-display font-bold text-base shrink-0">
            {draft.logo_url ? (
              <img
                src={draft.logo_url}
                alt=""
                className="h-6 w-6 rounded object-contain"
                referrerPolicy="no-referrer"
              />
            ) : draft.brand_icon !== 'none' ? (
              draft.brand_icon_style === 'badge' ? (
                <span
                  style={{
                    backgroundColor: draft.header_cta_bg_color,
                    color: draft.header_cta_text_color,
                  }}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0"
                >
                  <NavIcon name={draft.brand_icon} className="w-4 h-4" />
                </span>
              ) : (
                <span style={{ color: draft.header_active_color }} className="inline-flex items-center shrink-0">
                  <NavIcon name={draft.brand_icon} className="w-4.5 h-4.5" />
                </span>
              )
            ) : null}
            <span>{draft.brand_name || 'TaiyariDesk'}</span>
          </div>

          <div
            className={`hidden sm:flex items-center gap-4 text-xs font-medium overflow-hidden ${previewNavAlignClass}`}
          >
            {visibleNavItems.slice(0, 6).map((item, idx) => (
              <span
                key={item.id}
                style={
                  idx === 0
                    ? {
                        color: draft.header_active_color,
                        borderBottomColor: draft.header_active_color,
                      }
                    : undefined
                }
                className={`py-1 inline-flex items-center whitespace-nowrap ${
                  draft.nav_icon_position === 'top' && draft.show_nav_icons === '1'
                    ? 'flex-col gap-0.5 text-[11px]'
                    : 'gap-1'
                } ${idx === 0 ? 'border-b-2 font-semibold' : ''}`}
              >
                {draft.show_nav_icons === '1' && item.icon !== 'none' && (
                  <NavIcon name={item.icon} className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{locale === 'hi' ? item.label_hi : item.label_en}</span>
              </span>
            ))}
          </div>

          <span
            style={{
              backgroundColor: draft.header_cta_bg_color,
              color: draft.header_cta_text_color,
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0"
          >
            Admin Panel
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="rgb-accent-bar" aria-hidden="true" />
      <div className="p-5 sm:p-6 space-y-6">
        {/* Header & Live Preview Status */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              {locale === 'hi'
                ? 'सेटिंग्स, नेव बार, आइकन और थीम स्टूडियो'
                : 'Site Settings, Nav Bar, Icons & Theme Studio'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {locale === 'hi'
                ? 'अपने हेडर मेनू का रंग, नेव बार लिंक, ब्रांड व मेनू आइकन, RGB थीम, घोषणा पट्टी और ब्रांड जानकारी को रीयल-टाइम में कस्टमाइज़ करें।'
                : 'Customize header menu colors, navigation bar links, brand and menu icons, RGB theme palette, announcement banner, footer styling, and brand identity with instant live preview.'}
            </p>
          </div>
          {dirty && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-1.5 shrink-0">
              <Eye className="w-3.5 h-3.5" />
              <span>{locale === 'hi' ? 'लाइव प्रीव्यू सक्रिय (असहेजा)' : 'Live Preview Active (Unsaved)'}</span>
            </div>
          )}
        </div>

        {/* Sub-tab Strip */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
          {subTabs.map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          {/* SUB-TAB 1: HEADER & MENU COLORS */}
          {subTab === 'header' && (
            <div className="space-y-6">
              {renderLiveHeaderPreview()}

              {/* One-Click Presets */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">Quick Header & Theme Presets</h3>
                  <span className="text-xs text-slate-500">Click any preset to preview instantly</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {THEME_PRESETS.map((preset) => {
                    const isSelected =
                      draft.header_bg_color === preset.values.header_bg_color &&
                      draft.header_active_color === preset.values.header_active_color;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={!canManage}
                        onClick={() => applyPreset(preset.values)}
                        className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                            : 'border-slate-200 hover:border-blue-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-bold text-slate-900">{preset.name}</span>
                          <div className="flex items-center gap-1">
                            {preset.swatches.map((hex, i) => (
                              <span
                                key={`${preset.id}-${i}`}
                                style={{ backgroundColor: hex }}
                                className="w-4 h-4 rounded-full border border-slate-300 inline-block"
                              />
                            ))}
                            {isSelected && <Check className="w-3.5 h-3.5 text-blue-700 ml-1" />}
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-600 no-justify leading-snug">{preset.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Individual Header Menu Color Pickers */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900">Custom Header & Menu Colors</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <ColorPickerField
                    id="set-header_bg_color"
                    label="Header Background Color"
                    hint="Top navigation bar & mobile drawer fill."
                    value={draft.header_bg_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('header_bg_color', v)}
                  />
                  <ColorPickerField
                    id="set-header_text_color"
                    label="Header Brand & Menu Text"
                    hint="Default color of brand title and menu links."
                    value={draft.header_text_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('header_text_color', v)}
                  />
                  <ColorPickerField
                    id="set-header_active_color"
                    label="Active / Hover Menu Color"
                    hint="Highlight & underline for active page link."
                    value={draft.header_active_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('header_active_color', v)}
                  />
                  <ColorPickerField
                    id="set-header_cta_bg_color"
                    label="Header Button Background"
                    hint="Sign In / Portal button fill in top right."
                    value={draft.header_cta_bg_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('header_cta_bg_color', v)}
                  />
                  <ColorPickerField
                    id="set-header_cta_text_color"
                    label="Header Button Text Color"
                    hint="Text color inside the top-right CTA button."
                    value={draft.header_cta_text_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('header_cta_text_color', v)}
                  />
                </div>
              </div>

              {/* Admin Sidebar Color Pickers */}
              <div className="space-y-2.5 pt-4 border-t border-slate-200">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Admin Sidebar Colors</h3>
                  <p className="text-xs text-slate-500 no-justify">
                    Customize the Admin Console panel and sidebar navigation colors on the left with instant live preview.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <ColorPickerField
                    id="set-admin_sidebar_bg_color"
                    label="Admin Sidebar Background"
                    hint="Surface color of the admin left sidebar."
                    value={draft.admin_sidebar_bg_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('admin_sidebar_bg_color', v)}
                  />
                  <ColorPickerField
                    id="set-admin_sidebar_text_color"
                    label="Admin Sidebar Text & Icons"
                    hint="Default text & icon color in admin sidebar."
                    value={draft.admin_sidebar_text_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('admin_sidebar_text_color', v)}
                  />
                  <ColorPickerField
                    id="set-admin_sidebar_active_color"
                    label="Active Sidebar Item Color"
                    hint="Highlight fill for the selected admin tab."
                    value={draft.admin_sidebar_active_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('admin_sidebar_active_color', v)}
                  />
                </div>
              </div>

              {/* Header Layout Toggles & Announcement Bar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={draft.header_sticky === '1'}
                    onChange={(e) => updateField('header_sticky', e.target.checked ? '1' : '0')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  <div>
                    <span className="block text-sm font-semibold text-slate-900">Sticky Header on Scroll</span>
                    <span className="block text-xs text-slate-600">Keep the navigation menu pinned at the top while scrolling pages.</span>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={draft.show_rgb_bar === '1'}
                    onChange={(e) => updateField('show_rgb_bar', e.target.checked ? '1' : '0')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  <div>
                    <span className="block text-sm font-semibold text-slate-900">Show RGB Tricolor Accent Stripe</span>
                    <span className="block text-xs text-slate-600">Display the Red-Green-Blue hairline above the header and footer.</span>
                  </div>
                </label>
              </div>

              {/* Announcement Strip Controls */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-4 bg-slate-50/50">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block text-sm font-bold text-slate-900">Top Announcement Strip</span>
                    <span className="block text-xs text-slate-600">Show an exam alert, coupon notice, or batch announcement above the menu bar.</span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={draft.announcement_enabled === '1'}
                    onChange={(e) => updateField('announcement_enabled', e.target.checked ? '1' : '0')}
                    className="h-5 w-5 rounded border-slate-300 text-blue-700"
                  />
                </label>

                {draft.announcement_enabled === '1' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="set-announcement_text_en" className="block text-xs font-semibold text-slate-700 mb-1">
                          Announcement Message (English)
                        </label>
                        <input
                          id="set-announcement_text_en"
                          disabled={!canManage}
                          value={draft.announcement_text_en}
                          onChange={(e) => updateField('announcement_text_en', e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label htmlFor="set-announcement_text_hi" className="block text-xs font-semibold text-slate-700 mb-1">
                          Announcement Message (Hindi)
                        </label>
                        <input
                          id="set-announcement_text_hi"
                          disabled={!canManage}
                          value={draft.announcement_text_hi}
                          onChange={(e) => updateField('announcement_text_hi', e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <ColorPickerField
                        id="set-announcement_bg_color"
                        label="Announcement Bar Background"
                        value={draft.announcement_bg_color}
                        disabled={!canManage}
                        onChange={(v) => updateField('announcement_bg_color', v)}
                      />
                      <ColorPickerField
                        id="set-announcement_text_color"
                        label="Announcement Text Color"
                        value={draft.announcement_text_color}
                        disabled={!canManage}
                        onChange={(v) => updateField('announcement_text_color', v)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 2: NAV BAR & ICONS */}
          {subTab === 'navbar' && (
            <div className="space-y-6">
              {renderLiveHeaderPreview()}

              {/* Brand Icon Picker */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Brand Icon (Header Logo Mark)</h3>
                    <p className="text-xs text-slate-500 no-justify">
                      Displayed next to your Brand Name whenever a custom Logo URL is not set.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                    {(
                      [
                        ['badge', 'Filled Badge'],
                        ['plain', 'Minimal Icon'],
                      ] as const
                    ).map(([styleVal, styleLabel]) => (
                      <button
                        key={styleVal}
                        type="button"
                        disabled={!canManage}
                        onClick={() => updateField('brand_icon_style', styleVal)}
                        className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                          draft.brand_icon_style === styleVal
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {styleLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {BRAND_ICON_OPTIONS.map((iconKey) => {
                    const selected = draft.brand_icon === iconKey;
                    return (
                      <button
                        key={iconKey}
                        type="button"
                        disabled={!canManage}
                        onClick={() => updateField('brand_icon', iconKey)}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                          selected
                            ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold ring-1 ring-blue-600'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                        }`}
                      >
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 text-slate-800 shrink-0">
                          {iconKey === 'none' ? (
                            <span className="text-[11px] font-mono text-slate-400">—</span>
                          ) : (
                            <NavIcon name={iconKey} className="w-4 h-4" />
                          )}
                        </span>
                        <span className="text-xs truncate">{NAV_ICON_LABELS[iconKey]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Nav Bar Icon & Alignment Options */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-200">
                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={draft.show_nav_icons === '1'}
                    onChange={(e) => updateField('show_nav_icons', e.target.checked ? '1' : '0')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  <div>
                    <span className="block text-sm font-semibold text-slate-900">Show Icons in Nav Bar</span>
                    <span className="block text-xs text-slate-600">Display icons next to every desktop & mobile menu item.</span>
                  </div>
                </label>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                  <label htmlFor="set-nav_icon_position" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nav Icon Position
                  </label>
                  <select
                    id="set-nav_icon_position"
                    disabled={!canManage || draft.show_nav_icons === '0'}
                    value={draft.nav_icon_position}
                    onChange={(e) => updateField('nav_icon_position', e.target.value as 'left' | 'top')}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:opacity-50"
                  >
                    <option value="left">Inline Left (Icon + Label)</option>
                    <option value="top">Stacked Top (Icon Above Label)</option>
                  </select>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                  <label htmlFor="set-nav_layout" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Desktop Nav Bar Alignment
                  </label>
                  <select
                    id="set-nav_layout"
                    disabled={!canManage}
                    value={draft.nav_layout}
                    onChange={(e) => updateField('nav_layout', e.target.value as 'center' | 'left' | 'right')}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="center">Centered Navigation</option>
                    <option value="left">Left Aligned (Next to Brand)</option>
                    <option value="right">Right Aligned (Near CTA)</option>
                  </select>
                </div>
              </div>

              {/* Manage Nav Bar Items, Order, Labels & Icons */}
              <div className="space-y-3 pt-4 border-t border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Nav Bar Menu Links & Icons</h3>
                    <p className="text-xs text-slate-500 no-justify">
                      Show or hide links, rename English & Hindi labels, choose an icon for each link, and reorder items.
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1">
                    {visibleNavItems.length} Visible Links
                  </span>
                </div>

                <div className="space-y-2.5">
                  {navItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border transition-colors ${
                        item.visible ? 'bg-white border-slate-200' : 'bg-slate-50/80 border-slate-200/80 opacity-80'
                      }`}
                    >
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                        {/* Visibility + Reorder */}
                        <div className="md:col-span-3 flex items-center gap-2.5">
                          <input
                            aria-label={`Show ${item.label_en} in nav bar`}
                            type="checkbox"
                            disabled={!canManage}
                            checked={item.visible}
                            onChange={(e) => handleToggleNavItem(idx, e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-700 shrink-0 cursor-pointer"
                          />
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Move ${item.label_en} up`}
                              disabled={!canManage || idx === 0}
                              onClick={() => handleMoveNavItem(idx, -1)}
                              className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${item.label_en} down`}
                              disabled={!canManage || idx === navItems.length - 1}
                              onClick={() => handleMoveNavItem(idx, 1)}
                              className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 truncate">/{item.target}</span>
                        </div>

                        {/* English Label */}
                        <div className="md:col-span-3">
                          <input
                            aria-label={`${item.target} English label`}
                            disabled={!canManage}
                            value={item.label_en}
                            maxLength={28}
                            onChange={(e) => handleEditNavItem(idx, 'label_en', e.target.value)}
                            placeholder="English Label"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          />
                        </div>

                        {/* Hindi Label */}
                        <div className="md:col-span-3">
                          <input
                            aria-label={`${item.target} Hindi label`}
                            disabled={!canManage}
                            value={item.label_hi}
                            maxLength={28}
                            onChange={(e) => handleEditNavItem(idx, 'label_hi', e.target.value)}
                            placeholder="Hindi Label"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          />
                        </div>

                        {/* Icon Picker */}
                        <div className="md:col-span-3 flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 text-blue-700 shrink-0">
                            {item.icon === 'none' ? (
                              <span className="text-[10px] font-mono text-slate-400">—</span>
                            ) : (
                              <NavIcon name={item.icon} className="w-4 h-4" />
                            )}
                          </span>
                          <select
                            aria-label={`${item.label_en} icon`}
                            disabled={!canManage}
                            value={item.icon}
                            onChange={(e) => handleEditNavItem(idx, 'icon', e.target.value as NavIconKey)}
                            className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            {ALLOWED_NAV_ICON_KEYS.map((iconKey) => (
                              <option key={iconKey} value={iconKey}>
                                {NAV_ICON_LABELS[iconKey]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 3: GLOBAL RGB THEME & LAYOUT */}
          {subTab === 'theme' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3">RGB Palette & Brand Accents</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <ColorPickerField
                    id="set-primary_color"
                    label="Primary Brand Color"
                    hint="Main buttons, links, and active highlights."
                    value={draft.primary_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('primary_color', v)}
                  />
                  <ColorPickerField
                    id="set-accent_color"
                    label="Success / Secondary Accent"
                    hint="Completion indicators and secondary CTAs."
                    value={draft.accent_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('accent_color', v)}
                  />
                  <ColorPickerField
                    id="set-secondary_color"
                    label="Primary Ink / Dark Slate"
                    hint="Primary heading and structural ink tone."
                    value={draft.secondary_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('secondary_color', v)}
                  />
                  <ColorPickerField
                    id="set-rgb_red_color"
                    label="RGB Red Accent"
                    hint="Crimson stripe segment & alert highlights."
                    value={draft.rgb_red_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('rgb_red_color', v)}
                  />
                  <ColorPickerField
                    id="set-rgb_green_color"
                    label="RGB Green Accent"
                    hint="Emerald stripe segment & score indicators."
                    value={draft.rgb_green_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('rgb_green_color', v)}
                  />
                  <ColorPickerField
                    id="set-rgb_blue_color"
                    label="RGB Blue Accent"
                    hint="Royal blue stripe segment & focus ring."
                    value={draft.rgb_blue_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('rgb_blue_color', v)}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-sm font-bold text-slate-900 mb-3">Page Canvas & Footer Colors</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <ColorPickerField
                    id="set-canvas_bg_color"
                    label="Page Background Canvas"
                    hint="Default light background across pages."
                    value={draft.canvas_bg_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('canvas_bg_color', v)}
                  />
                  <ColorPickerField
                    id="set-footer_bg_color"
                    label="Footer Background Color"
                    hint="Bottom site footer surface color."
                    value={draft.footer_bg_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('footer_bg_color', v)}
                  />
                  <ColorPickerField
                    id="set-footer_text_color"
                    label="Footer Text Color"
                    hint="Default text & links inside footer."
                    value={draft.footer_text_color}
                    disabled={!canManage}
                    onChange={(v) => updateField('footer_text_color', v)}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-sm font-bold text-slate-900 mb-3">Typography & Reading Layout</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="set-body_text_align" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Body Paragraph Alignment
                    </label>
                    <select
                      id="set-body_text_align"
                      disabled={!canManage}
                      value={draft.body_text_align}
                      onChange={(e) => updateField('body_text_align', e.target.value as 'justify' | 'left')}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="justify">Justified (Book / Editorial)</option>
                      <option value="left">Left-Aligned (Standard)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="set-font_scale" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Global Text Size Scale
                    </label>
                    <select
                      id="set-font_scale"
                      disabled={!canManage}
                      value={draft.font_scale}
                      onChange={(e) =>
                        updateField('font_scale', e.target.value as 'compact' | 'normal' | 'comfortable')
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="compact">Compact (95%)</option>
                      <option value="normal">Standard (100%)</option>
                      <option value="comfortable">Comfortable Reading (106%)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="set-ui_radius" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Card Corner Style
                    </label>
                    <select
                      id="set-ui_radius"
                      disabled={!canManage}
                      value={draft.ui_radius}
                      onChange={(e) => updateField('ui_radius', e.target.value as 'sharp' | 'rounded' | 'soft')}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="sharp">Crisp / Sharp (6px)</option>
                      <option value="rounded">Balanced Rounded (12px)</option>
                      <option value="soft">Soft Modern (16px)</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 4: BRAND, CONTACT & SEO */}
          {subTab === 'brand' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(
                  [
                    ['brand_name', 'Brand Name'],
                    ['website_title', 'Browser Website Title'],
                    ['domain_name', 'Official Domain'],
                    ['logo_url', 'Header Logo URL (https:// or /path)'],
                    ['brand_tagline_en', 'Tagline (English)'],
                    ['brand_tagline_hi', 'Tagline (Hindi)'],
                    ['contact_email', 'Support Email'],
                    ['contact_phone', 'Helpline Phone'],
                  ] as Array<[keyof SiteThemeSettings, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <label htmlFor={`set-${key}`} className="block text-xs font-semibold text-slate-700 mb-1">
                      {label}
                    </label>
                    <input
                      id={`set-${key}`}
                      disabled={!canManage}
                      value={draft[key] || ''}
                      onChange={(e) => updateField(key, e.target.value as never)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="set-contact_address_en" className="block text-xs font-semibold text-slate-700 mb-1">
                    Office Address (English)
                  </label>
                  <textarea
                    id="set-contact_address_en"
                    rows={2}
                    disabled={!canManage}
                    value={draft.contact_address_en}
                    onChange={(e) => updateField('contact_address_en', e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="set-contact_address_hi" className="block text-xs font-semibold text-slate-700 mb-1">
                    Office Address (Hindi)
                  </label>
                  <textarea
                    id="set-contact_address_hi"
                    rows={2}
                    disabled={!canManage}
                    value={draft.contact_address_hi}
                    onChange={(e) => updateField('contact_address_hi', e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="set-seo_meta_description_en" className="block text-xs font-semibold text-slate-700 mb-1">
                    SEO Meta Description (English)
                  </label>
                  <textarea
                    id="set-seo_meta_description_en"
                    rows={2}
                    disabled={!canManage}
                    value={draft.seo_meta_description_en}
                    onChange={(e) => updateField('seo_meta_description_en', e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="set-seo_meta_description_hi" className="block text-xs font-semibold text-slate-700 mb-1">
                    SEO Meta Description (Hindi)
                  </label>
                  <textarea
                    id="set-seo_meta_description_hi"
                    rows={2}
                    disabled={!canManage}
                    value={draft.seo_meta_description_hi}
                    onChange={(e) => updateField('seo_meta_description_hi', e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 5: EMAIL & SMTP */}
          {subTab === 'smtp' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Configure outgoing cPanel or transactional SMTP delivery settings for email verification, invoices, and exam alerts. SMTP host details remain restricted to administrators.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
                {(
                  [
                    ['smtp_host', 'SMTP Host'],
                    ['smtp_port', 'SMTP Port (e.g. 587 or 465)'],
                    ['smtp_from_name', 'Sender Display Name'],
                    ['smtp_from_email', 'Sender Email Address'],
                  ] as Array<[keyof SiteThemeSettings, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <label htmlFor={`set-${key}`} className="block text-xs font-semibold text-slate-700 mb-1">
                      {label}
                    </label>
                    <input
                      id={`set-${key}`}
                      disabled={!canManage}
                      value={draft[key] || ''}
                      onChange={(e) => updateField(key, e.target.value as never)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action Bar */}
          {canManage && (
            <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save & Apply Live'}</span>
                </button>

                {dirty && (
                  <button
                    type="button"
                    onClick={handleDiscardPreview}
                    className="px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Discard Preview
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={resetting}
                onClick={handleResetTheme}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-red-700 border border-red-200 bg-red-50/70 hover:bg-red-100 rounded-lg cursor-pointer disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{resetting ? 'Resetting...' : 'Reset Theme to Defaults'}</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
