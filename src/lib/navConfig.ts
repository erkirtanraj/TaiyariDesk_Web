export const ALLOWED_NAV_ICON_KEYS = [
  'none',
  'graduation-cap',
  'clipboard-check',
  'shopping-bag',
  'book-open',
  'phone-call',
  'home',
  'newspaper',
  'award',
  'compass',
  'landmark',
  'shield-check',
  'sparkles',
  'layers',
  'target',
  'trophy',
  'file-text',
  'users',
  'star',
] as const;

export type NavIconKey = (typeof ALLOWED_NAV_ICON_KEYS)[number];

export const NAV_ICON_LABELS: Record<NavIconKey, string> = {
  none: 'No Icon',
  'graduation-cap': 'Graduation Cap',
  'clipboard-check': 'Test / Checklist',
  'shopping-bag': 'Store / Bag',
  'book-open': 'Open Book',
  'phone-call': 'Contact Phone',
  home: 'Home',
  newspaper: 'Current Affairs',
  award: 'Certificate / Award',
  compass: 'Compass',
  landmark: 'Government / Landmark',
  'shield-check': 'Verified Shield',
  sparkles: 'Sparkles',
  layers: 'Layers / Modules',
  target: 'Target / Goal',
  trophy: 'Trophy / Rank',
  'file-text': 'Notes / Document',
  users: 'Community / Users',
  star: 'Featured Star',
};

export const BRAND_ICON_OPTIONS: NavIconKey[] = [
  'graduation-cap',
  'book-open',
  'award',
  'landmark',
  'shield-check',
  'compass',
  'target',
  'layers',
  'sparkles',
  'none',
];

export const ALLOWED_NAV_TARGETS = [
  'home',
  'courses',
  'test-series',
  'store',
  'exams',
  'arena',
  'current-affairs',
  'verify-certificate',
  'contact',
] as const;

export type NavTargetKey = (typeof ALLOWED_NAV_TARGETS)[number];

export interface NavBarItemConfig {
  id: string;
  target: NavTargetKey;
  label_en: string;
  label_hi: string;
  icon: NavIconKey;
  visible: boolean;
}

export const DEFAULT_NAV_ITEMS: NavBarItemConfig[] = [
  {
    id: 'courses',
    target: 'courses',
    label_en: 'Courses',
    label_hi: 'कोर्स',
    icon: 'graduation-cap',
    visible: true,
  },
  {
    id: 'test-series',
    target: 'test-series',
    label_en: 'Test Series',
    label_hi: 'टेस्ट सीरीज़',
    icon: 'clipboard-check',
    visible: true,
  },
  {
    id: 'arena',
    target: 'arena',
    label_en: 'Exam Arena',
    label_hi: 'एग्ज़ाम अरीना',
    icon: 'trophy',
    visible: true,
  },
  {
    id: 'store',
    target: 'store',
    label_en: 'Plans & Store',
    label_hi: 'प्लान व स्टोर',
    icon: 'shopping-bag',
    visible: true,
  },
  {
    id: 'exams',
    target: 'exams',
    label_en: 'Exams',
    label_hi: 'परीक्षाएं',
    icon: 'book-open',
    visible: true,
  },
  {
    id: 'contact',
    target: 'contact',
    label_en: 'Contact',
    label_hi: 'संपर्क',
    icon: 'phone-call',
    visible: true,
  },
  {
    id: 'home',
    target: 'home',
    label_en: 'Home',
    label_hi: 'होम',
    icon: 'home',
    visible: false,
  },
  {
    id: 'current-affairs',
    target: 'current-affairs',
    label_en: 'Current Affairs',
    label_hi: 'करेंट अफेयर्स',
    icon: 'newspaper',
    visible: true,
  },
  {
    id: 'verify-certificate',
    target: 'verify-certificate',
    label_en: 'Certificates',
    label_hi: 'प्रमाणपत्र',
    icon: 'award',
    visible: false,
  },
];

const ICON_SET = new Set<string>(ALLOWED_NAV_ICON_KEYS);
const TARGET_SET = new Set<string>(ALLOWED_NAV_TARGETS);

export function sanitizeNavIcon(value: unknown, fallback: NavIconKey = 'book-open'): NavIconKey {
  const s = String(value ?? '').trim().toLowerCase();
  return ICON_SET.has(s) ? (s as NavIconKey) : fallback;
}

export function sanitizeNavItems(raw: unknown): NavBarItemConfig[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return DEFAULT_NAV_ITEMS.map((item) => ({ ...item }));
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return DEFAULT_NAV_ITEMS.map((item) => ({ ...item }));
    }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return DEFAULT_NAV_ITEMS.map((item) => ({ ...item }));
  }

  const defaultByTarget = new Map<NavTargetKey, NavBarItemConfig>(
    DEFAULT_NAV_ITEMS.map((item) => [item.target, item])
  );
  const seenTargets = new Set<NavTargetKey>();
  const out: NavBarItemConfig[] = [];

  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const targetRaw = String(rec.target ?? '').trim().toLowerCase();
    if (!TARGET_SET.has(targetRaw)) continue;
    const target = targetRaw as NavTargetKey;
    if (seenTargets.has(target)) continue;
    seenTargets.add(target);

    const fallback = defaultByTarget.get(target)!;
    const labelEn = String(rec.label_en ?? fallback.label_en).trim().slice(0, 28) || fallback.label_en;
    const labelHi = String(rec.label_hi ?? fallback.label_hi).trim().slice(0, 28) || fallback.label_hi;
    const icon = sanitizeNavIcon(rec.icon, fallback.icon);
    const visible = Boolean(rec.visible);

    out.push({
      id: target,
      target,
      label_en: labelEn,
      label_hi: labelHi,
      icon,
      visible,
    });
  }

  // Ensure every built-in target remains available in the admin editor list
  for (const def of DEFAULT_NAV_ITEMS) {
    if (!seenTargets.has(def.target)) {
      out.push({ ...def });
    }
  }

  // Guarantee at least one visible nav link so the header is never empty
  if (!out.some((item) => item.visible)) {
    const first = out[0];
    if (first) first.visible = true;
  }

  return out;
}

export function serializeNavItems(items: NavBarItemConfig[]): string {
  return JSON.stringify(sanitizeNavItems(items));
}

export function reorderNavItems(items: NavBarItemConfig[], index: number, direction: -1 | 1): NavBarItemConfig[] {
  const nextIndex = index + direction;
  if (index < 0 || index >= items.length || nextIndex < 0 || nextIndex >= items.length) {
    return items;
  }
  const copy = items.map((item) => ({ ...item }));
  const temp = copy[index];
  copy[index] = copy[nextIndex];
  copy[nextIndex] = temp;
  return copy;
}
