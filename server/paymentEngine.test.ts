import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkReferralEligibility,
  computeCartTotals,
  computeRazorpayPaymentSignature,
  computeRazorpayWebhookSignature,
  formatInrFromPaise,
  generateInvoiceNumber,
  generateInvoicePdf,
  generateOrderNumber,
  inrToPaise,
  isEntitlementActive,
  verifyPaymentAmountPaise,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  type CouponRule,
} from './paymentEngine.ts';

test('integer paise pricing defaults to 0% GST when disabled and supports exclusive/inclusive CGST/SGST and IGST', () => {
  const item = {
    product_type: 'course' as const,
    product_id: 2,
    title_en: 'RRB NTPC Master Batch',
    title_hi: 'RRB NTPC मास्टर बैच',
    unit_price_paise: inrToPaise(999),
    quantity: 1,
    tax_rate_bps: 1800,
  };

  // 1. Default 0% / GST disabled
  const noTax = computeCartTotals({
    items: [item],
    taxConfig: { gstEnabled: false, pricingMode: 'exclusive', sellerStateCode: 'JH', defaultGstRateBps: 0 },
    billingStateCode: 'JH',
  });
  assert.equal(noTax.original_paise, 99900);
  assert.equal(noTax.tax_paise, 0);
  assert.equal(noTax.final_payable_paise, 99900);
  assert.equal(noTax.tax_type, 'none');

  // 2. Exclusive intra-state 18% GST -> CGST 9% + SGST 9%
  const exclIntra = computeCartTotals({
    items: [item],
    taxConfig: { gstEnabled: true, pricingMode: 'exclusive', sellerStateCode: 'JH', defaultGstRateBps: 1800 },
    billingStateCode: 'JH',
  });
  assert.equal(exclIntra.taxable_paise, 99900);
  assert.equal(exclIntra.tax_paise, 17982);
  assert.equal(exclIntra.cgst_paise, 8991);
  assert.equal(exclIntra.sgst_paise, 8991);
  assert.equal(exclIntra.igst_paise, 0);
  assert.equal(exclIntra.final_payable_paise, 117882);
  assert.equal(exclIntra.tax_type, 'cgst_sgst');

  // 3. Inclusive inter-state 18% GST -> IGST extracted without changing gross total
  const inclInter = computeCartTotals({
    items: [item],
    taxConfig: { gstEnabled: true, pricingMode: 'inclusive', sellerStateCode: 'JH', defaultGstRateBps: 1800 },
    billingStateCode: 'DL',
  });
  assert.equal(inclInter.final_payable_paise, 99900);
  assert.equal(inclInter.taxable_paise + inclInter.igst_paise, 99900);
  assert.equal(inclInter.cgst_paise, 0);
  assert.equal(inclInter.sgst_paise, 0);
  assert.equal(inclInter.tax_type, 'igst');
});

test('coupon validation enforces min order, max discount cap, first-purchase, product scope, and usage limits', () => {
  const coupon: CouponRule = {
    id: 1,
    code: 'WELCOME20',
    discount_type: 'percentage',
    discount_value: 20,
    min_order_paise: 50000,
    max_discount_paise: 15000,
    first_purchase_only: 1,
    applicable_product_type: 'course',
    applicable_product_id: null,
    starts_at: '2025-01-01T00:00:00Z',
    expires_at: '2030-01-01T00:00:00Z',
    total_usage_limit: 100,
    per_user_limit: 1,
    is_active: 1,
  };

  const courseItem = {
    product_type: 'course' as const,
    product_id: 2,
    title_en: 'RRB NTPC',
    title_hi: 'RRB NTPC',
    unit_price_paise: 99900,
    quantity: 1,
  };

  // Valid first purchase -> 20% of 99900 = 19980, capped at 15000
  const ok = computeCartTotals({
    items: [courseItem],
    taxConfig: { gstEnabled: false, pricingMode: 'exclusive', sellerStateCode: 'JH', defaultGstRateBps: 0 },
    couponContext: { coupon, totalRedemptions: 5, userRedemptions: 0, userPriorPaidOrders: 0 },
  });
  assert.equal(ok.applied_coupon_code, 'WELCOME20');
  assert.equal(ok.discount_paise, 15000);
  assert.equal(ok.final_payable_paise, 84900);

  // Repeat buyer blocked by first_purchase_only
  const blockedRepeat = computeCartTotals({
    items: [courseItem],
    taxConfig: { gstEnabled: false, pricingMode: 'exclusive', sellerStateCode: 'JH', defaultGstRateBps: 0 },
    couponContext: { coupon, totalRedemptions: 5, userRedemptions: 0, userPriorPaidOrders: 1 },
  });
  assert.equal(blockedRepeat.applied_coupon_code, null);
  assert.match(blockedRepeat.coupon_error || '', /first paid order/i);

  // Per-user usage limit reached
  const blockedUserLimit = computeCartTotals({
    items: [courseItem],
    taxConfig: { gstEnabled: false, pricingMode: 'exclusive', sellerStateCode: 'JH', defaultGstRateBps: 0 },
    couponContext: { coupon, totalRedemptions: 5, userRedemptions: 1, userPriorPaidOrders: 0 },
  });
  assert.equal(blockedUserLimit.applied_coupon_code, null);
  assert.match(blockedUserLimit.coupon_error || '', /maximum number of times/i);
});

test('Razorpay payment signature, raw-body webhook signature, and amount verification reject tampering', () => {
  const secret = 'rzp_test_secret_unit_123';
  const orderId = 'order_TDTEST00001';
  const paymentId = 'pay_TDTEST00001';
  const sig = computeRazorpayPaymentSignature(orderId, paymentId, secret);

  assert.equal(
    verifyRazorpayPaymentSignature({
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      signature: sig,
      keySecret: secret,
    }),
    true
  );
  assert.equal(
    verifyRazorpayPaymentSignature({
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      signature: sig.replace(/.$/, sig.endsWith('0') ? '1' : '0'),
      keySecret: secret,
    }),
    false
  );

  const rawBody = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { amount: 99900 } }), 'utf8');
  const webhookSecret = 'whsec_test_unit_456';
  const whSig = computeRazorpayWebhookSignature(rawBody, webhookSecret);
  assert.equal(verifyRazorpayWebhookSignature({ rawBody, signatureHeader: whSig, webhookSecret }), true);
  assert.equal(
    verifyRazorpayWebhookSignature({
      rawBody: Buffer.from(rawBody.toString('utf8') + ' ', 'utf8'),
      signatureHeader: whSig,
      webhookSecret,
    }),
    false
  );

  assert.equal(verifyPaymentAmountPaise(99900, 99900), true);
  assert.equal(verifyPaymentAmountPaise(99900, 100), false);
});

test('entitlement validity, referral eligibility, formatting, and PDF invoice generation work accurately', () => {
  assert.equal(formatInrFromPaise(99900), '₹999');
  assert.equal(formatInrFromPaise(117882), '₹1,178.82');
  assert.match(generateOrderNumber(42), /^TD-ORD-\d{6}-000042$/);
  assert.match(generateInvoiceNumber(7), /^TD-INV-\d{6}-000007$/);

  assert.equal(isEntitlementActive({ status: 'active', expiresAt: '2099-01-01T00:00:00Z' }), true);
  assert.equal(isEntitlementActive({ status: 'active', expiresAt: '2020-01-01T00:00:00Z' }), false);
  assert.equal(isEntitlementActive({ status: 'active', downloadsUsed: 5, maxDownloads: 5 }), false);
  assert.equal(isEntitlementActive({ status: 'revoked' }), false);

  assert.equal(
    checkReferralEligibility({
      referrerUserId: 10,
      referredUserId: 10,
      orderFinalPaise: 50000,
      minOrderPaise: 19900,
      alreadyRewarded: false,
      isFirstPaidOrder: true,
    }).eligible,
    false
  );
  assert.equal(
    checkReferralEligibility({
      referrerUserId: 10,
      referredUserId: 11,
      orderFinalPaise: 15000,
      minOrderPaise: 19900,
      alreadyRewarded: false,
      isFirstPaidOrder: true,
    }).eligible,
    false
  );
  assert.equal(
    checkReferralEligibility({
      referrerUserId: 10,
      referredUserId: 11,
      orderFinalPaise: 99900,
      minOrderPaise: 19900,
      alreadyRewarded: false,
      isFirstPaidOrder: true,
    }).eligible,
    true
  );

  const pdf = generateInvoicePdf({
    invoiceNumber: 'TD-INV-202627-000001',
    orderNumber: 'TD-ORD-202612-000001',
    issuedDate: '2026-12-08',
    sellerName: 'TaiyariDesk Education Services',
    sellerAddress: 'Kanke Road, Ranchi, Jharkhand 834008',
    sellerGstin: '',
    billingName: 'Aarav Kumar',
    billingEmail: 'aarav@example.com',
    billingAddress: 'Lalpur, Ranchi',
    billingState: 'JH',
    billingPin: '834001',
    billingGstin: '',
    paymentRef: 'pay_TD0001',
    items: [
      {
        title: 'RRB NTPC CBT-1 & CBT-2 Master Coaching Batch',
        quantity: 1,
        original_paise: 99900,
        discount_paise: 10000,
        tax_paise: 0,
        final_paise: 89900,
      },
    ],
    originalPaise: 99900,
    discountPaise: 10000,
    taxablePaise: 89900,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    walletAppliedPaise: 0,
    finalPayablePaise: 89900,
    taxNote: 'Tax disabled until formal Indian GST review.',
  });
  assert.equal(pdf.subarray(0, 8).toString('utf8'), '%PDF-1.4');
  assert.ok(pdf.length > 500);
});
