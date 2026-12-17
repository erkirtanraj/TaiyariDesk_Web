export const CATALOG_BACKGROUND_IMAGE_URL = '/src/assets/images/catalog_academic_bg_1797252798756.jpg';

export const CATEGORY_IMAGE_MAP: Record<string, string> = {
  ssc: '/src/assets/images/exam_ssc_prep_1797252798240.jpg',
  railway: '/src/assets/images/exam_railway_prep_1797252795019.jpg',
  teaching: '/src/assets/images/exam_teaching_prep_1797252796956.jpg',
  jharkhand: '/src/assets/images/exam_jharkhand_prep_1797252798734.jpg',
  'other-exams': '/src/assets/images/exam_banking_prep_1797252797982.jpg',
  banking: '/src/assets/images/exam_banking_prep_1797252797982.jpg',
  default: '/src/assets/images/hero_exam_prep_1796658834628.jpg',
};

export type CatalogAccentTone = 'blue' | 'green' | 'red';
export type CardPaletteMode = 'rgb_cycle' | 'blue' | 'green' | 'red' | 'neutral';

export function isValidImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

export function resolveCatalogImage(input: {
  thumbnailUrl?: string | null;
  categorySlug?: string | null;
  slug?: string | null;
}): string {
  if (isValidImageUrl(input.thumbnailUrl)) {
    return input.thumbnailUrl!.trim();
  }

  const cat = (input.categorySlug || '').toLowerCase().trim();
  if (cat && CATEGORY_IMAGE_MAP[cat]) {
    return CATEGORY_IMAGE_MAP[cat];
  }

  const combined = `${cat} ${(input.slug || '').toLowerCase()}`;
  if (
    combined.includes('teach') ||
    combined.includes('ctet') ||
    combined.includes('jtet') ||
    combined.includes('kvs') ||
    combined.includes('dsssb')
  ) {
    return CATEGORY_IMAGE_MAP.teaching;
  }
  if (combined.includes('jharkhand') || combined.includes('jssc') || combined.includes('jpsc')) {
    return CATEGORY_IMAGE_MAP.jharkhand;
  }
  if (combined.includes('rail') || combined.includes('rrb') || combined.includes('ntpc') || combined.includes('alp')) {
    return CATEGORY_IMAGE_MAP.railway;
  }
  if (combined.includes('ssc') || combined.includes('cgl')) {
    return CATEGORY_IMAGE_MAP.ssc;
  }
  if (
    combined.includes('bank') ||
    combined.includes('ibps') ||
    combined.includes('sbi') ||
    combined.includes('other') ||
    combined.includes('upsc') ||
    combined.includes('defence')
  ) {
    return CATEGORY_IMAGE_MAP.banking;
  }

  return CATEGORY_IMAGE_MAP.default;
}

export interface CardPaletteTokens {
  tone: CatalogAccentTone | 'neutral';
  topBar: string;
  cardSurface: string;
  divider: string;
  bodyIcon: string;
  bodyLabel: string;
  footerBg: string;
  footerMeta: string;
  ctaText: string;
  ctaButton: string;
  activeTab: string;
  eyebrow: string;
  softSurface: string;
}

export const CARD_PALETTE: Record<CatalogAccentTone, CardPaletteTokens> = {
  blue: {
    tone: 'blue',
    topBar: 'bg-blue-600',
    cardSurface: 'bg-gradient-to-b from-white via-blue-50/45 to-blue-50/90 border-blue-200/90 hover:border-blue-400',
    divider: 'border-blue-200/70',
    bodyIcon: 'text-blue-700',
    bodyLabel: 'text-blue-900/80',
    footerBg: 'bg-blue-100/70 border-blue-200/80',
    footerMeta: 'text-blue-900/75',
    ctaText: 'text-blue-800 hover:text-blue-950',
    ctaButton: 'bg-blue-700 hover:bg-blue-800 text-white',
    activeTab: 'bg-blue-700 text-white border-blue-700 shadow-xs',
    eyebrow: 'text-sky-200',
    softSurface: 'bg-blue-50/75 border-blue-200/80',
  },
  green: {
    tone: 'green',
    topBar: 'bg-emerald-600',
    cardSurface:
      'bg-gradient-to-b from-white via-emerald-50/45 to-emerald-50/90 border-emerald-200/90 hover:border-emerald-400',
    divider: 'border-emerald-200/70',
    bodyIcon: 'text-emerald-700',
    bodyLabel: 'text-emerald-900/80',
    footerBg: 'bg-emerald-100/70 border-emerald-200/80',
    footerMeta: 'text-emerald-900/75',
    ctaText: 'text-emerald-800 hover:text-emerald-950',
    ctaButton: 'bg-emerald-700 hover:bg-emerald-800 text-white',
    activeTab: 'bg-emerald-700 text-white border-emerald-700 shadow-xs',
    eyebrow: 'text-emerald-200',
    softSurface: 'bg-emerald-50/75 border-emerald-200/80',
  },
  red: {
    tone: 'red',
    topBar: 'bg-red-600',
    cardSurface: 'bg-gradient-to-b from-white via-rose-50/45 to-red-50/90 border-red-200/90 hover:border-red-400',
    divider: 'border-red-200/70',
    bodyIcon: 'text-red-600',
    bodyLabel: 'text-red-900/80',
    footerBg: 'bg-red-100/70 border-red-200/80',
    footerMeta: 'text-red-900/75',
    ctaText: 'text-red-700 hover:text-red-950',
    ctaButton: 'bg-red-600 hover:bg-red-700 text-white',
    activeTab: 'bg-red-600 text-white border-red-600 shadow-xs',
    eyebrow: 'text-amber-200',
    softSurface: 'bg-red-50/75 border-red-200/80',
  },
};

export const NEUTRAL_CARD_PALETTE: CardPaletteTokens = {
  tone: 'neutral',
  topBar: 'bg-slate-700',
  cardSurface: 'bg-white border-slate-200 hover:border-slate-400',
  divider: 'border-slate-200',
  bodyIcon: 'text-slate-700',
  bodyLabel: 'text-slate-700',
  footerBg: 'bg-slate-50 border-slate-200',
  footerMeta: 'text-slate-600',
  ctaText: 'text-slate-800 hover:text-slate-950',
  ctaButton: 'bg-slate-800 hover:bg-slate-900 text-white',
  activeTab: 'bg-slate-800 text-white border-slate-800 shadow-xs',
  eyebrow: 'text-slate-200',
  softSurface: 'bg-slate-50 border-slate-200',
};

let activeCardPaletteMode: CardPaletteMode = 'rgb_cycle';

export function setActiveCardPaletteMode(mode?: CardPaletteMode | string | null): void {
  if (mode === 'blue' || mode === 'green' || mode === 'red' || mode === 'neutral' || mode === 'rgb_cycle') {
    activeCardPaletteMode = mode;
  } else {
    activeCardPaletteMode = 'rgb_cycle';
  }
}

export function getActiveCardPaletteMode(): CardPaletteMode {
  return activeCardPaletteMode;
}

const RGB_TONE_CYCLE: CatalogAccentTone[] = ['blue', 'green', 'red'];

export function resolveCategoryAccent(categorySlug?: string | null): CatalogAccentTone {
  const cat = (categorySlug || '').toLowerCase().trim();
  if (
    cat.includes('teach') ||
    cat.includes('ctet') ||
    cat.includes('jtet') ||
    cat.includes('kvs') ||
    cat.includes('dsssb') ||
    cat.includes('other') ||
    cat.includes('bank') ||
    cat.includes('ibps') ||
    cat.includes('sbi') ||
    cat.includes('upsc') ||
    cat.includes('defence')
  ) {
    return 'red';
  }
  if (
    cat.includes('rail') ||
    cat.includes('rrb') ||
    cat.includes('ntpc') ||
    cat.includes('group-d') ||
    cat.includes('alp') ||
    cat.includes('jharkhand') ||
    cat.includes('jssc') ||
    cat.includes('jpsc')
  ) {
    return 'green';
  }
  return 'blue';
}

export function resolveCardTone(hint?: string | null, fallbackIndex?: number): CatalogAccentTone {
  const val = (hint || '').toLowerCase().trim();
  if (val) {
    if (
      val.includes('teach') ||
      val.includes('ctet') ||
      val.includes('jtet') ||
      val.includes('kvs') ||
      val.includes('dsssb') ||
      val.includes('other') ||
      val.includes('bank') ||
      val.includes('ibps') ||
      val.includes('sbi') ||
      val.includes('upsc') ||
      val.includes('defence')
    ) {
      return 'red';
    }
    if (
      val.includes('rail') ||
      val.includes('rrb') ||
      val.includes('ntpc') ||
      val.includes('group-d') ||
      val.includes('alp') ||
      val.includes('jharkhand') ||
      val.includes('jssc') ||
      val.includes('jpsc')
    ) {
      return 'green';
    }
    if (val.includes('ssc') || val.includes('cgl') || val.includes('chsl') || val.includes('mts') || val.includes('cpo')) {
      return 'blue';
    }
  }
  if (typeof fallbackIndex === 'number' && Number.isFinite(fallbackIndex)) {
    return RGB_TONE_CYCLE[Math.abs(Math.trunc(fallbackIndex)) % RGB_TONE_CYCLE.length];
  }
  return 'blue';
}

export function getCardPalette(
  hint?: string | null,
  fallbackIndex?: number,
  modeOverride?: CardPaletteMode
): CardPaletteTokens {
  const mode = modeOverride ?? activeCardPaletteMode;
  if (mode === 'neutral') return NEUTRAL_CARD_PALETTE;
  if (mode === 'blue' || mode === 'green' || mode === 'red') {
    return CARD_PALETTE[mode];
  }
  return CARD_PALETTE[resolveCardTone(hint, fallbackIndex)];
}
