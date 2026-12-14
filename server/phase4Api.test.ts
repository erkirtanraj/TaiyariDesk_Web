import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Isolated temp SQLite DB per integration run
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-p4-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'phase4-test.db');
process.env.ADMIN_BOOTSTRAP_PASSWORD = 'AdminSuperPass@2027!';
process.env.RAZORPAY_MODE = 'test';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase2Router } = await import('./phase2Routes.ts');
const { createPhase3Router } = await import('./phase3Routes.ts');
const { createPhase4Router, getTestSimulatorSecrets } = await import('./phase4Routes.ts');
const { computeRazorpayPaymentSignature, computeRazorpayWebhookSignature } = await import('./paymentEngine.ts');

test('Phase 4 End-to-End Monetization API: Razorpay Checkout, Signatures, Webhooks, Entitlements, Subscriptions, Coupons, Referrals, GST Invoices, Refunds & Admin Revenue', async () => {
  getDb();

  const app = express();
  app.use(
    express.json({
      limit: '8mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use('/api', createApiRouter());
  app.use('/api', createPhase2Router());
  app.use('/api', createPhase3Router());
  app.use('/api', createPhase4Router());

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  async function reqJson(
    method: string,
    urlPath: string,
    opts?: { token?: string; body?: unknown; headers?: Record<string, string> }
  ) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts?.headers || {}) };
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data, headers: res.headers };
  }

  try {
    // 1. Safe public payment config (no secrets leaked, GST disabled=0%, Wallet disabled by default)
    const cfg = await reqJson('GET', '/api/public/payment-config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.gateway.mode, 'test');
    assert.equal(cfg.data.gateway.simulatorAvailable, true);
    assert.equal(cfg.data.tax.gstEnabled, false);
    assert.equal(cfg.data.walletEnabled, false);
    assert.equal('keySecret' in cfg.data.gateway, false);

    // 2. Sign in as Super Admin + Register Referrer Student A + Referred Student B
    const adminLogin = await reqJson('POST', '/api/auth/login', {
      body: { email: 'admin@taiyaridesk.in', password: process.env.ADMIN_BOOTSTRAP_PASSWORD },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token as string;

    const regA = await reqJson('POST', '/api/auth/register', {
      body: { name: 'Rohan Referrer', email: 'rohan.ref@example.com', password: 'StrongPassword@123' },
    });
    assert.equal(regA.status, 201);
    const tokenA = regA.data.token as string;

    const hubA0 = await reqJson('GET', '/api/student/finance-hub', { token: tokenA });
    assert.equal(hubA0.status, 200);
    const refCodeA = hubA0.data.referral.code as string;
    assert.ok(refCodeA.length >= 6);

    const regB = await reqJson('POST', '/api/auth/register', {
      body: {
        name: 'Priya Buyer',
        email: 'priya.buyer@example.com',
        password: 'StrongPassword@123',
        referral_code: refCodeA,
      },
    });
    assert.equal(regB.status, 201);
    const tokenB = regB.data.token as string;

    // Bare registration must NOT grant any referral reward
    const hubA1 = await reqJson('GET', '/api/student/finance-hub', { token: tokenA });
    assert.equal(hubA1.data.referral.history.length, 1);
    assert.equal(hubA1.data.referral.history[0].status, 'registered');
    assert.equal(hubA1.data.referral.history[0].reward_status, null);

    // 3. Verify unpaid student CANNOT access paid course lesson, paid CBT test, or paid standalone PDF
    const coursesRes = await reqJson('GET', '/api/public/courses');
    const paidCourse = coursesRes.data.courses.find((c: any) => c.course_type === 'paid');
    assert.ok(paidCourse);

    const storeMats = await reqJson('GET', '/api/public/store/materials');
    assert.ok(storeMats.data.materials.length >= 2);
    const paidPdf = storeMats.data.materials[0];

    const unpaidPdfDl = await fetch(`${base}/api/materials/${paidPdf.id}/download`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(unpaidPdfDl.status, 403);

    const tsRes = await reqJson('GET', '/api/public/test-series');
    const paidSeries = tsRes.data.series.find((s: any) => Number(s.is_paid) === 1);
    assert.ok(paidSeries);
    const paidTest = paidSeries.tests.find((t: any) => Number(t.is_free) === 0);
    assert.ok(paidTest);

    const unpaidCbtStart = await reqJson('POST', `/api/cbt/tests/${paidTest.id}/start`, { token: tokenB });
    assert.equal(unpaidCbtStart.status, 402);

    // 4. Unified Cart: Add Paid Course + Paid Test Series + Paid PDF + Apply Coupon TAIYARI15
    const add1 = await reqJson('POST', '/api/cart/items', {
      token: tokenB,
      body: { product_type: 'course', product_id: paidCourse.id },
    });
    assert.equal(add1.status, 201);
    const add2 = await reqJson('POST', '/api/cart/items', {
      token: tokenB,
      body: { product_type: 'test_series', product_id: paidSeries.id },
    });
    assert.equal(add2.status, 201);
    const add3 = await reqJson('POST', '/api/cart/items', {
      token: tokenB,
      body: { product_type: 'pdf_material', product_id: paidPdf.id },
    });
    assert.equal(add3.status, 201);

    const applyCoup = await reqJson('POST', '/api/cart/coupon', {
      token: tokenB,
      body: { code: 'TAIYARI15' },
    });
    assert.equal(applyCoup.status, 200);
    assert.equal(applyCoup.data.summary.applied_coupon_code, 'TAIYARI15');
    assert.ok(applyCoup.data.summary.discount_paise > 0);
    assert.equal(applyCoup.data.summary.tax_paise, 0); // GST disabled by default

    // Available coupons endpoint returns cart-aware eligibility & estimated discounts
    const availRes = await reqJson('GET', '/api/cart/available-coupons', { token: tokenB });
    assert.equal(availRes.status, 200);
    const taiyariOffer = (availRes.data.coupons as Array<Record<string, unknown>>).find((c) => c.code === 'TAIYARI15');
    assert.ok(taiyariOffer && taiyariOffer.eligible === true && Number(taiyariOffer.estimated_discount_paise) > 0);

    // Invalid coupon code must fail cleanly WITHOUT clearing the previously applied valid TAIYARI15 coupon
    const badCoup = await reqJson('POST', '/api/cart/coupon', {
      token: tokenB,
      body: { code: 'NONEXISTENT99' },
    });
    assert.equal(badCoup.status, 400);
    assert.equal(badCoup.data.cart.summary.applied_coupon_code, 'TAIYARI15');
    assert.equal(badCoup.data.cart.summary.discount_paise, applyCoup.data.summary.discount_paise);

    // 5. Create Checkout Order
    const createOrd = await reqJson('POST', '/api/checkout/create-order', {
      token: tokenB,
      body: {
        billing_name: 'Priya Buyer',
        billing_address: 'Harmu Road, Ranchi',
        billing_state: 'JH',
        billing_pin: '834002',
      },
    });
    assert.equal(createOrd.status, 201);
    const order1 = createOrd.data.order;
    const rzpOrderId = createOrd.data.razorpay.orderId as string;
    const expectedPaise = Number(order1.final_paise);

    // 6. Reject Invalid Signature AND Reject Amount Mismatch
    const badSig = await reqJson('POST', '/api/checkout/verify-payment', {
      token: tokenB,
      body: {
        razorpay_order_id: rzpOrderId,
        razorpay_payment_id: 'pay_FAKE_001',
        razorpay_signature: '0000000000000000000000000000000000000000000000000000000000000000',
      },
    });
    assert.equal(badSig.status, 400);

    const { keySecret, webhookSecret } = getTestSimulatorSecrets();
    const validSigForMismatch = computeRazorpayPaymentSignature(rzpOrderId, 'pay_MISMATCH_001', keySecret);
    const badAmt = await reqJson('POST', '/api/checkout/verify-payment', {
      token: tokenB,
      body: {
        razorpay_order_id: rzpOrderId,
        razorpay_payment_id: 'pay_MISMATCH_001',
        razorpay_signature: validSigForMismatch,
        amount_paise: 100, // tampered ₹1 instead of full order
      },
    });
    assert.equal(badAmt.status, 400);

    // 7. Complete Payment via Server-Signed Test Simulator (verifies HMAC-SHA256 & settles transactionally)
    const simOk = await reqJson('POST', '/api/checkout/test-simulate', {
      token: tokenB,
      body: { gateway_order_id: rzpOrderId, outcome: 'success', method: 'upi' },
    });
    assert.equal(simOk.status, 200);
    assert.equal(simOk.data.verified, true);
    assert.ok(simOk.data.invoiceNumber.startsWith('TD-INV-'));

    // 8. Verify ALL Entitlements Unlocked: Paid Course, Paid CBT Test, Protected PDF Download, and Genuine PDF Invoice
    const cbtNow = await reqJson('POST', `/api/cbt/tests/${paidTest.id}/start`, { token: tokenB });
    assert.equal(cbtNow.status, 201);
    assert.ok(cbtNow.data.attemptId > 0);

    const paidPdfDl = await fetch(`${base}/api/materials/${paidPdf.id}/download`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(paidPdfDl.status, 200);
    const pdfBytes = Buffer.from(await paidPdfDl.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 8).toString('utf8'), '%PDF-1.4');

    const invPdfRes = await fetch(`${base}/api/student/invoices/${simOk.data.invoiceNumber}/pdf`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(invPdfRes.status, 200);
    const invBytes = Buffer.from(await invPdfRes.arrayBuffer());
    assert.equal(invBytes.subarray(0, 8).toString('utf8'), '%PDF-1.4');

    // Duplicate purchase prevented for owned paid course
    const dupAdd = await reqJson('POST', '/api/cart/items', {
      token: tokenB,
      body: { product_type: 'course', product_id: paidCourse.id },
    });
    assert.equal(dupAdd.status, 409);

    // 9. Verify Referral Qualified & Admin Approval Issues Reward Coupon
    const adminFin1 = await reqJson('GET', '/api/admin/finance/overview', { token: adminToken });
    assert.equal(adminFin1.status, 200);
    assert.equal(adminFin1.data.kpis.captured_revenue_paise, expectedPaise);
    assert.equal(adminFin1.data.referralRewards.length, 1);
    const rewardId = adminFin1.data.referralRewards[0].id;

    const approveRef = await reqJson('POST', `/api/admin/finance/referrals/${rewardId}/review`, {
      token: adminToken,
      body: { decision: 'approve', admin_note: 'Verified genuine referral order' },
    });
    assert.equal(approveRef.status, 200);
    assert.ok(approveRef.data.couponCode.startsWith('REF'));

    // 10. Subscription Purchase via Raw-Body Razorpay Webhook + Duplicate Webhook Replay Idempotency + Invalid Webhook Rejection
    const plansRes = await reqJson('GET', '/api/public/plans');
    const quarterlyPlan = plansRes.data.plans[1];
    await reqJson('POST', '/api/cart/items', {
      token: tokenA,
      body: { product_type: 'subscription_plan', product_id: quarterlyPlan.id },
    });
    const subOrderRes = await reqJson('POST', '/api/checkout/create-order', {
      token: tokenA,
      body: { billing_name: 'Rohan Referrer', billing_state: 'DL' },
    });
    assert.equal(subOrderRes.status, 201);
    const subRzpOrderId = subOrderRes.data.razorpay.orderId;
    const subAmtPaise = subOrderRes.data.razorpay.amountPaise;

    const webhookBody = JSON.stringify({
      id: 'evt_TD_WEBHOOK_001',
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_WEBHOOK_001',
            order_id: subRzpOrderId,
            amount: subAmtPaise,
            method: 'netbanking',
          },
        },
      },
    });
    const invalidWh = await fetch(`${base}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'invalid_sig' },
      body: webhookBody,
    });
    assert.equal(invalidWh.status, 401);

    const validWhSig = computeRazorpayWebhookSignature(webhookBody, webhookSecret);
    const wh1 = await fetch(`${base}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validWhSig,
        'x-razorpay-event-id': 'evt_TD_WEBHOOK_001',
      },
      body: webhookBody,
    });
    assert.equal(wh1.status, 200);
    const wh1Json = (await wh1.json()) as any;
    assert.equal(wh1Json.duplicate, false);

    // Replay same webhook event ID -> idempotent duplicate=true
    const wh2 = await fetch(`${base}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validWhSig,
        'x-razorpay-event-id': 'evt_TD_WEBHOOK_001',
      },
      body: webhookBody,
    });
    assert.equal(wh2.status, 200);
    const wh2Json = (await wh2.json()) as any;
    assert.equal(wh2Json.duplicate, true);

    // Student A's active subscription unlocks paid CBT test automatically
    const subCbtStart = await reqJson('POST', `/api/cbt/tests/${paidTest.id}/start`, { token: tokenA });
    assert.equal(subCbtStart.status, 201);

    // 11. Failed & Cancelled Order Handling (Zero Entitlements Unlocked)
    await reqJson('POST', '/api/cart/items', {
      token: tokenA,
      body: { product_type: 'material_bundle', product_id: storeMats.data.bundles[0].id },
    });
    const failOrdRes = await reqJson('POST', '/api/checkout/create-order', {
      token: tokenA,
      body: { billing_name: 'Rohan Referrer' },
    });
    const failSim = await reqJson('POST', '/api/checkout/test-simulate', {
      token: tokenA,
      body: { gateway_order_id: failOrdRes.data.razorpay.orderId, outcome: 'failed' },
    });
    assert.equal(failSim.status, 200);
    assert.equal(failSim.data.status, 'failed');

    // 12. Full Refund Workflow + Automatic Entitlement Revocation + Reconciliation Log + CSV Export
    const refundReq = await reqJson('POST', '/api/student/refund-requests', {
      token: tokenB,
      body: { order_id: order1.id, reason: 'Purchased wrong exam batch by mistake.' },
    });
    assert.equal(refundReq.status, 201);

    const procRefund = await reqJson('POST', `/api/admin/finance/refunds/${refundReq.data.id}/process`, {
      token: adminToken,
      body: { action: 'approve', admin_note: 'Approved within 7-day policy', revoke_entitlements: true },
    });
    assert.equal(procRefund.status, 200);
    assert.equal(procRefund.data.orderStatus, 'refunded');
    assert.equal(procRefund.data.entitlementsRevoked, true);

    // After refund, Student B's paid PDF download is immediately blocked (403)
    const afterRefundPdf = await fetch(`${base}/api/materials/${paidPdf.id}/download`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(afterRefundPdf.status, 403);

    // Reconciliation check & CSV export
    const recon = await reqJson('POST', `/api/admin/finance/reconcile/${order1.id}`, { token: adminToken });
    assert.equal(recon.status, 200);
    assert.equal(recon.data.discrepancy, false);

    const csvRes = await fetch(`${base}/api/admin/finance/export.csv`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('OrderNumber,CreatedAt'));
    assert.ok(csvText.includes(order1.order_number));

    // Student blocked from Admin Finance Console (403)
    const studentForbidden = await reqJson('GET', '/api/admin/finance/overview', { token: tokenB });
    assert.equal(studentForbidden.status, 403);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
