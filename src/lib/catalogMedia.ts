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

export function resolveCategoryAccent(categorySlug?: string | null): CatalogAccentTone {
  const cat = (categorySlug || '').toLowerCase().trim();
  if (cat.includes('rail') || cat.includes('jharkhand')) return 'green';
  if (cat.includes('teach') || cat.includes('other') || cat.includes('bank')) return 'red';
  return 'blue';
}
