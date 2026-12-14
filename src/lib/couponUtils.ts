import type { AvailableCouponItem, Locale } from '../types';

export interface CouponInputValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

const COUPON_PATTERN = /^[A-Z0-9_-]+$/;
const MIN_COUPON_LEN = 3;
const MAX_COUPON_LEN = 32;

/**
 * Trims surrounding whitespace and normalizes coupon codes to uppercase.
 */
export function normalizeCouponCode(raw: string): string {
  return String(raw || '').trim().toUpperCase();
}

/**
 * Validates raw user coupon input on the client before making a server request.
 * Prevents empty submissions, malformed symbols, overly short/long codes, and
 * redundant re-submissions of the already-applied coupon.
 */
export function validateCouponCodeInput(
  raw: string,
  locale: Locale,
  currentlyAppliedCode?: string | null
): CouponInputValidationResult {
  const normalized = normalizeCouponCode(raw);

  if (!normalized) {
    return {
      valid: false,
      normalized,
      error:
        locale === 'hi'
          ? 'कृपया लागू करने के लिए कूपन कोड दर्ज करें।'
          : 'Please enter a coupon code before applying.',
    };
  }

  if (/\s/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        locale === 'hi'
          ? 'कूपन कोड में खाली स्थान (स्पेस) नहीं होने चाहिए।'
          : 'Coupon codes cannot contain spaces.',
    };
  }

  if (normalized.length < MIN_COUPON_LEN || normalized.length > MAX_COUPON_LEN) {
    return {
      valid: false,
      normalized,
      error:
        locale === 'hi'
          ? `कूपन कोड ${MIN_COUPON_LEN} से ${MAX_COUPON_LEN} अक्षरों के बीच होना चाहिए।`
          : `Coupon code must be between ${MIN_COUPON_LEN} and ${MAX_COUPON_LEN} characters.`,
    };
  }

  if (!COUPON_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        locale === 'hi'
          ? 'कूपन कोड में केवल अक्षर (A-Z), अंक (0-9), "-" या "_" ही मान्य हैं।'
          : 'Coupon code may only contain letters, numbers, hyphens (-), or underscores (_).',
    };
  }

  const active = normalizeCouponCode(currentlyAppliedCode || '');
  if (active && normalized === active) {
    return {
      valid: false,
      normalized,
      error:
        locale === 'hi'
          ? `कूपन ${active} पहले से आपके कार्ट पर लागू है।`
          : `Coupon ${active} is already applied to your cart.`,
    };
  }

  return { valid: true, normalized };
}

/**
 * Formats integer paise to INR string for UI summaries.
 */
export function formatPaiseToInr(paise: number): string {
  const safe = Math.round(Number(paise) || 0);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = rupees.toLocaleString('en-IN');
  return rem === 0 ? `${sign}₹${formatted}` : `${sign}₹${formatted}.${String(rem).padStart(2, '0')}`;
}

/**
 * Computes rounded effective discount percentage against original cart subtotal.
 */
export function calculateDiscountPercent(originalPaise: number, discountPaise: number): number {
  if (!Number.isFinite(originalPaise) || originalPaise <= 0) return 0;
  if (!Number.isFinite(discountPaise) || discountPaise <= 0) return 0;
  const clamped = Math.min(originalPaise, discountPaise);
  return Math.round((clamped / originalPaise) * 100);
}

/**
 * Returns a concise bilingual summary label describing a coupon's discount rule.
 */
export function formatCouponRuleSummary(coupon: AvailableCouponItem, locale: Locale): string {
  const parts: string[] = [];

  if (coupon.discount_type === 'percentage') {
    const pct = Math.max(0, Math.min(100, Math.round(coupon.discount_value)));
    if (coupon.max_discount_paise && coupon.max_discount_paise > 0) {
      parts.push(
        locale === 'hi'
          ? `${pct}% छूट (अधिकतम ${formatPaiseToInr(coupon.max_discount_paise)})`
          : `${pct}% off (up to ${formatPaiseToInr(coupon.max_discount_paise)})`
      );
    } else {
      parts.push(locale === 'hi' ? `${pct}% छूट` : `${pct}% off`);
    }
  } else {
    const flat = formatPaiseToInr(coupon.discount_value);
    parts.push(locale === 'hi' ? `सीधी ${flat} छूट` : `Flat ${flat} off`);
  }

  if (coupon.min_order_paise > 0) {
    parts.push(
      locale === 'hi'
        ? `न्यूनतम ऑर्डर ${formatPaiseToInr(coupon.min_order_paise)}`
        : `Min order ${formatPaiseToInr(coupon.min_order_paise)}`
    );
  }

  if (coupon.first_purchase_only) {
    parts.push(locale === 'hi' ? 'केवल पहला ऑर्डर' : 'First order only');
  }

  return parts.join(' · ');
}
