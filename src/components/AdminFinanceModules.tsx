import {
  CheckCircle2,
  CreditCard,
  Download,
  Gift,
  Layers,
  RefreshCcw,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { AdminFinanceOverviewPayload, Locale } from '../types';
import { AdminInstructorPayouts } from './AdminInstructorPayouts';
import { downloadAuthenticatedBlob } from './CourseCatalog';
import { formatInrFromPaiseUi, productTypeLabel } from './StorefrontAndCheckout';

interface AdminFinanceModulesProps {
  locale: Locale;
}

type FinanceAdminSubTab = 'revenue' | 'plans-coupons' | 'refunds-referrals' | 'payouts' | 'settings-logs';

export function AdminFinanceModules({ locale }: AdminFinanceModulesProps) {
  const [subTab, setSubTab] = useState<FinanceAdminSubTab>('revenue');
  const [data, setData] = useState<AdminFinanceOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Order filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');

  // Create Coupon form
  const [couponCode, setCouponCode] = useState('');
  const [couponTitleEn, setCouponTitleEn] = useState('');
  const [couponType, setCouponType] = useState<'percentage' | 'fixed'>('percentage');
  const [couponValue, setCouponValue] = useState('15');
  const [couponMinInr, setCouponMinInr] = useState('199');
  const [couponMaxInr, setCouponMaxInr] = useState('300');
  const [couponScope, setCouponScope] = useState('all');
  const [couponFirstOnly, setCouponFirstOnly] = useState(false);

  // Create Plan form
  const [planNameEn, setPlanNameEn] = useState('');
  const [planNameHi, setPlanNameHi] = useState('');
  const [planDays, setPlanDays] = useState('90');
  const [planPriceInr, setPlanPriceInr] = useState('999');
  const [planDiscountInr, setPlanDiscountInr] = useState('799');
  const [planAllCourses, setPlanAllCourses] = useState(true);
  const [planAllTests, setPlanAllTests] = useState(true);
  const [planAllPdfs, setPlanAllPdfs] = useState(true);

  // Course + Test Series Combo Bundle form
  const [availableCourses, setAvailableCourses] = useState<Array<{ id: number; title_en: string; slug: string }>>([]);
  const [availableSeries, setAvailableSeries] = useState<Array<{ id: number; title_en: string; slug: string }>>([]);
  const [bundleTitleEn, setBundleTitleEn] = useState('');
  const [bundleTitleHi, setBundleTitleHi] = useState('');
  const [bundleDescEn, setBundleDescEn] = useState('');
  const [bundlePriceInr, setBundlePriceInr] = useState('1499');
  const [bundleDiscountInr, setBundleDiscountInr] = useState('899');
  const [bundleValidityDays, setBundleValidityDays] = useState('365');
  const [bundleCourseIds, setBundleCourseIds] = useState<number[]>([]);
  const [bundleSeriesIds, setBundleSeriesIds] = useState<number[]>([]);
  const [bundleFeatured, setBundleFeatured] = useState(true);

  // Settings form state
  const [settingsState, setSettingsState] = useState<AdminFinanceOverviewPayload['settings'] | null>(null);
  const [rzpKeySecretInput, setRzpKeySecretInput] = useState('');
  const [rzpWebhookSecretInput, setRzpWebhookSecretInput] = useState('');
  const [clearRzpKeySecret, setClearRzpKeySecret] = useState(false);
  const [clearRzpWebhookSecret, setClearRzpWebhookSecret] = useState(false);

  // Partial refund override map
  const [partialRefundInr, setPartialRefundInr] = useState<Record<number, string>>({});

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        product_type: productFilter,
      });
      const res = await apiRequest<AdminFinanceOverviewPayload>(`/api/admin/finance/overview?${params.toString()}`);
      setData(res);
      setSettingsState(res.settings);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load revenue console.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, productFilter]);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  useEffect(() => {
    if (subTab !== 'plans-coupons') return;
    apiRequest<{ courses: Array<{ id: number; title_en: string; slug: string }> }>('/api/admin/lms/overview')
      .then((r) => setAvailableCourses(r.courses || []))
      .catch(() => {
        apiRequest<{ courses: Array<{ id: number; title_en: string; slug: string }> }>('/api/public/courses?limit=100')
          .then((r) => setAvailableCourses(r.courses || []))
          .catch(() => {});
      });
    apiRequest<{ series: Array<{ id: number; title_en: string; slug: string }> }>('/api/admin/test-series')
      .then((r) => setAvailableSeries(r.series || []))
      .catch(() => {
        apiRequest<{ series: Array<{ id: number; title_en: string; slug: string }> }>('/api/public/test-series')
          .then((r) => setAvailableSeries(r.series || []))
          .catch(() => {});
      });
  }, [subTab]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settingsState) return;
    setFeedback(null);
    try {
      await apiRequest('/api/admin/finance/settings', {
        method: 'PUT',
        body: {
          ...settingsState,
          razorpay_key_secret: rzpKeySecretInput.trim() || undefined,
          razorpay_webhook_secret: rzpWebhookSecretInput.trim() || undefined,
          clear_razorpay_key_secret: clearRzpKeySecret,
          clear_razorpay_webhook_secret: clearRzpWebhookSecret,
        },
      });
      setRzpKeySecretInput('');
      setRzpWebhookSecretInput('');
      setClearRzpKeySecret(false);
      setClearRzpWebhookSecret(false);
      setFeedback({ type: 'ok', text: 'Gateway, API Keys, GST, Wallet, and Referral settings saved.' });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save finance settings.' });
    }
  };

  const handleCreateCoupon = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/admin/finance/coupons', {
        method: 'POST',
        body: {
          code: couponCode.trim().toUpperCase(),
          title_en: couponTitleEn.trim() || `${couponCode.toUpperCase()} Discount`,
          discount_type: couponType,
          discount_value: couponType === 'percentage' ? Number(couponValue) : Math.round(Number(couponValue) * 100),
          min_order_paise: Math.round((Number(couponMinInr) || 0) * 100),
          max_discount_paise: Number(couponMaxInr) > 0 ? Math.round(Number(couponMaxInr) * 100) : null,
          applicable_product_type: couponScope,
          first_purchase_only: couponFirstOnly,
          total_usage_limit: 500,
          per_user_limit: 2,
        },
      });
      setCouponCode('');
      setCouponTitleEn('');
      setFeedback({ type: 'ok', text: 'Dynamic coupon created.' });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not create coupon.' });
    }
  };

  const handleCreatePlan = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/admin/finance/plans', {
        method: 'POST',
        body: {
          name_en: planNameEn.trim(),
          name_hi: planNameHi.trim() || planNameEn.trim(),
          duration_days: Number(planDays) || 90,
          billing_cycle: Number(planDays) >= 300 ? 'annual' : Number(planDays) >= 60 ? 'quarterly' : 'monthly',
          price_paise: Math.round((Number(planPriceInr) || 999) * 100),
          discount_price_paise: Math.round((Number(planDiscountInr) || 0) * 100),
          includes_all_courses: planAllCourses,
          includes_all_test_series: planAllTests,
          includes_all_pdfs: planAllPdfs,
          attempt_limit_bonus: 3,
        },
      });
      setPlanNameEn('');
      setPlanNameHi('');
      setFeedback({ type: 'ok', text: 'Prepaid subscription plan published.' });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not create plan.' });
    }
  };

  const handleCreateBundle = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (bundleCourseIds.length === 0 && bundleSeriesIds.length === 0) {
      setFeedback({ type: 'err', text: 'Select at least one course or test series for the combo bundle.' });
      return;
    }
    try {
      await apiRequest('/api/admin/finance/bundles', {
        method: 'POST',
        body: {
          title_en: bundleTitleEn.trim(),
          title_hi: bundleTitleHi.trim() || bundleTitleEn.trim(),
          description_en: bundleDescEn.trim(),
          description_hi: bundleDescEn.trim(),
          price_paise: Math.round((Number(bundlePriceInr) || 999) * 100),
          discount_price_paise: Math.round((Number(bundleDiscountInr) || 0) * 100),
          validity_days: Number(bundleValidityDays) || 365,
          course_ids: bundleCourseIds,
          test_series_ids: bundleSeriesIds,
          is_active: true,
          is_featured: bundleFeatured,
        },
      });
      setBundleTitleEn('');
      setBundleTitleHi('');
      setBundleDescEn('');
      setBundleCourseIds([]);
      setBundleSeriesIds([]);
      setFeedback({ type: 'ok', text: 'Combo bundle created and published.' });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not create combo bundle.' });
    }
  };

  const handleToggleBundle = async (bundleId: number, currentActive: number) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/finance/bundles/${bundleId}`, {
        method: 'PUT',
        body: { is_active: !currentActive },
      });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not update combo bundle.' });
    }
  };

  const handleDeleteBundle = async (bundleId: number) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/finance/bundles/${bundleId}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Combo bundle deleted.' });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not delete combo bundle.' });
    }
  };

  const handleProcessRefund = async (requestId: number, action: 'approve' | 'reject', isPartial = false) => {
    setFeedback(null);
    try {
      const overrideInr = Number(partialRefundInr[requestId] || 0);
      await apiRequest(`/api/admin/finance/refunds/${requestId}/process`, {
        method: 'POST',
        body: {
          action,
          amount_paise: isPartial && overrideInr > 0 ? Math.round(overrideInr * 100) : undefined,
          revoke_entitlements: action === 'approve' && !isPartial,
          admin_note: action === 'approve' ? 'Processed by Finance Administrator' : 'Outside refund eligibility window',
        },
      });
      setFeedback({
        type: 'ok',
        text: action === 'approve' ? 'Refund processed and ledger updated.' : 'Refund request rejected.',
      });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Refund action failed.' });
    }
  };

  const handleReviewReferral = async (rewardId: number, decision: 'approve' | 'reject') => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ couponCode?: string }>(`/api/admin/finance/referrals/${rewardId}/review`, {
        method: 'POST',
        body: { decision, admin_note: decision === 'approve' ? 'Verified qualifying paid order' : 'Rejected by review' },
      });
      setFeedback({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Referral reward approved${res.couponCode ? ` — issued coupon ${res.couponCode}` : ''}.`
            : 'Referral reward rejected.',
      });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Referral review failed.' });
    }
  };

  const handleReconcile = async (orderId: number) => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ discrepancy: boolean; note: string }>(`/api/admin/finance/reconcile/${orderId}`, {
        method: 'POST',
      });
      setFeedback({ type: res.discrepancy ? 'err' : 'ok', text: res.note });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Reconciliation check failed.' });
    }
  };

  if (loading && !data) {
    return <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />;
  }
  if (!data) return null;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Accurate Revenue KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Net Captured Revenue</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
            {formatInrFromPaiseUi(data.kpis.net_revenue_paise)}
          </p>
          <p className="text-xs text-slate-500 font-mono mt-1">
            Gross: {formatInrFromPaiseUi(data.kpis.captured_revenue_paise)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Verified Paid Orders</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">{data.kpis.paid_orders}</p>
          <p className="text-xs text-slate-500 font-mono mt-1">
            Pending: {data.kpis.pending_orders} · Failed: {data.kpis.failed_orders}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Coupon Discounts</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-blue-700 mt-1">
            {formatInrFromPaiseUi(data.kpis.total_discounts_paise)}
          </p>
          <p className="text-xs text-slate-500 font-mono mt-1">{data.kpis.coupon_redemptions} redemptions</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Refunded Total</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-1">
            {formatInrFromPaiseUi(data.kpis.total_refunded_paise)}
          </p>
          <p className="text-xs text-slate-500 font-mono mt-1">{data.kpis.pending_refunds} open requests</p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          {(
            [
              ['revenue', 'Revenue & Orders'],
              ['plans-coupons', 'Plans & Coupons'],
              ['refunds-referrals', `Refunds & Referrals (${data.kpis.pending_refunds})`],
              ['payouts', 'Instructor Payouts'],
              ['settings-logs', 'Gateway, GST & Logs'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
                subTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={async () => {
            try {
              await downloadAuthenticatedBlob('/api/admin/finance/export.csv', 'taiyaridesk_revenue_ledger.csv');
            } catch (e) {
              setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Export failed.' });
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export Orders CSV
        </button>
      </div>

      {/* 1. REVENUE & ORDERS */}
      {subTab === 'revenue' && (
        <div className="space-y-6">
          {data.revenueByProduct.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="font-display text-base font-bold text-slate-900">Revenue by Product Category</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {data.revenueByProduct.map((rp) => (
                  <div key={rp.product_type} className="border border-slate-200 rounded-lg p-3.5">
                    <p className="text-xs text-slate-500">{productTypeLabel(rp.product_type, locale)}</p>
                    <p className="font-mono tabular-nums text-lg font-bold text-slate-900 mt-0.5">
                      {formatInrFromPaiseUi(rp.revenue_paise)}
                    </p>
                    <p className="text-xs text-slate-500 font-mono">{rp.units_sold} units</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-base font-bold text-slate-900">Orders Ledger</h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter orders by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="partially_refunded">Partially Refunded</option>
                  <option value="refunded">Refunded</option>
                </select>
                <select
                  aria-label="Filter orders by product type"
                  value={productFilter}
                  onChange={(e) => setProductFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">All Products</option>
                  <option value="course">Courses</option>
                  <option value="test_series">Test Series</option>
                  <option value="pdf_material">Protected PDFs</option>
                  <option value="material_bundle">PDF Bundles</option>
                  <option value="subscription_plan">Subscriptions</option>
                </select>
              </div>
            </div>

            {data.orders.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No orders match the current filter.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">Order</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3 text-right">Reconcile</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.orders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 px-3 font-mono">
                          <p className="font-semibold text-slate-900">{o.order_number}</p>
                          <p className="text-slate-500">{o.created_at.slice(0, 16)}</p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900">{o.student_name}</p>
                          <p className="text-slate-500">{o.student_email}</p>
                        </td>
                        <td className="py-2.5 px-3 font-mono uppercase font-semibold">{o.status}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <p className="font-bold text-slate-900">{formatInrFromPaiseUi(o.final_paise)}</p>
                          {o.refunded_paise > 0 && (
                            <p className="text-amber-700">Ref: {formatInrFromPaiseUi(o.refunded_paise)}</p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleReconcile(o.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-blue-700 border border-blue-200 rounded hover:bg-blue-50 cursor-pointer"
                          >
                            <RefreshCcw className="w-3 h-3" />
                            Check
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* 2. PLANS & COUPONS */}
      {subTab === 'plans-coupons' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Tag className="w-4 h-4 text-blue-700" />
              Create Dynamic Coupon
            </h3>
            <form onSubmit={handleCreateCoupon} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              <input
                required
                aria-label="Coupon code"
                placeholder="Code (e.g. SSC20)"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                className="px-3 py-2 text-xs font-mono uppercase border border-slate-300 rounded-lg"
              />
              <input
                aria-label="Coupon title"
                placeholder="Title (e.g. 20% Off SSC)"
                value={couponTitleEn}
                onChange={(e) => setCouponTitleEn(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                aria-label="Discount type"
                value={couponType}
                onChange={(e) => setCouponType(e.target.value as 'percentage' | 'fixed')}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Flat (INR ₹)</option>
              </select>
              <input
                required
                type="number"
                aria-label="Discount value"
                placeholder={couponType === 'percentage' ? 'Percent (e.g. 15)' : 'Amount INR (e.g. 100)'}
                value={couponValue}
                onChange={(e) => setCouponValue(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                aria-label="Minimum order INR"
                placeholder="Min Order ₹"
                value={couponMinInr}
                onChange={(e) => setCouponMinInr(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                aria-label="Max discount INR"
                placeholder="Max Cap ₹"
                value={couponMaxInr}
                onChange={(e) => setCouponMaxInr(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <select
                aria-label="Product scope"
                value={couponScope}
                onChange={(e) => setCouponScope(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Products</option>
                <option value="course">Courses Only</option>
                <option value="test_series">Test Series Only</option>
                <option value="pdf_material">PDFs Only</option>
                <option value="subscription_plan">Subscriptions Only</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-700 px-2">
                <input
                  type="checkbox"
                  checked={couponFirstOnly}
                  onChange={(e) => setCouponFirstOnly(e.target.checked)}
                />
                First-Purchase Only
              </label>
              <button
                type="submit"
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="sm:col-span-3 lg:col-span-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
              >
                Create Coupon
              </button>
            </form>

            <div className="divide-y divide-slate-100 text-xs pt-2">
              {data.coupons.map((c) => (
                <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono font-bold text-slate-900">
                      {c.code}{' '}
                      <span className="font-sans font-normal text-slate-600">— {c.title_en}</span>
                    </p>
                    <p className="text-slate-500 font-mono">
                      {c.discount_type === 'percentage' ? `${c.discount_value}%` : formatInrFromPaiseUi(c.discount_value)} ·
                      Min {formatInrFromPaiseUi(c.min_order_paise)} · Scope: {c.applicable_product_type} · Uses:{' '}
                      {c.redemptions_count}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/finance/coupons/${c.id}`, {
                        method: 'PATCH',
                        body: { is_active: c.is_active ? 0 : 1 },
                      });
                      await loadFinance();
                    }}
                    className={`px-3 py-1 font-semibold rounded border cursor-pointer ${
                      c.is_active
                        ? 'text-emerald-800 border-emerald-200 bg-emerald-50'
                        : 'text-slate-600 border-slate-200 bg-slate-50'
                    }`}
                  >
                    {c.is_active ? 'Active' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-blue-700" />
              Prepaid Subscription Plans ({data.plans.length})
            </h3>
            <form onSubmit={handleCreatePlan} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Plan Name (EN)"
                value={planNameEn}
                onChange={(e) => setPlanNameEn(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Plan Name (HI)"
                value={planNameHi}
                onChange={(e) => setPlanNameHi(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Validity Days"
                value={planDays}
                onChange={(e) => setPlanDays(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="MRP (INR)"
                value={planPriceInr}
                onChange={(e) => setPlanPriceInr(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Offer Price (INR)"
                value={planDiscountInr}
                onChange={(e) => setPlanDiscountInr(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
              >
                Publish Prepaid Plan
              </button>
              <div className="sm:col-span-3 flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={planAllCourses} onChange={(e) => setPlanAllCourses(e.target.checked)} />
                  All Courses
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={planAllTests} onChange={(e) => setPlanAllTests(e.target.checked)} />
                  All Test Series
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={planAllPdfs} onChange={(e) => setPlanAllPdfs(e.target.checked)} />
                  All Paid PDFs
                </label>
              </div>
            </form>

            <div className="divide-y divide-slate-100 text-xs pt-2">
              {data.plans.map((p) => (
                <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">{p.name_en}</p>
                    <p className="text-slate-500 font-mono">
                      {p.duration_days}d · Offer {formatInrFromPaiseUi(p.discount_price_paise || p.price_paise)} (MRP{' '}
                      {formatInrFromPaiseUi(p.price_paise)})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/finance/plans/${p.id}`, {
                        method: 'PATCH',
                        body: { is_active: p.is_active ? 0 : 1 },
                      });
                      await loadFinance();
                    }}
                    className={`px-3 py-1 font-semibold rounded border cursor-pointer ${
                      p.is_active
                        ? 'text-emerald-800 border-emerald-200 bg-emerald-50'
                        : 'text-slate-600 border-slate-200 bg-slate-50'
                    }`}
                  >
                    {p.is_active ? 'Active' : 'Archived'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-700" />
              Course + Test Series Combo Bundles ({(data.courseBundles || []).length})
            </h3>
            <form onSubmit={handleCreateBundle} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                aria-label="Combo bundle title English"
                placeholder="Combo Title (EN)"
                value={bundleTitleEn}
                onChange={(e) => setBundleTitleEn(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                aria-label="Combo bundle title Hindi"
                placeholder="Combo Title (HI)"
                value={bundleTitleHi}
                onChange={(e) => setBundleTitleHi(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                aria-label="Combo bundle description"
                placeholder="Short Description"
                value={bundleDescEn}
                onChange={(e) => setBundleDescEn(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                type="number"
                aria-label="Combo MRP INR"
                placeholder="MRP (INR)"
                value={bundlePriceInr}
                onChange={(e) => setBundlePriceInr(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                aria-label="Combo Offer Price INR"
                placeholder="Offer Price (INR)"
                value={bundleDiscountInr}
                onChange={(e) => setBundleDiscountInr(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                aria-label="Combo Validity Days"
                placeholder="Validity Days"
                value={bundleValidityDays}
                onChange={(e) => setBundleValidityDays(e.target.value)}
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />

              <div className="sm:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-200 rounded-lg p-3 space-y-2 max-h-40 overflow-y-auto">
                  <p className="font-semibold text-slate-700">Include Courses ({bundleCourseIds.length})</p>
                  {availableCourses.length === 0 ? (
                    <p className="text-slate-400">No courses loaded.</p>
                  ) : (
                    availableCourses.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bundleCourseIds.includes(c.id)}
                          onChange={(e) =>
                            setBundleCourseIds((prev) =>
                              e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                            )
                          }
                        />
                        <span className="truncate">{c.title_en}</span>
                      </label>
                    ))
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg p-3 space-y-2 max-h-40 overflow-y-auto">
                  <p className="font-semibold text-slate-700">Include Test Series ({bundleSeriesIds.length})</p>
                  {availableSeries.length === 0 ? (
                    <p className="text-slate-400">No test series loaded.</p>
                  ) : (
                    availableSeries.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bundleSeriesIds.includes(s.id)}
                          onChange={(e) =>
                            setBundleSeriesIds((prev) =>
                              e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                            )
                          }
                        />
                        <span className="truncate">{s.title_en}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={bundleFeatured}
                    onChange={(e) => setBundleFeatured(e.target.checked)}
                  />
                  Featured on Storefront
                </label>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Publish Combo Bundle
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 text-xs pt-2">
              {(data.courseBundles || []).length === 0 ? (
                <p className="text-slate-500 py-2">No combo bundles created yet.</p>
              ) : (
                (data.courseBundles || []).map((cb) => (
                  <div key={cb.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {cb.title_en}{' '}
                        {cb.is_featured ? (
                          <span className="font-mono text-[10px] uppercase text-blue-700 ml-1">Featured</span>
                        ) : null}
                      </p>
                      <p className="text-slate-500 font-mono">
                        {cb.validity_days}d · Offer {formatInrFromPaiseUi(cb.discount_price_paise || cb.price_paise)} (MRP{' '}
                        {formatInrFromPaiseUi(cb.price_paise)}) · {(cb.course_ids || []).length} courses ·{' '}
                        {(cb.test_series_ids || []).length} series
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleBundle(cb.id, cb.is_active)}
                        className={`px-3 py-1 font-semibold rounded border cursor-pointer ${
                          cb.is_active
                            ? 'text-emerald-800 border-emerald-200 bg-emerald-50'
                            : 'text-slate-600 border-slate-200 bg-slate-50'
                        }`}
                      >
                        {cb.is_active ? 'Active' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete combo bundle ${cb.title_en}`}
                        onClick={() => handleDeleteBundle(cb.id)}
                        className="p-1.5 text-red-600 hover:text-red-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* 3. REFUNDS & REFERRALS QUEUE */}
      {subTab === 'refunds-referrals' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <RefreshCcw className="w-4 h-4 text-amber-700" />
              Student Refund Requests ({data.refundRequests.length})
            </h3>
            {data.refundRequests.length === 0 ? (
              <p className="text-sm text-slate-500">No refund requests on record.</p>
            ) : (
              <div className="space-y-3">
                {data.refundRequests.map((rr) => (
                  <div key={rr.id} className="border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold text-slate-900">
                          {rr.order_number} · {rr.student_name} ({rr.student_email})
                        </p>
                        <p className="text-slate-600 mt-0.5">Reason: {rr.reason}</p>
                      </div>
                      <span className="font-mono font-bold uppercase text-blue-700">
                        {rr.status} · {formatInrFromPaiseUi(rr.requested_paise)}
                      </span>
                    </div>
                    {rr.status === 'requested' && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => handleProcessRefund(rr.id, 'approve', false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve Full & Revoke Access
                        </button>
                        <input
                          type="number"
                          aria-label="Partial refund INR"
                          placeholder="Partial ₹"
                          value={partialRefundInr[rr.id] || ''}
                          onChange={(e) => setPartialRefundInr((prev) => ({ ...prev, [rr.id]: e.target.value }))}
                          className="w-24 px-2 py-1.5 font-mono border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => handleProcessRefund(rr.id, 'approve', true)}
                          className="px-3 py-1.5 font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          Approve Partial
                        </button>
                        <button
                          type="button"
                          onClick={() => handleProcessRefund(rr.id, 'reject')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Gift className="w-4 h-4 text-blue-700" />
              Qualified Referral Rewards ({data.referralRewards.length})
            </h3>
            {data.referralRewards.length === 0 ? (
              <p className="text-sm text-slate-500">
                No qualified referral rewards yet. Rewards appear strictly after a referred student completes a verified
                paid order above the minimum threshold.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {data.referralRewards.map((rw) => (
                  <div key={rw.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900">
                        Referrer: {rw.referrer_name} ({rw.referrer_email}) ← Friend: {rw.referred_name}
                      </p>
                      <p className="text-slate-500 font-mono mt-0.5">
                        Order: {rw.order_number || 'N/A'} ({formatInrFromPaiseUi(rw.qualifying_order_paise || 0)}) ·
                        Reward: {formatInrFromPaiseUi(rw.reward_paise)} ({rw.reward_type}) · Status: {rw.status}
                        {rw.reward_coupon_code ? ` · Code: ${rw.reward_coupon_code}` : ''}
                      </p>
                    </div>
                    {rw.status === 'pending_approval' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleReviewReferral(rw.id, 'approve')}
                          className="px-3 py-1.5 font-semibold text-white bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          Approve & Issue
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewReferral(rw.id, 'reject')}
                          className="px-3 py-1.5 font-semibold text-red-700 border border-red-200 rounded-lg cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 4. GATEWAY, GST, WALLET & AUDIT LOGS */}
      {subTab === 'settings-logs' && settingsState && (
        <div className="space-y-6">
          <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Settings className="w-4 h-4 text-blue-700" />
              Razorpay Gateway, GST Tax Posture, Wallet & Referral Policy
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <label className="flex items-center gap-2 p-3 border border-slate-200 rounded-lg">
                <input
                  type="checkbox"
                  checked={settingsState.razorpay_enabled}
                  onChange={(e) => setSettingsState({ ...settingsState, razorpay_enabled: e.target.checked })}
                />
                <span className="font-semibold text-slate-800">Razorpay Gateway Active</span>
              </label>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Gateway Mode</label>
                <select
                  value={settingsState.razorpay_mode}
                  onChange={(e) =>
                    setSettingsState({ ...settingsState, razorpay_mode: e.target.value as 'test' | 'live' })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="test">Test Mode (Sandbox / Simulator)</option>
                  <option value="live">Live Mode (Requires Production Keys)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Razorpay Key ID (`RAZORPAY_KEY_ID`)</label>
                <input
                  type="text"
                  value={settingsState.razorpay_key_id || ''}
                  onChange={(e) => setSettingsState({ ...settingsState, razorpay_key_id: e.target.value })}
                  placeholder="rzp_test_... or rzp_live_..."
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="font-semibold text-slate-700">Razorpay Key Secret</label>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                      settingsState.has_key_secret ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {settingsState.has_key_secret ? 'Configured' : 'Not Set'}
                  </span>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={rzpKeySecretInput}
                  onChange={(e) => {
                    setRzpKeySecretInput(e.target.value);
                    if (e.target.value) setClearRzpKeySecret(false);
                  }}
                  placeholder={settingsState.has_key_secret ? '•••••••• (enter to rotate)' : 'Enter Key Secret'}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white"
                />
                {settingsState.has_key_secret && (
                  <label className="inline-flex items-center gap-1.5 mt-1 text-[11px] text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearRzpKeySecret}
                      onChange={(e) => setClearRzpKeySecret(e.target.checked)}
                    />
                    Clear saved Key Secret
                  </label>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="font-semibold text-slate-700">Razorpay Webhook Secret</label>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                      settingsState.has_webhook_secret ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {settingsState.has_webhook_secret ? 'Configured' : 'Not Set'}
                  </span>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={rzpWebhookSecretInput}
                  onChange={(e) => {
                    setRzpWebhookSecretInput(e.target.value);
                    if (e.target.value) setClearRzpWebhookSecret(false);
                  }}
                  placeholder={
                    settingsState.has_webhook_secret ? '•••••••• (enter to rotate)' : 'Enter Webhook Secret'
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white"
                />
                {settingsState.has_webhook_secret && (
                  <label className="inline-flex items-center gap-1.5 mt-1 text-[11px] text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearRzpWebhookSecret}
                      onChange={(e) => setClearRzpWebhookSecret(e.target.checked)}
                    />
                    Clear saved Webhook Secret
                  </label>
                )}
              </div>

              <label className="flex items-center gap-2 p-3 border border-slate-200 rounded-lg">
                <input
                  type="checkbox"
                  checked={settingsState.wallet_enabled}
                  onChange={(e) => setSettingsState({ ...settingsState, wallet_enabled: e.target.checked })}
                />
                <span className="font-semibold text-slate-800">Enable Internal Student Wallet</span>
              </label>

              <label className="flex items-center gap-2 p-3 border border-slate-200 rounded-lg">
                <input
                  type="checkbox"
                  checked={settingsState.gst_enabled}
                  onChange={(e) => setSettingsState({ ...settingsState, gst_enabled: e.target.checked })}
                />
                <span className="font-semibold text-slate-800">Enable GST Calculation (Default: Off / 0%)</span>
              </label>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">GST Pricing Mode</label>
                <select
                  value={settingsState.gst_pricing_mode}
                  onChange={(e) =>
                    setSettingsState({
                      ...settingsState,
                      gst_pricing_mode: e.target.value as 'inclusive' | 'exclusive',
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="exclusive">Tax Exclusive (Added at Checkout)</option>
                  <option value="inclusive">Tax Inclusive (Extracted from MRP)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default GST Rate (%)</label>
                <input
                  type="number"
                  min={0}
                  max={28}
                  value={Math.round(settingsState.gst_default_rate_bps / 100)}
                  onChange={(e) =>
                    setSettingsState({
                      ...settingsState,
                      gst_default_rate_bps: Math.max(0, Math.min(28, Number(e.target.value) || 0)) * 100,
                    })
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Seller Legal Name</label>
                <input
                  value={settingsState.seller_legal_name}
                  onChange={(e) => setSettingsState({ ...settingsState, seller_legal_name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Seller State Code</label>
                <input
                  value={settingsState.seller_state_code}
                  onChange={(e) =>
                    setSettingsState({ ...settingsState, seller_state_code: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 font-mono uppercase border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Seller GSTIN (Optional)</label>
                <input
                  value={settingsState.seller_gstin}
                  onChange={(e) => setSettingsState({ ...settingsState, seller_gstin: e.target.value.toUpperCase() })}
                  placeholder="Configured after tax review"
                  className="w-full px-3 py-2 font-mono uppercase border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Referral Min Paid Order (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={Math.round(settingsState.referral_min_order_paise / 100)}
                  onChange={(e) =>
                    setSettingsState({
                      ...settingsState,
                      referral_min_order_paise: Math.max(0, Number(e.target.value) || 0) * 100,
                    })
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Referral Reward (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={Math.round(settingsState.referral_reward_paise / 100)}
                  onChange={(e) =>
                    setSettingsState({
                      ...settingsState,
                      referral_reward_paise: Math.max(0, Number(e.target.value) || 0) * 100,
                    })
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Refund Window (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={settingsState.refund_window_days}
                  onChange={(e) =>
                    setSettingsState({
                      ...settingsState,
                      refund_window_days: Math.max(1, Math.min(90, Number(e.target.value) || 7)),
                    })
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                API secrets are stored write-only on the server and are never exposed back to the browser. Leave secret inputs blank to keep existing keys unchanged.
              </p>
              <button
                type="submit"
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="px-5 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
              >
                Save Finance Configuration
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h4 className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Razorpay Webhook Audit Log ({data.webhookLogs.length})
              </h4>
              {data.webhookLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No webhook deliveries logged yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {data.webhookLogs.slice(0, 10).map((w) => (
                    <div key={w.id} className="py-2">
                      <p className="font-mono font-semibold text-slate-900">
                        {w.event_type} · {w.status}
                      </p>
                      <p className="text-slate-500 font-mono">
                        {w.gateway_event_id} · Sig: {w.signature_valid ? 'VALID' : 'INVALID'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h4 className="font-display text-sm font-bold text-slate-900">
                Reconciliation Checks ({data.reconciliationLogs.length})
              </h4>
              {data.reconciliationLogs.length === 0 ? (
                <p className="text-xs text-slate-500">Run a Check on any order in the Orders Ledger to log reconciliation.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {data.reconciliationLogs.slice(0, 10).map((r) => (
                    <div key={r.id} className="py-2">
                      <p className="font-mono font-semibold text-slate-900">
                        Order #{r.order_id} · Local: {r.local_status} / Gateway: {r.gateway_status}
                      </p>
                      <p className="text-slate-600">{r.resolution_note}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* 5. INSTRUCTOR PAYOUTS */}
      {subTab === 'payouts' && <AdminInstructorPayouts />}
    </div>
  );
}
