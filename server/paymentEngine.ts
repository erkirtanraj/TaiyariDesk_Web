import crypto from 'node:crypto';

export type ProductType =
  | 'course'
  | 'course_bundle'
  | 'test_series'
  | 'mock_test'
  | 'pdf_material'
  | 'material_bundle'
  | 'subscription_plan';

export type OrderStatus =
  | 'pending'
  | 'payment_processing'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'partially_refunded'
  | 'refunded';

export type PaymentStatus = 'created' | 'authorized' | 'captured' | 'failed' | 'refunded' | 'partially_refunded';

export interface TaxConfig {
  gstEnabled: boolean;
  pricingMode: 'exclusive' | 'inclusive';
  sellerStateCode: string; // e.g., 'JH' (Jharkhand)
  defaultGstRateBps: number; // basis points: 0 = 0%, 1800 = 18.00%
}

export interface CouponRule {
  id: number;
  code: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number; // percentage (1-100) OR fixed amount in paise
  min_order_paise: number;
  max_discount_paise: number | null;
  first_purchase_only: number | boolean;
  applicable_product_type: string; // 'all' | ProductType
  applicable_product_id: number | null;
  starts_at: string | null;
  expires_at: string | null;
  total_usage_limit: number | null;
  per_user_limit: number | null;
  is_active: number | boolean;
}

export interface CartPricingInputItem {
  product_type: ProductType;
  product_id: number;
  title_en: string;
  title_hi: string;
  unit_price_paise: number;
  quantity: number;
  tax_rate_bps?: number; // per-product override in basis points (e.g., 0, 500, 1200, 1800)
  validity_days?: number | null;
}

export interface PricedLineItem extends CartPricingInputItem {
  original_paise: number;
  discount_paise: number;
  taxable_paise: number;
  tax_rate_bps: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  tax_paise: number;
  final_paise: number;
}

export interface CartPricingSummary {
  items: PricedLineItem[];
  original_paise: number;
  discount_paise: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  tax_paise: number;
  wallet_applied_paise: number;
  final_payable_paise: number;
  tax_type: 'none' | 'cgst_sgst' | 'igst';
  applied_coupon_code: string | null;
  coupon_error: string | null;
}

export function inrToPaise(inr: number): number {
  if (!Number.isFinite(inr) || inr <= 0) return 0;
  return Math.round(inr * 100);
}

export function paiseToInr(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function formatInrFromPaise(paise: number): string {
  const safe = Math.round(Number(paise) || 0);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  return rem === 0 ? `${sign}₹${formattedRupees}` : `${sign}₹${formattedRupees}.${String(rem).padStart(2, '0')}`;
}

export function validateCouponForCart(params: {
  coupon: CouponRule;
  items: CartPricingInputItem[];
  totalRedemptions: number;
  userRedemptions: number;
  userPriorPaidOrders: number;
  now?: Date;
}): { valid: boolean; reason?: string; discountPaise: number; eligibleSubtotalPaise: number } {
  const { coupon, items, totalRedemptions, userRedemptions, userPriorPaidOrders } = params;
  const now = params.now ?? new Date();

  if (!coupon.is_active) {
    return { valid: false, reason: 'This coupon is currently inactive.', discountPaise: 0, eligibleSubtotalPaise: 0 };
  }
  if (coupon.starts_at && new Date(coupon.starts_at) > now) {
    return { valid: false, reason: 'This coupon is not active yet.', discountPaise: 0, eligibleSubtotalPaise: 0 };
  }
  if (coupon.expires_at && new Date(coupon.expires_at) < now) {
    return { valid: false, reason: 'This coupon has expired.', discountPaise: 0, eligibleSubtotalPaise: 0 };
  }
  if (coupon.total_usage_limit !== null && coupon.total_usage_limit > 0 && totalRedemptions >= coupon.total_usage_limit) {
    return { valid: false, reason: 'This coupon has reached its maximum usage limit.', discountPaise: 0, eligibleSubtotalPaise: 0 };
  }
  if (coupon.per_user_limit !== null && coupon.per_user_limit > 0 && userRedemptions >= coupon.per_user_limit) {
    return { valid: false, reason: 'You have already used this coupon the maximum number of times.', discountPaise: 0, eligibleSubtotalPaise: 0 };
  }
  if (Boolean(coupon.first_purchase_only) && userPriorPaidOrders > 0) {
    return { valid: false, reason: 'This coupon is valid on your first paid order only.', discountPaise: 0, eligibleSubtotalPaise: 0 };
  }

  let cartOriginalPaise = 0;
  let eligibleSubtotalPaise = 0;

  for (const item of items) {
    const lineOriginal = Math.max(0, Math.round(item.unit_price_paise)) * Math.max(1, Math.round(item.quantity));
    cartOriginalPaise += lineOriginal;
    const typeMatches =
      !coupon.applicable_product_type ||
      coupon.applicable_product_type === 'all' ||
      coupon.applicable_product_type === item.product_type;
    const idMatches = coupon.applicable_product_id === null || coupon.applicable_product_id === item.product_id;
    if (typeMatches && idMatches) {
      eligibleSubtotalPaise += lineOriginal;
    }
  }

  if (eligibleSubtotalPaise <= 0) {
    return {
      valid: false,
      reason: 'This coupon does not apply to the items currently in your cart.',
      discountPaise: 0,
      eligibleSubtotalPaise: 0,
    };
  }

  if (cartOriginalPaise < Math.max(0, Math.round(coupon.min_order_paise || 0))) {
    return {
      valid: false,
      reason: `Minimum order value of ${formatInrFromPaise(coupon.min_order_paise)} is required for this coupon.`,
      discountPaise: 0,
      eligibleSubtotalPaise,
    };
  }

  let discountPaise = 0;
  if (coupon.discount_type === 'percentage') {
    const pct = Math.max(0, Math.min(100, Math.round(coupon.discount_value)));
    discountPaise = Math.floor((eligibleSubtotalPaise * pct) / 100);
  } else {
    discountPaise = Math.max(0, Math.round(coupon.discount_value));
  }

  if (coupon.max_discount_paise !== null && coupon.max_discount_paise > 0) {
    discountPaise = Math.min(discountPaise, Math.round(coupon.max_discount_paise));
  }
  discountPaise = Math.min(discountPaise, eligibleSubtotalPaise);

  return { valid: true, discountPaise, eligibleSubtotalPaise };
}

/**
 * Computes exact integer-paise totals for a cart with optional coupon, configurable GST, and optional wallet credit.
 * Zero floating-point currency math.
 */
export function computeCartTotals(params: {
  items: CartPricingInputItem[];
  taxConfig: TaxConfig;
  billingStateCode?: string;
  couponContext?: {
    coupon: CouponRule;
    totalRedemptions: number;
    userRedemptions: number;
    userPriorPaidOrders: number;
    now?: Date;
  } | null;
  walletRequestedPaise?: number;
  walletAvailablePaise?: number;
  walletEnabled?: boolean;
}): CartPricingSummary {
  const { items, taxConfig } = params;
  const billingState = (params.billingStateCode || '').trim().toUpperCase();
  const sellerState = (taxConfig.sellerStateCode || 'JH').trim().toUpperCase();
  const isIntraState = !billingState || billingState === sellerState;

  let appliedCouponCode: string | null = null;
  let couponError: string | null = null;
  let totalDiscountPaise = 0;
  let eligibleSubtotalPaise = 0;
  let couponRule: CouponRule | null = null;

  if (params.couponContext) {
    const check = validateCouponForCart({
      coupon: params.couponContext.coupon,
      items,
      totalRedemptions: params.couponContext.totalRedemptions,
      userRedemptions: params.couponContext.userRedemptions,
      userPriorPaidOrders: params.couponContext.userPriorPaidOrders,
      now: params.couponContext.now,
    });
    if (check.valid) {
      appliedCouponCode = params.couponContext.coupon.code;
      totalDiscountPaise = check.discountPaise;
      eligibleSubtotalPaise = check.eligibleSubtotalPaise;
      couponRule = params.couponContext.coupon;
    } else {
      couponError = check.reason || 'Invalid coupon.';
    }
  }

  // Allocate coupon discount proportionally across eligible lines without losing a single paise
  let remainingDiscount = totalDiscountPaise;
  const eligibleIndices: number[] = [];
  items.forEach((item, idx) => {
    if (!couponRule) return;
    const typeMatches =
      !couponRule.applicable_product_type ||
      couponRule.applicable_product_type === 'all' ||
      couponRule.applicable_product_type === item.product_type;
    const idMatches = couponRule.applicable_product_id === null || couponRule.applicable_product_id === item.product_id;
    if (typeMatches && idMatches) eligibleIndices.push(idx);
  });

  const pricedItems: PricedLineItem[] = items.map((item, idx) => {
    const qty = Math.max(1, Math.round(item.quantity));
    const unitPaise = Math.max(0, Math.round(item.unit_price_paise));
    const originalPaise = unitPaise * qty;

    let lineDiscount = 0;
    if (eligibleSubtotalPaise > 0 && eligibleIndices.includes(idx)) {
      const isLastEligible = eligibleIndices[eligibleIndices.length - 1] === idx;
      if (isLastEligible) {
        lineDiscount = Math.min(originalPaise, remainingDiscount);
      } else {
        lineDiscount = Math.min(
          originalPaise,
          Math.floor((totalDiscountPaise * originalPaise) / eligibleSubtotalPaise)
        );
      }
      remainingDiscount = Math.max(0, remainingDiscount - lineDiscount);
    }

    const netAfterDiscount = Math.max(0, originalPaise - lineDiscount);
    const rateBps = taxConfig.gstEnabled
      ? Math.max(0, Math.round(item.tax_rate_bps ?? taxConfig.defaultGstRateBps ?? 0))
      : 0;

    let taxablePaise = netAfterDiscount;
    let taxPaise = 0;
    let finalPaise = netAfterDiscount;

    if (taxConfig.gstEnabled && rateBps > 0 && netAfterDiscount > 0) {
      if (taxConfig.pricingMode === 'inclusive') {
        // taxable = round(net * 10000 / (10000 + rateBps))
        taxablePaise = Math.round((netAfterDiscount * 10000) / (10000 + rateBps));
        taxPaise = netAfterDiscount - taxablePaise;
        finalPaise = netAfterDiscount;
      } else {
        // exclusive
        taxablePaise = netAfterDiscount;
        taxPaise = Math.round((netAfterDiscount * rateBps) / 10000);
        finalPaise = taxablePaise + taxPaise;
      }
    }

    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    if (taxPaise > 0) {
      if (isIntraState) {
        cgstPaise = Math.floor(taxPaise / 2);
        sgstPaise = taxPaise - cgstPaise;
      } else {
        igstPaise = taxPaise;
      }
    }

    return {
      ...item,
      quantity: qty,
      unit_price_paise: unitPaise,
      original_paise: originalPaise,
      discount_paise: lineDiscount,
      taxable_paise: taxablePaise,
      tax_rate_bps: rateBps,
      cgst_paise: cgstPaise,
      sgst_paise: sgstPaise,
      igst_paise: igstPaise,
      tax_paise: taxPaise,
      final_paise: finalPaise,
    };
  });

  const original_paise = pricedItems.reduce((s, i) => s + i.original_paise, 0);
  const discount_paise = pricedItems.reduce((s, i) => s + i.discount_paise, 0);
  const taxable_paise = pricedItems.reduce((s, i) => s + i.taxable_paise, 0);
  const cgst_paise = pricedItems.reduce((s, i) => s + i.cgst_paise, 0);
  const sgst_paise = pricedItems.reduce((s, i) => s + i.sgst_paise, 0);
  const igst_paise = pricedItems.reduce((s, i) => s + i.igst_paise, 0);
  const tax_paise = pricedItems.reduce((s, i) => s + i.tax_paise, 0);
  const grossFinal = pricedItems.reduce((s, i) => s + i.final_paise, 0);

  let wallet_applied_paise = 0;
  if (params.walletEnabled && (params.walletRequestedPaise ?? 0) > 0 && (params.walletAvailablePaise ?? 0) > 0) {
    wallet_applied_paise = Math.min(
      Math.max(0, Math.round(params.walletRequestedPaise || 0)),
      Math.max(0, Math.round(params.walletAvailablePaise || 0)),
      grossFinal
    );
  }

  const final_payable_paise = Math.max(0, grossFinal - wallet_applied_paise);

  return {
    items: pricedItems,
    original_paise,
    discount_paise,
    taxable_paise,
    cgst_paise,
    sgst_paise,
    igst_paise,
    tax_paise,
    wallet_applied_paise,
    final_payable_paise,
    tax_type: tax_paise === 0 ? 'none' : isIntraState ? 'cgst_sgst' : 'igst',
    applied_coupon_code: appliedCouponCode,
    coupon_error: couponError,
  };
}

/**
 * Razorpay Standard Checkout HMAC-SHA256 payment signature:
 * HMAC_SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)
 */
export function computeRazorpayPaymentSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  keySecret: string
): string {
  return crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
}

export function verifyRazorpayPaymentSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!params.razorpayOrderId || !params.razorpayPaymentId || !params.signature || !params.keySecret) {
    return false;
  }
  const expected = computeRazorpayPaymentSignature(
    params.razorpayOrderId,
    params.razorpayPaymentId,
    params.keySecret
  );
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(params.signature.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Razorpay Webhook HMAC-SHA256 verification against exact raw request body.
 */
export function computeRazorpayWebhookSignature(rawBody: Buffer | string, webhookSecret: string): string {
  return crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: Buffer | string;
  signatureHeader: string;
  webhookSecret: string;
}): boolean {
  if (!params.signatureHeader || !params.webhookSecret) return false;
  const expected = computeRazorpayWebhookSignature(params.rawBody, params.webhookSecret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(params.signatureHeader.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyPaymentAmountPaise(orderExpectedPaise: number, gatewayReportedPaise: number): boolean {
  return (
    Number.isInteger(orderExpectedPaise) &&
    Number.isInteger(gatewayReportedPaise) &&
    orderExpectedPaise >= 0 &&
    orderExpectedPaise === gatewayReportedPaise
  );
}

export function generateOrderNumber(sequenceId: number, now: Date = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const seq = String(Math.max(1, sequenceId)).padStart(6, '0');
  return `TD-ORD-${yyyy}${mm}-${seq}`;
}

export function generateInvoiceNumber(sequenceId: number, now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const fyStart = now.getUTCMonth() >= 3 ? year : year - 1;
  const fyEnd = String((fyStart + 1) % 100).padStart(2, '0');
  const seq = String(Math.max(1, sequenceId)).padStart(6, '0');
  return `TD-INV-${fyStart}${fyEnd}-${seq}`;
}

export function generateReferralCode(userName: string, userId: number): string {
  const clean = (userName || 'TD').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4).padEnd(3, 'X');
  const hash = crypto.createHash('sha256').update(`td-ref-${userId}`).digest('hex').slice(0, 4).toUpperCase();
  return `${clean}${userId}${hash}`;
}

export function isEntitlementActive(params: {
  status: string;
  expiresAt?: string | null;
  downloadsUsed?: number;
  maxDownloads?: number | null;
  now?: Date;
}): boolean {
  if (params.status !== 'active') return false;
  const now = params.now ?? new Date();
  if (params.expiresAt) {
    const exp = new Date(params.expiresAt);
    if (!Number.isNaN(exp.getTime()) && exp < now) return false;
  }
  if (
    params.maxDownloads !== null &&
    params.maxDownloads !== undefined &&
    params.maxDownloads > 0 &&
    (params.downloadsUsed ?? 0) >= params.maxDownloads
  ) {
    return false;
  }
  return true;
}

export function checkReferralEligibility(params: {
  referrerUserId: number;
  referredUserId: number;
  orderFinalPaise: number;
  minOrderPaise: number;
  alreadyRewarded: boolean;
  isFirstPaidOrder: boolean;
}): { eligible: boolean; reason?: string } {
  if (params.referrerUserId === params.referredUserId) {
    return { eligible: false, reason: 'Self-referrals are not eligible for rewards.' };
  }
  if (params.alreadyRewarded) {
    return { eligible: false, reason: 'Referral reward has already been recorded for this user.' };
  }
  if (!params.isFirstPaidOrder) {
    return { eligible: false, reason: 'Referral rewards apply only to the referred user’s first verified paid order.' };
  }
  if (params.orderFinalPaise < params.minOrderPaise) {
    return {
      eligible: false,
      reason: `Order amount must be at least ${formatInrFromPaise(params.minOrderPaise)} to unlock referral reward.`,
    };
  }
  return { eligible: true };
}

function escapePdfText(input: string): string {
  return String(input || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates a genuine, dependency-free %PDF-1.4 GST / Payment Invoice binary.
 */
export function generateInvoicePdf(params: {
  invoiceNumber: string;
  orderNumber: string;
  issuedDate: string;
  sellerName: string;
  sellerAddress: string;
  sellerGstin: string;
  billingName: string;
  billingEmail: string;
  billingAddress: string;
  billingState: string;
  billingPin: string;
  billingGstin: string;
  paymentRef: string;
  items: Array<{
    title: string;
    quantity: number;
    original_paise: number;
    discount_paise: number;
    tax_paise: number;
    final_paise: number;
  }>;
  originalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  walletAppliedPaise: number;
  finalPayablePaise: number;
  taxNote: string;
}): Buffer {
  const fmt = (p: number) => `INR ${(p / 100).toFixed(2)}`;
  const lines: string[] = [
    'TAIYARIDESK — OFFICIAL PAYMENT RECEIPT / TAX INVOICE',
    'Learn | Prepare | Succeed | taiyaridesk.in',
    '------------------------------------------------------------------------',
    `Invoice No: ${params.invoiceNumber}    Order No: ${params.orderNumber}`,
    `Invoice Date: ${params.issuedDate}    Payment Ref: ${params.paymentRef || 'Verified'}`,
    `Seller: ${params.sellerName}`,
    `Seller Address: ${params.sellerAddress}${params.sellerGstin ? ` | GSTIN: ${params.sellerGstin}` : ''}`,
    '------------------------------------------------------------------------',
    `Billed To: ${params.billingName} (${params.billingEmail})`,
    `Address: ${params.billingAddress || 'India'}${params.billingState ? `, ${params.billingState}` : ''}${params.billingPin ? ` - ${params.billingPin}` : ''}`,
    params.billingGstin ? `Customer GSTIN: ${params.billingGstin}` : 'Customer GSTIN: Unregistered / B2C',
    '------------------------------------------------------------------------',
    'ITEMS PURCHASED:',
  ];

  params.items.forEach((it, idx) => {
    lines.push(
      `${idx + 1}. ${it.title.slice(0, 48)} (Qty ${it.quantity}) | Gross ${fmt(it.original_paise)} | Disc ${fmt(it.discount_paise)} | Net ${fmt(it.final_paise)}`
    );
  });

  lines.push('------------------------------------------------------------------------');
  lines.push(`Original Subtotal : ${fmt(params.originalPaise)}`);
  lines.push(`Coupon Discount   : -${fmt(params.discountPaise)}`);
  lines.push(`Taxable Value     : ${fmt(params.taxablePaise)}`);
  if (params.cgstPaise > 0 || params.sgstPaise > 0) {
    lines.push(`CGST              : ${fmt(params.cgstPaise)}`);
    lines.push(`SGST              : ${fmt(params.sgstPaise)}`);
  } else if (params.igstPaise > 0) {
    lines.push(`IGST              : ${fmt(params.igstPaise)}`);
  } else {
    lines.push('Tax (GST)         : INR 0.00 (Tax disabled / 0% configured)');
  }
  if (params.walletAppliedPaise > 0) {
    lines.push(`Wallet Credit Used: -${fmt(params.walletAppliedPaise)}`);
  }
  lines.push(`TOTAL PAID        : ${fmt(params.finalPayablePaise)}`);
  lines.push('------------------------------------------------------------------------');
  lines.push(params.taxNote || 'Computer-generated invoice from TaiyariDesk. No physical signature required.');

  const contentOps: string[] = ['BT', '/F1 11 Tf', '48 760 Td', '16 TL'];
  lines.forEach((line, idx) => {
    if (idx === 0) {
      contentOps.push(`/F2 13 Tf (${escapePdfText(line)}) Tj /F1 10 Tf T*`);
    } else {
      contentOps.push(`(${escapePdfText(line)}) Tj T*`);
    }
  });
  contentOps.push('ET');
  const stream = contentOps.join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
