import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDiscountPercent,
  formatCouponRuleSummary,
  normalizeCouponCode,
  validateCouponCodeInput,
} from './couponUtils';

test('normalizeCouponCode trims whitespace and uppercases input', () => {
  assert.equal(normalizeCouponCode('  taiyari15  '), 'TAIYARI15');
  assert.equal(normalizeCouponCode('first-100'), 'FIRST-100');
  assert.equal(normalizeCouponCode(''), '');
});

test('validateCouponCodeInput rejects empty, spaces, invalid symbols, bad length, and already-applied codes', () => {
  const emptyEn = validateCouponCodeInput('   ', 'en');
  assert.equal(emptyEn.valid, false);
  assert.match(emptyEn.error || '', /enter a coupon code/i);

  const emptyHi = validateCouponCodeInput('', 'hi');
  assert.equal(emptyHi.valid, false);
  assert.match(emptyHi.error || '', /कूपन कोड/);

  const withSpace = validateCouponCodeInput('TAIYARI 15', 'en');
  assert.equal(withSpace.valid, false);
  assert.match(withSpace.error || '', /spaces/i);

  const tooShort = validateCouponCodeInput('AB', 'en');
  assert.equal(tooShort.valid, false);
  assert.match(tooShort.error || '', /between 3 and 32/i);

  const badChars = validateCouponCodeInput('SAVE$50!', 'en');
  assert.equal(badChars.valid, false);
  assert.match(badChars.error || '', /letters, numbers/i);

  const duplicate = validateCouponCodeInput('taiyari15', 'en', 'TAIYARI15');
  assert.equal(duplicate.valid, false);
  assert.match(duplicate.error || '', /already applied/i);

  const validCode = validateCouponCodeInput('  first_100  ', 'en', 'TAIYARI15');
  assert.equal(validCode.valid, true);
  assert.equal(validCode.normalized, 'FIRST_100');
  assert.equal(validCode.error, undefined);
});

test('calculateDiscountPercent computes accurate bounded discount percentage', () => {
  assert.equal(calculateDiscountPercent(89900, 13485), 15);
  assert.equal(calculateDiscountPercent(89900, 10000), 11);
  assert.equal(calculateDiscountPercent(0, 5000), 0);
  assert.equal(calculateDiscountPercent(10000, 15000), 100);
});

test('formatCouponRuleSummary builds concise bilingual offer descriptions', () => {
  const pctSummary = formatCouponRuleSummary(
    {
      id: 1,
      code: 'TAIYARI15',
      title_en: '15% Off All Plans',
      title_hi: '15% छूट',
      discount_type: 'percentage',
      discount_value: 15,
      min_order_paise: 19900,
      max_discount_paise: 30000,
      first_purchase_only: 0,
      applicable_product_type: 'all',
      expires_at: '2028-12-31T23:59:59Z',
      eligible: true,
      estimated_discount_paise: 13485,
    },
    'en'
  );
  assert.equal(pctSummary, '15% off (up to ₹300) · Min order ₹199');

  const flatHiSummary = formatCouponRuleSummary(
    {
      id: 2,
      code: 'FIRST100',
      title_en: 'Flat ₹100 Off',
      title_hi: '₹100 छूट',
      discount_type: 'fixed',
      discount_value: 10000,
      min_order_paise: 24900,
      max_discount_paise: 10000,
      first_purchase_only: 1,
      applicable_product_type: 'all',
      expires_at: '2028-12-31T23:59:59Z',
      eligible: true,
      estimated_discount_paise: 10000,
    },
    'hi'
  );
  assert.match(flatHiSummary, /सीधी ₹100 छूट/);
  assert.match(flatHiSummary, /न्यूनतम ऑर्डर ₹249/);
  assert.match(flatHiSummary, /केवल पहला ऑर्डर/);
});
