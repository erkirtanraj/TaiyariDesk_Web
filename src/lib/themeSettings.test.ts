import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCssVariableMap,
  DEFAULT_SITE_SETTINGS,
  getContrastRatio,
  isDarkColor,
  mergeSiteSettings,
  sanitizeHex,
  sanitizeSafeLogoUrl,
  THEME_PRESETS,
} from './themeSettings.ts';

test('sanitizeHex accepts 6-digit and 3-digit hex and rejects CSS injection payloads', () => {
  assert.equal(sanitizeHex('#1E3A8A', '#000000'), '#1e3a8a');
  assert.equal(sanitizeHex('#0f0', '#000000'), '#00ff00');
  assert.equal(sanitizeHex('#fff; background:url(javascript:alert(1))', '#1d4ed8'), '#1d4ed8');
  assert.equal(sanitizeHex('red', '#1d4ed8'), '#1d4ed8');
});

test('sanitizeSafeLogoUrl blocks javascript/data schemes and permits relative or https URLs', () => {
  assert.equal(sanitizeSafeLogoUrl('https://taiyaridesk.in/logo.png'), 'https://taiyaridesk.in/logo.png');
  assert.equal(sanitizeSafeLogoUrl('/assets/logo.svg'), '/assets/logo.svg');
  assert.equal(sanitizeSafeLogoUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeLogoUrl('data:image/svg+xml,<svg/>'), '');
});

test('mergeSiteSettings applies defaults and validates all header, RGB, and layout toggles', () => {
  const merged = mergeSiteSettings({
    brand_name: 'My Academy',
    header_bg_color: '#14532D',
    header_text_color: '#FFFFFF',
    header_active_color: 'invalid-color',
    header_sticky: '0',
    show_rgb_bar: '0',
    announcement_enabled: '1',
    body_text_align: 'left',
    font_scale: 'comfortable',
    ui_radius: 'sharp',
  });

  assert.equal(merged.brand_name, 'My Academy');
  assert.equal(merged.header_bg_color, '#14532d');
  assert.equal(merged.header_text_color, '#ffffff');
  assert.equal(merged.header_active_color, DEFAULT_SITE_SETTINGS.header_active_color);
  assert.equal(merged.header_sticky, '0');
  assert.equal(merged.show_rgb_bar, '0');
  assert.equal(merged.announcement_enabled, '1');
  assert.equal(merged.body_text_align, 'left');
  assert.equal(merged.font_scale, 'comfortable');
  assert.equal(merged.ui_radius, 'sharp');
});

test('buildCssVariableMap emits dynamic header, footer, RGB, and font scale variables', () => {
  const settings = mergeSiteSettings({
    header_bg_color: '#0f172a',
    header_text_color: '#e2e8f0',
    header_active_color: '#38bdf8',
    header_cta_bg_color: '#15803d',
    header_cta_text_color: '#ffffff',
    font_scale: 'compact',
    ui_radius: 'soft',
  });
  const vars = buildCssVariableMap(settings);

  assert.equal(vars['--header-bg'], '#0f172a');
  assert.equal(vars['--header-text'], '#e2e8f0');
  assert.equal(vars['--header-active'], '#38bdf8');
  assert.equal(vars['--header-cta-bg'], '#15803d');
  assert.equal(vars['--header-border'], 'rgba(255, 255, 255, 0.14)');
  assert.equal(vars['--ui-font-scale'], '95%');
  assert.equal(vars['--ui-radius'], '16px');
  assert.equal(vars['--admin-sidebar-bg'], '#0f172a');
  assert.equal(vars['--admin-sidebar-active'], '#1d4ed8');
  assert.equal(vars['--admin-sidebar-active-text'], '#ffffff');
  assert.equal(vars['--admin-sidebar-danger'], '#fca5a5');

  const lightSidebarVars = buildCssVariableMap(
    mergeSiteSettings({
      admin_sidebar_bg_color: '#ffffff',
      admin_sidebar_text_color: '#1e293b',
      admin_sidebar_active_color: '#fde047',
    })
  );
  assert.equal(lightSidebarVars['--admin-sidebar-bg'], '#ffffff');
  assert.equal(lightSidebarVars['--admin-sidebar-active-text'], '#0f172a');
  assert.equal(lightSidebarVars['--admin-sidebar-danger'], '#b91c1c');
});

test('getContrastRatio and isDarkColor validate WCAG contrast for all curated theme presets', () => {
  assert.equal(getContrastRatio('#ffffff', '#000000'), 21);
  assert.equal(isDarkColor('#0f172a'), true);
  assert.equal(isDarkColor('#ffffff'), false);

  for (const preset of THEME_PRESETS) {
    const merged = mergeSiteSettings(preset.values as Record<string, string>);
    const navContrast = getContrastRatio(merged.header_bg_color, merged.header_text_color);
    const ctaContrast = getContrastRatio(merged.header_cta_bg_color, merged.header_cta_text_color);
    assert.ok(navContrast >= 4.5, `Preset ${preset.id} header contrast ${navContrast} should be >= 4.5`);
    assert.ok(ctaContrast >= 4.5, `Preset ${preset.id} CTA contrast ${ctaContrast} should be >= 4.5`);
  }
});

test('mergeSiteSettings and buildCssVariableMap handle interactive motion, palette, and media controls safely', () => {
  const merged = mergeSiteSettings({
    show_header_language_switcher: '0',
    default_locale: 'hi',
    enable_hover_animations: '0',
    enable_page_loading_animation: '0',
    enable_number_countup: '0',
    number_countup_speed: 'cinematic',
    card_palette_mode: 'neutral',
    show_card_images: '0',
    show_section_bg_image: '0',
    catalog_bg_image_url: 'https://cdn.taiyaridesk.in/bg.jpg',
  });

  assert.equal(merged.show_header_language_switcher, '0');
  assert.equal(merged.default_locale, 'hi');
  assert.equal(merged.enable_hover_animations, '0');
  assert.equal(merged.enable_page_loading_animation, '0');
  assert.equal(merged.enable_number_countup, '0');
  assert.equal(merged.number_countup_speed, 'cinematic');
  assert.equal(merged.card_palette_mode, 'neutral');
  assert.equal(merged.show_card_images, '0');
  assert.equal(merged.show_section_bg_image, '0');
  assert.equal(merged.catalog_bg_image_url, 'https://cdn.taiyaridesk.in/bg.jpg');

  const vars = buildCssVariableMap(merged);
  assert.ok(vars['--catalog-bg-image'].includes('https://cdn.taiyaridesk.in/bg.jpg'));

  const sanitizedUnsafe = mergeSiteSettings({
    catalog_bg_image_url: 'javascript:alert(1)',
    card_palette_mode: 'invalid' as never,
    number_countup_speed: 'invalid' as never,
  });
  assert.equal(sanitizedUnsafe.catalog_bg_image_url, '');
  assert.equal(sanitizedUnsafe.card_palette_mode, 'rgb_cycle');
  assert.equal(sanitizedUnsafe.number_countup_speed, 'fast');
});
