import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Layers,
  Lock,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { getCardPalette } from '../lib/catalogMedia';
import {
  calculateDiscountPercent,
  formatCouponRuleSummary,
  normalizeCouponCode,
  validateCouponCodeInput,
} from '../lib/couponUtils';
import { pickLocale } from '../lib/i18n';
import type {
  AuthUser,
  CartStatePayload,
  CourseBundleItem,
  Locale,
  MaterialBundleItem,
  MonetizedProductType,
  PaidMaterialStoreItem,
  PaymentPublicConfig,
  SubscriptionPlanItem,
} from '../types';
import { downloadAuthenticatedBlob } from './CourseCatalog';
import type { AppView } from './Navbar';

export function formatInrFromPaiseUi(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const neg = safe < 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  return `${neg ? '-' : ''}₹${formattedRupees}${rem === 0 ? '' : `.${String(rem).padStart(2, '0')}`}`;
}

export function productTypeLabel(type: string, locale: Locale): string {
  const map: Record<string, [string, string]> = {
    course: ['Video Course', 'वीडियो कोर्स'],
    test_series: ['Test Series', 'टेस्ट सीरीज़'],
    mock_test: ['Mock Test', 'मॉक टेस्ट'],
    pdf_material: ['Protected PDF', 'सुरक्षित PDF'],
    material_bundle: ['PDF Bundle', 'PDF बंडल'],
    subscription_plan: ['Prepaid Pass', 'प्रीपेड पास'],
    course_bundle: ['Course + Test Combo', 'कोर्स + टेस्ट कॉम्बो'],
  };
  const pair = map[type] || [type, type];
  return locale === 'hi' ? pair[1] : pair[0];
}

const INDIAN_STATES = [
  ['JH', 'Jharkhand (JH)'],
  ['DL', 'Delhi (DL)'],
  ['BR', 'Bihar (BR)'],
  ['UP', 'Uttar Pradesh (UP)'],
  ['MH', 'Maharashtra (MH)'],
  ['WB', 'West Bengal (WB)'],
  ['MP', 'Madhya Pradesh (MP)'],
  ['RJ', 'Rajasthan (RJ)'],
  ['KA', 'Karnataka (KA)'],
  ['TN', 'Tamil Nadu (TN)'],
  ['GJ', 'Gujarat (GJ)'],
  ['HR', 'Haryana (HR)'],
  ['OR', 'Odisha (OR)'],
  ['CG', 'Chhattisgarh (CG)'],
  ['UK', 'Uttarakhand (UK)'],
  ['PB', 'Punjab (PB)'],
];

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const existing = document.getElementById('razorpay-checkout-sdk');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.id = 'razorpay-checkout-sdk';
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

// ===========================================================================
// 1. STOREFRONT VIEW — PREPAID SUBSCRIPTION PLANS & PROTECTED PDF STORE
// ===========================================================================

interface StorefrontViewProps {
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}

export function StorefrontView({ locale, user, onNavigate }: StorefrontViewProps) {
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [materials, setMaterials] = useState<PaidMaterialStoreItem[]>([]);
  const [bundles, setBundles] = useState<MaterialBundleItem[]>([]);
  const [courseBundles, setCourseBundles] = useState<CourseBundleItem[]>([]);
  const [config, setConfig] = useState<PaymentPublicConfig | null>(null);
  const [cartCount, setCartCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadStore = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const [cfgRes, plansRes, matsRes, cbRes] = await Promise.all([
        apiRequest<PaymentPublicConfig>('/api/public/payment-config'),
        apiRequest<{ plans: SubscriptionPlanItem[] }>('/api/public/plans'),
        apiRequest<{ materials: PaidMaterialStoreItem[]; bundles: MaterialBundleItem[] }>('/api/public/store/materials'),
        apiRequest<{ bundles: CourseBundleItem[] }>('/api/public/store/bundles').catch(() => ({ bundles: [] })),
      ]);
      setConfig(cfgRes);
      setPlans(plansRes.plans || []);
      setMaterials(matsRes.materials || []);
      setBundles(matsRes.bundles || []);
      setCourseBundles(cbRes.bundles || []);

      if (user) {
        try {
          const cartRes = await apiRequest<CartStatePayload>('/api/cart');
          setCartCount(cartRes.itemsWithIds.length);
        } catch {
          setCartCount(0);
        }
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load Plans & Store.' });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadStore();
  }, [loadStore]);

  const handleAddToCart = async (
    productType: MonetizedProductType,
    productId: number,
    goCheckout = true
  ) => {
    setFeedback(null);
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    const key = `${productType}:${productId}`;
    setAddingKey(key);
    try {
      const updated = await apiRequest<CartStatePayload>('/api/cart/items', {
        method: 'POST',
        body: { product_type: productType, product_id: productId },
      });
      setCartCount(updated.itemsWithIds.length);
      if (goCheckout) {
        onNavigate({ type: 'checkout' });
      } else {
        setFeedback({
          type: 'ok',
          text: locale === 'hi' ? 'आइटम कार्ट में जोड़ा गया।' : 'Item added to your shopping cart.',
        });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not add item to cart.' });
    } finally {
      setAddingKey(null);
    }
  };

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-8">
      {/* Eye-catching Header Banner */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-[#b91c1c] via-[#1e3a8a] to-[#047857] text-white shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="px-6 py-5 sm:px-8 sm:py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0 backdrop-blur-xs">
              <ShoppingCart className="w-6 h-6 text-amber-200" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
                {locale === 'hi'
                  ? 'सुरक्षित रेज़रपे भुगतान · ₹ भारतीय रुपया · प्रीपेड प्लान एवं PDF स्टोर'
                  : 'Razorpay Verified Checkout · INR (₹) · Prepaid Exam Passes & Protected PDFs'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white text-balance">
                {locale === 'hi'
                  ? 'प्रीपेड एग्जाम पास और सुरक्षित PDF अध्ययन स्टोर'
                  : 'Prepaid Exam Passes & Protected Study Material Store'}
              </h1>
              <p className="text-sm text-blue-100 leading-relaxed no-justify">
                {locale === 'hi'
                  ? 'बिना किसी ऑटो-डेबिट के पारदर्शी प्रीपेड सदस्यताएं। सत्यापित भुगतान के तुरंत बाद सभी वीडियो कोर्स, CBT टेस्ट सीरीज़ और सुरक्षित PDF अनलॉक हो जाते हैं।'
                  : 'Transparent prepaid validity plans with manual renewal and zero hidden auto-debit. Unlock paid video batches, CBT test series, and downloadable exam handbooks immediately upon server-verified payment.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(user ? { type: 'checkout' } : { type: 'auth', mode: 'login' })}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 bg-white rounded-lg hover:bg-amber-50 transition-colors cursor-pointer shadow-xs"
            >
              <ShoppingCart className="w-4 h-4 text-blue-700" aria-hidden="true" />
              {locale === 'hi' ? 'कार्ट व चेकआउट' : 'Cart & Checkout'}
              {cartCount > 0 && (
                <span className="font-mono tabular-nums bg-blue-700 text-white px-2 py-0.5 rounded text-xs">{cartCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'courses' })}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-white/15 border border-white/30 rounded-lg hover:bg-white/25 transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-amber-200" aria-hidden="true" />
              {locale === 'hi' ? 'कोर्स देखें' : 'Browse Courses'}
            </button>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Section 1: Prepaid Subscription Plans */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              {locale === 'hi' ? 'प्रीपेड सब्सक्रिप्शन पास (मैनुअल नवीनीकरण)' : 'Prepaid Exam Passes (Manual Renewal)'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {locale === 'hi'
                ? 'कूपन कोड TAIYARI15 (15% छूट) या FIRST100 (₹100 छूट) चेकआउट पर लागू करें।'
                : 'Apply dynamic coupons like TAIYARI15 (15% off) or FIRST100 (₹100 off first paid order) at checkout.'}
            </p>
          </div>
          {config && (
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {config.tax.gstEnabled
                ? `GST (${(config.tax.defaultGstRateBps / 100).toFixed(0)}% ${config.tax.pricingMode})`
                : locale === 'hi'
                ? '0% GST लागू (प्रशासक द्वारा कर मॉड्यूल बंद)'
                : '0% GST applied (tax disabled until configured)'}
            </p>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {plans.map((plan, idx) => {
              const hasDisc = plan.discount_price_paise > 0 && plan.discount_price_paise < plan.price_paise;
              const effective = hasDisc ? plan.discount_price_paise : plan.price_paise;
              const isBusy = addingKey === `subscription_plan:${plan.id}`;
              const tone = getCardPalette(undefined, idx);
              return (
                <article
                  key={plan.id}
                  className={`${tone.cardSurface} rounded-xl overflow-hidden flex flex-col justify-between border shadow-sm hover:shadow-md transition-all ${
                    plan.is_featured ? 'ring-2 ring-blue-500/30' : ''
                  }`}
                >
                  <div>
                    <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                    <div className="p-6 space-y-4">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={`font-mono uppercase font-bold ${tone.bodyLabel}`}>
                          {plan.duration_days} {locale === 'hi' ? 'दिन वैधता' : 'Days Validity'}
                        </span>
                        {plan.is_featured === 1 && (
                          <span className="font-bold text-red-700">
                            {locale === 'hi' ? 'सबसे लोकप्रिय' : 'Recommended'}
                          </span>
                        )}
                      </div>

                      <div>
                        <h3 className="font-display text-xl font-bold text-slate-900">
                          {pickLocale(locale, plan.name_en, plan.name_hi)}
                        </h3>
                        <p className="text-sm text-slate-700 mt-1.5 leading-relaxed">
                          {pickLocale(locale, plan.description_en, plan.description_hi)}
                        </p>
                      </div>

                      <div className="flex items-baseline gap-2.5 font-mono tabular-nums pt-1">
                        <span className="font-display text-3xl font-bold text-slate-900">
                          {formatInrFromPaiseUi(effective)}
                        </span>
                        {hasDisc && (
                          <span className="text-sm text-slate-500 line-through">
                            {formatInrFromPaiseUi(plan.price_paise)}
                          </span>
                        )}
                      </div>

                      <ul className={`space-y-2 pt-3 border-t ${tone.divider} text-xs text-slate-700`}>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            {plan.includes_all_test_series
                              ? locale === 'hi'
                                ? 'सभी सशुल्क और निःशुल्क CBT टेस्ट सीरीज़'
                                : 'All Paid & Free CBT Test Series'
                              : locale === 'hi'
                              ? 'चयनित मॉक टेस्ट प्रवेश'
                              : 'Selected Mock Tests'}
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              plan.includes_all_courses ? 'text-emerald-600' : 'text-slate-300'
                            }`}
                          />
                          <span className={plan.includes_all_courses ? '' : 'text-slate-400'}>
                            {locale === 'hi' ? 'सभी सशुल्क वीडियो कोर्स बैच' : 'All Paid Video Course Batches'}
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              plan.includes_all_pdfs ? 'text-emerald-600' : 'text-slate-300'
                            }`}
                          />
                          <span className={plan.includes_all_pdfs ? '' : 'text-slate-400'}>
                            {locale === 'hi' ? 'सभी सुरक्षित PDF नोट्स डाउनलोड' : 'All Protected PDF Notes Downloads'}
                          </span>
                        </li>
                        {plan.attempt_limit_bonus > 0 && (
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                            <span className="font-mono tabular-nums">
                              +{plan.attempt_limit_bonus}{' '}
                              {locale === 'hi' ? 'अतिरिक्त CBT प्रयास' : 'Bonus CBT Re-attempts'}
                            </span>
                          </li>
                        )}
                        <li className="flex items-center gap-2 text-slate-600">
                          <ShieldCheck className={`w-4 h-4 ${tone.bodyIcon} shrink-0`} />
                          <span>
                            {locale === 'hi'
                              ? 'प्रीपेड अवधि · कोई ऑटो-रिन्यूअल चार्ज नहीं'
                              : 'Prepaid validity · Manual renewal only'}
                          </span>
                        </li>
                      </ul>
                    </div>
                  </div>

                  <div className={`px-6 py-4 ${tone.footerBg} border-t`}>
                    {plan.is_active_for_user ? (
                      <button
                        type="button"
                        onClick={() => handleAddToCart('subscription_plan', plan.id, true)}
                        disabled={isBusy}
                        className="w-full py-2.5 px-4 text-sm font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg cursor-pointer"
                      >
                        {locale === 'hi' ? 'सक्रिय पास — अवधि बढ़ाएं' : 'Active Pass — Extend Validity'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAddToCart('subscription_plan', plan.id, true)}
                        className={`w-full py-2.5 px-4 text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60 shadow-xs ${tone.ctaButton}`}
                      >
                        {isBusy
                          ? locale === 'hi'
                            ? 'जोड़ा जा रहा है...'
                            : 'Adding...'
                          : locale === 'hi'
                          ? 'पास चुनें और चेकआउट करें'
                          : 'Select Pass & Checkout'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 1B: Course + Test Series Combo Bundles */}
      {courseBundles.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              {locale === 'hi' ? 'कोर्स + टेस्ट सीरीज़ कॉम्बो बंडल' : 'Course + Test Series Combo Bundles'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {locale === 'hi'
                ? 'एक साथ वीडियो कोर्स और CBT टेस्ट सीरीज़ लेकर विशेष बचत पाएं।'
                : 'Bundle video courses with full CBT test series for instant verified access at discounted combo pricing.'}
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {courseBundles.map((cb, idx) => {
              const hasDisc = cb.discount_price_paise > 0 && cb.discount_price_paise < cb.price_paise;
              const effective = hasDisc ? cb.discount_price_paise : cb.price_paise;
              const indivPaise = Math.round((cb.individual_total_inr || 0) * 100);
              const savingsPaise = indivPaise > effective ? indivPaise - effective : 0;
              const isBusy = addingKey === `course_bundle:${cb.id}`;
              const tone = getCardPalette(cb.slug, idx);
              return (
                <article
                  key={cb.id}
                  className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md transition-all`}
                >
                  <div>
                    <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                    <div className="p-6 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className={`font-bold ${tone.bodyLabel}`}>
                          {locale === 'hi' ? 'कोर्स + टेस्ट कॉम्बो' : 'Video + CBT Combo'} · {cb.validity_days}d
                        </span>
                        {savingsPaise > 0 && (
                          <span className="font-mono font-bold text-emerald-700">
                            {locale === 'hi' ? 'बचत ' : 'Save '}
                            {formatInrFromPaiseUi(savingsPaise)}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-xl font-bold text-slate-900">
                        {pickLocale(locale, cb.title_en, cb.title_hi)}
                      </h3>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {pickLocale(locale, cb.description_en, cb.description_hi)}
                      </p>

                      {(cb.courses && cb.courses.length > 0) || (cb.testSeries && cb.testSeries.length > 0) ? (
                        <ul className={`pt-3 border-t ${tone.divider} space-y-1.5 text-xs text-slate-700`}>
                          {(cb.courses || []).map((c) => (
                            <li key={`c-${c.course_id}`} className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onNavigate({ type: 'course-detail', slug: c.slug })}
                                className="inline-flex items-center gap-1.5 font-medium text-blue-800 hover:underline cursor-pointer text-left"
                              >
                                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                                {pickLocale(locale, c.title_en, c.title_hi)}
                              </button>
                              <span className="font-mono text-slate-500 shrink-0">
                                ₹{c.discount_price_inr > 0 ? c.discount_price_inr : c.price_inr}
                              </span>
                            </li>
                          ))}
                          {(cb.testSeries || []).map((ts) => (
                            <li key={`ts-${ts.test_series_id}`} className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onNavigate({ type: 'test-series-detail', slug: ts.slug })}
                                className="inline-flex items-center gap-1.5 font-medium text-emerald-800 hover:underline cursor-pointer text-left"
                              >
                                <Layers className="w-3.5 h-3.5 shrink-0" />
                                {pickLocale(locale, ts.title_en, ts.title_hi)}
                              </button>
                              <span className="font-mono text-slate-500 shrink-0">
                                ₹{ts.discount_price_inr > 0 ? ts.discount_price_inr : ts.price_inr}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                  <div className={`px-6 py-4 ${tone.footerBg} border-t flex flex-wrap items-center justify-between gap-3`}>
                    <div className="flex items-baseline gap-2 font-mono tabular-nums">
                      <span className="font-display text-2xl font-bold text-slate-900">
                        {formatInrFromPaiseUi(effective)}
                      </span>
                      {(hasDisc || indivPaise > effective) && (
                        <span className="text-xs text-slate-500 line-through">
                          {formatInrFromPaiseUi(Math.max(cb.price_paise, indivPaise))}
                        </span>
                      )}
                    </div>
                    {cb.has_access ? (
                      <span className="text-xs font-bold text-emerald-800 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        {locale === 'hi' ? 'अनलॉक्ड कॉम्बो' : 'Owned & Active'}
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAddToCart('course_bundle', cb.id, false)}
                          className="px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          {locale === 'hi' ? 'कार्ट में जोड़ें' : 'Add to Cart'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAddToCart('course_bundle', cb.id, true)}
                          className={`px-4 py-2 text-xs font-semibold ${tone.ctaButton} rounded-lg cursor-pointer shadow-xs`}
                        >
                          {isBusy ? '...' : locale === 'hi' ? 'कॉम्बो खरीदें' : 'Buy Combo'}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 2: Protected Study Material Bundles */}
      {bundles.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-bold text-slate-900">
            {locale === 'hi' ? 'सुरक्षित PDF स्टडी बंडल' : 'Protected Study Material Bundles'}
          </h2>
          <div className="grid grid-cols-1 gap-5">
            {bundles.map((bundle) => {
              const hasDisc = bundle.discount_price_paise > 0 && bundle.discount_price_paise < bundle.price_paise;
              const effective = hasDisc ? bundle.discount_price_paise : bundle.price_paise;
              const isBusy = addingKey === `material_bundle:${bundle.id}`;
              return (
                <article
                  key={bundle.id}
                  className="bg-slate-950 text-white rounded-xl overflow-hidden border border-slate-800"
                >
                  <div className="rgb-accent-bar" aria-hidden="true" />
                  <div className="p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="space-y-2.5 max-w-2xl">
                      <p className="text-xs font-mono text-emerald-400 font-semibold flex items-center gap-1.5">
                        <Layers className="w-4 h-4" />
                        {bundle.items.length} {locale === 'hi' ? 'सुरक्षित PDF शामिल' : 'Protected PDFs Included'} ·{' '}
                        {bundle.max_downloads_per_pdf} {locale === 'hi' ? 'डाउनलोड / फ़ाइल' : 'downloads per PDF'} ·{' '}
                        {bundle.validity_days}d
                      </p>
                      <h3 className="font-display text-xl font-bold">
                        {pickLocale(locale, bundle.title_en, bundle.title_hi)}
                      </h3>
                      <p className="text-sm text-slate-300 leading-relaxed">
                        {pickLocale(locale, bundle.description_en, bundle.description_hi)}
                      </p>
                      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-300 pt-1">
                        {bundle.items.map((bi) => (
                          <li key={bi.material_id} className="inline-flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-blue-400" />
                            {pickLocale(locale, bi.title_en, bi.title_hi)}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="font-display text-2xl font-bold text-white">
                          {formatInrFromPaiseUi(effective)}
                        </span>
                        {hasDisc && (
                          <span className="text-xs text-slate-400 line-through">
                            {formatInrFromPaiseUi(bundle.price_paise)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAddToCart('material_bundle', bundle.id, true)}
                        className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isBusy ? 'Adding...' : locale === 'hi' ? 'बंडल खरीदें' : 'Buy Bundle Now'}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 3: Individual Protected PDF Handbooks */}
      <section className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            {locale === 'hi' ? 'व्यक्तिगत परीक्षा-उपयोगी PDF पुस्तिकाएं' : 'Standalone Protected PDF Handbooks'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {locale === 'hi'
              ? 'निजी वॉल्ट से प्रमाणित डाउनलोड। खरीद के बिना सीधी फ़ाइल पहुँच अवरुद्ध रहती है।'
              : 'Served from private authenticated storage outside public directories. Direct unauthorized download URLs are strictly blocked.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {materials.map((m, idx) => {
            const hasDisc = m.discount_price_paise > 0 && m.discount_price_paise < m.price_paise;
            const effective = hasDisc ? m.discount_price_paise : m.price_paise;
            const isBusy = addingKey === `pdf_material:${m.id}`;
            const tone = getCardPalette(m.subject_name || m.title_en, idx);
            return (
              <article
                key={m.id}
                className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md transition-all`}
              >
                <div>
                  <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                  <div className="p-6 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-bold ${tone.bodyLabel}`}>{m.subject_name}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        PDF · {Math.max(1, Math.round(m.file_size_bytes / 1024))} KB · {m.max_downloads} downloads
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      {pickLocale(locale, m.title_en, m.title_hi)}
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {pickLocale(locale, m.description_en, m.description_hi)}
                    </p>
                  </div>
                </div>

                <div className={`px-6 py-4 ${tone.footerBg} border-t flex flex-wrap items-center justify-between gap-4`}>
                  <div className="flex items-baseline gap-2 font-mono tabular-nums">
                    <span className="font-display text-xl font-bold text-slate-900">
                      {formatInrFromPaiseUi(effective)}
                    </span>
                    {hasDisc && (
                      <span className="text-xs text-slate-500 line-through">
                        {formatInrFromPaiseUi(m.price_paise)}
                      </span>
                    )}
                  </div>

                  {m.has_access ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await downloadAuthenticatedBlob(`/api/materials/${m.id}/download`, m.file_name);
                        } catch (e) {
                          setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Download failed.' });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      {locale === 'hi' ? 'सुरक्षित PDF डाउनलोड करें' : 'Download Unlocked PDF'}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAddToCart('pdf_material', m.id, false)}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        {locale === 'hi' ? 'कार्ट में जोड़ें' : 'Add to Cart'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAddToCart('pdf_material', m.id, true)}
                        className={`px-4 py-2 text-xs font-semibold ${tone.ctaButton} rounded-lg cursor-pointer shadow-xs`}
                      >
                        {locale === 'hi' ? 'खरीदें' : 'Buy PDF'}
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
      </div>
    </main>
  );
}

// ===========================================================================
// 2. UNIFIED SHOPPING CART & RAZORPAY / SERVER-SIGNED TEST CHECKOUT
// ===========================================================================

interface CartCheckoutViewProps {
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}

export function CartCheckoutView({ locale, user, onNavigate }: CartCheckoutViewProps) {
  const [cart, setCart] = useState<CartStatePayload | null>(null);
  const [config, setConfig] = useState<PaymentPublicConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Coupon & Billing fields
  const [couponInput, setCouponInput] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponNotice, setCouponNotice] = useState<string | null>(null);
  const [billingName, setBillingName] = useState(user?.name || '');
  const [billingAddress, setBillingAddress] = useState('');
  const [billingState, setBillingState] = useState('JH');
  const [billingPin, setBillingPin] = useState('');
  const [billingGstin, setBillingGstin] = useState('');
  const [walletInrInput, setWalletInrInput] = useState('');

  // Pending Test-Mode Simulator Modal
  const [pendingSimOrder, setPendingSimOrder] = useState<{
    orderNumber: string;
    gatewayOrderId: string;
    amountPaise: number;
  } | null>(null);

  // Completed Verified Receipt
  const [receipt, setReceipt] = useState<{
    orderNumber: string;
    invoiceNumber: string;
    gatewayPaymentId?: string;
    amountPaise: number;
  } | null>(null);

  const loadCart = useCallback(
    async (stateCode?: string, walletPaise?: number) => {
      if (!user) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (stateCode || billingState) params.set('billing_state', stateCode || billingState);
        if (walletPaise && walletPaise > 0) params.set('wallet_paise', String(walletPaise));
        const [cartRes, cfgRes] = await Promise.all([
          apiRequest<CartStatePayload>(`/api/cart?${params.toString()}`),
          apiRequest<PaymentPublicConfig>('/api/public/payment-config'),
        ]);
        setCart(cartRes);
        setConfig(cfgRes);
        if (cartRes.couponCode) setCouponInput(cartRes.couponCode);
      } catch (err) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load cart.' });
      } finally {
        setLoading(false);
      }
    },
    [user, billingState]
  );

  useEffect(() => {
    loadCart();
  }, [loadCart]);

  const walletRequestedPaise = Math.max(0, Math.round((Number(walletInrInput) || 0) * 100));

  const handleUpdateQty = async (cartItemId: number, nextQty: number) => {
    setFeedback(null);
    setCouponError(null);
    try {
      const updated = await apiRequest<CartStatePayload>(`/api/cart/items/${cartItemId}`, {
        method: 'PATCH',
        body: {
          quantity: nextQty,
          billing_state: billingState,
          wallet_paise: cart?.walletEnabled ? walletRequestedPaise : 0,
        },
      });
      setCart(updated);
      if (updated.summary.coupon_error) {
        setCouponError(updated.summary.coupon_error);
        setCouponNotice(null);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not update quantity.' });
    }
  };

  const handleRemoveItem = async (cartItemId: number) => {
    setFeedback(null);
    setCouponError(null);
    try {
      const params = new URLSearchParams();
      if (billingState) params.set('billing_state', billingState);
      if (cart?.walletEnabled && walletRequestedPaise > 0) params.set('wallet_paise', String(walletRequestedPaise));
      const query = params.toString() ? `?${params.toString()}` : '';
      const updated = await apiRequest<CartStatePayload>(`/api/cart/items/${cartItemId}${query}`, {
        method: 'DELETE',
      });
      setCart(updated);
      if (updated.summary.coupon_error) {
        setCouponError(updated.summary.coupon_error);
        setCouponNotice(null);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not remove item.' });
    }
  };

  const applyCouponCode = async (rawCode: string) => {
    setFeedback(null);
    setCouponError(null);
    setCouponNotice(null);

    const check = validateCouponCodeInput(rawCode, locale, cart?.summary.applied_coupon_code);
    if (!check.valid) {
      setCouponError(
        check.error || (locale === 'hi' ? 'कृपया मान्य कूपन कोड दर्ज करें।' : 'Please enter a valid coupon code.')
      );
      return;
    }

    setCouponInput(check.normalized);
    setCouponBusy(true);
    try {
      const updated = await apiRequest<CartStatePayload>('/api/cart/coupon', {
        method: 'POST',
        body: {
          code: check.normalized,
          billing_state: billingState,
          wallet_paise: cart?.walletEnabled ? walletRequestedPaise : 0,
        },
      });
      setCart(updated);
      const appliedCode = updated.summary.applied_coupon_code;
      const savedFormatted = formatInrFromPaiseUi(updated.summary.discount_paise);
      if (appliedCode) {
        setCouponInput(appliedCode);
        setCouponNotice(
          locale === 'hi'
            ? `कूपन ${appliedCode} लागू किया गया — आपकी बचत ${savedFormatted}!`
            : `Coupon ${appliedCode} applied — you save ${savedFormatted}!`
        );
      }
    } catch (err) {
      // Server preserves any previously applied valid coupon; show inline validation error cleanly
      setCouponError(
        err instanceof Error
          ? err.message
          : locale === 'hi'
          ? 'यह कूपन कोड अमान्य या इस कार्ट के लिए पात्र नहीं है।'
          : 'This coupon code is invalid or not eligible for your cart.'
      );
    } finally {
      setCouponBusy(false);
    }
  };

  const handleApplyCoupon = async (e: FormEvent) => {
    e.preventDefault();
    await applyCouponCode(couponInput);
  };

  const handleClearCoupon = async () => {
    setFeedback(null);
    setCouponError(null);
    setCouponNotice(null);
    setCouponBusy(true);
    try {
      const updated = await apiRequest<CartStatePayload>('/api/cart/coupon', {
        method: 'POST',
        body: {
          code: '',
          billing_state: billingState,
          wallet_paise: cart?.walletEnabled ? walletRequestedPaise : 0,
        },
      });
      setCart(updated);
      setCouponInput('');
      setCouponNotice(
        locale === 'hi' ? 'कूपन हटाया गया और मूल कुल पुनः गणना की गई।' : 'Coupon removed and cart totals recalculated.'
      );
    } catch (err) {
      setCouponError(err instanceof Error ? err.message : 'Unable to remove coupon right now.');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleStartCheckout = async (e: FormEvent) => {
    e.preventDefault();
    if (!cart || cart.itemsWithIds.length === 0) return;
    setFeedback(null);
    setBusy(true);
    try {
      const idempotencyKey = `TD-${user?.id || 0}-${Date.now()}`;
      const res = await apiRequest<{
        instantSettled?: boolean;
        orderNumber?: string;
        invoiceNumber?: string;
        order?: { id: number; order_number: string; final_paise: number };
        razorpay?: {
          keyId: string;
          orderId: string;
          amountPaise: number;
          currency: string;
          mode: 'test' | 'live';
          simulatorMode: boolean;
          prefill: { name: string; email: string };
        };
      }>('/api/checkout/create-order', {
        method: 'POST',
        body: {
          billing_name: billingName.trim() || user?.name || '',
          billing_address: billingAddress.trim(),
          billing_state: billingState,
          billing_pin: billingPin.trim(),
          billing_gstin: billingGstin.trim().toUpperCase(),
          wallet_requested_paise: cart.walletEnabled ? walletRequestedPaise : 0,
          idempotency_key: idempotencyKey,
        },
      });

      if (res.instantSettled && res.orderNumber && res.invoiceNumber) {
        setReceipt({
          orderNumber: res.orderNumber,
          invoiceNumber: res.invoiceNumber,
          amountPaise: 0,
        });
        await loadCart();
        return;
      }

      if (!res.order || !res.razorpay) {
        throw new Error('Unexpected checkout response from server.');
      }

      // Real Razorpay Standard Checkout when keys are configured
      if (!res.razorpay.simulatorMode) {
        const loaded = await loadRazorpayCheckoutScript();
        if (!loaded || !window.Razorpay) {
          throw new Error('Could not load Razorpay Checkout script. Please check your internet connection.');
        }
        const rzp = new window.Razorpay({
          key: res.razorpay.keyId,
          amount: res.razorpay.amountPaise,
          currency: res.razorpay.currency,
          name: 'TaiyariDesk',
          description: `Order ${res.order.order_number}`,
          order_id: res.razorpay.orderId,
          prefill: res.razorpay.prefill,
          theme: { color: '#1d4ed8' },
          handler: async (rzpRes: RazorpayCheckoutResponse) => {
            try {
              const verified = await apiRequest<{
                verified: boolean;
                orderNumber: string;
                invoiceNumber: string;
              }>('/api/checkout/verify-payment', {
                method: 'POST',
                body: {
                  razorpay_order_id: rzpRes.razorpay_order_id,
                  razorpay_payment_id: rzpRes.razorpay_payment_id,
                  razorpay_signature: rzpRes.razorpay_signature,
                  amount_paise: res.razorpay!.amountPaise,
                },
              });
              setReceipt({
                orderNumber: verified.orderNumber,
                invoiceNumber: verified.invoiceNumber,
                gatewayPaymentId: rzpRes.razorpay_payment_id,
                amountPaise: res.razorpay!.amountPaise,
              });
              await loadCart();
            } catch (verifyErr) {
              setFeedback({
                type: 'err',
                text: verifyErr instanceof Error ? verifyErr.message : 'Payment signature verification failed.',
              });
            }
          },
          modal: {
            ondismiss: async () => {
              await apiRequest('/api/checkout/mark-failed', {
                method: 'POST',
                body: { gateway_order_id: res.razorpay!.orderId, status: 'cancelled' },
              }).catch(() => {});
              setFeedback({
                type: 'err',
                text:
                  locale === 'hi'
                    ? 'चेकआउट रद्द कर दिया गया। कोई शुल्क नहीं काटा गया।'
                    : 'Checkout cancelled before completion. No entitlements were granted.',
              });
            },
          },
        });
        rzp.open();
        return;
      }

      // Server-Signed Test-Mode Simulator (keys unset in test mode)
      setPendingSimOrder({
        orderNumber: res.order.order_number,
        gatewayOrderId: res.razorpay.orderId,
        amountPaise: res.razorpay.amountPaise,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to initiate checkout.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestSimulatorAction = async (
    outcome: 'success' | 'failed' | 'cancelled',
    method: 'upi' | 'card' = 'upi'
  ) => {
    if (!pendingSimOrder) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (outcome === 'cancelled') {
        await apiRequest('/api/checkout/mark-failed', {
          method: 'POST',
          body: {
            gateway_order_id: pendingSimOrder.gatewayOrderId,
            status: 'cancelled',
            reason: 'Cancelled by student inside test checkout',
          },
        });
        setPendingSimOrder(null);
        setFeedback({
          type: 'err',
          text:
            locale === 'hi'
              ? 'चेकआउट रद्द किया गया। आप पुनः प्रयास कर सकते हैं।'
              : 'Checkout cancelled. Order marked cancelled and zero entitlements were granted.',
        });
        return;
      }

      const simRes = await apiRequest<{
        verified?: boolean;
        status?: string;
        orderNumber?: string;
        invoiceNumber?: string;
        gatewayPaymentId?: string;
      }>('/api/checkout/test-simulate', {
        method: 'POST',
        body: {
          gateway_order_id: pendingSimOrder.gatewayOrderId,
          outcome,
          method,
        },
      });

      const amt = pendingSimOrder.amountPaise;
      setPendingSimOrder(null);

      if (simRes.verified && simRes.orderNumber && simRes.invoiceNumber) {
        setReceipt({
          orderNumber: simRes.orderNumber,
          invoiceNumber: simRes.invoiceNumber,
          gatewayPaymentId: simRes.gatewayPaymentId,
          amountPaise: amt,
        });
        await loadCart();
      } else {
        setFeedback({
          type: 'err',
          text:
            locale === 'hi'
              ? 'टेस्ट भुगतान असफल रहा। कोई कोर्स/टेस्ट अनलॉक नहीं किया गया।'
              : 'Simulated payment failed at gateway. Order marked failed and no entitlements were granted.',
        });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Simulator action failed.' });
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <ShoppingCart className="w-10 h-10 text-blue-700 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-slate-900">
          {locale === 'hi' ? 'चेकआउट के लिए साइन इन करें' : 'Sign In to Access Your Cart & Checkout'}
        </h1>
        <p className="text-sm text-slate-600">
          {locale === 'hi'
            ? 'आपके खरीदे गए कोर्स, टेस्ट सीरीज़, PDF और चालान सीधे आपके छात्र खाते से जुड़े होते हैं।'
            : 'Purchased courses, test series, protected PDFs, and tax invoices are tied securely to your student account.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate({ type: 'auth', mode: 'login' })}
          style={{ backgroundColor: 'var(--brand-primary)' }}
          className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
        >
          {locale === 'hi' ? 'छात्र लॉगिन / पंजीकरण' : 'Sign In or Register'}
        </button>
      </main>
    );
  }

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-6">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-[#1d4ed8] via-[#1e3a8a] to-[#047857] text-white shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="px-6 py-5 sm:px-8 sm:py-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
              <ShoppingCart className="w-6 h-6 text-amber-200" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
                {locale === 'hi' ? 'सुरक्षित भुगतान एवं कूपन छूट' : 'Verified Payment & Coupon Checkout'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
                {locale === 'hi' ? 'शॉपिंग कार्ट और सुरक्षित चेकआउट' : 'Shopping Cart & Verified Checkout'}
              </h1>
            </div>
          </div>
          {config && (
            <div className="text-xs font-mono text-white bg-white/15 border border-white/25 rounded-lg px-3.5 py-2">
              Razorpay · {config.gateway.mode.toUpperCase()} MODE
              {config.gateway.simulatorAvailable && !config.gateway.hasRealKeys ? ' (Server Simulator)' : ''}
            </div>
          )}
        </div>
      </section>

      {feedback && (
        <div
          role="alert"
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Post-Order Verified Receipt Banner */}
      {receipt && (
        <section className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-mono font-bold uppercase text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {locale === 'hi' ? 'भुगतान सर्वर द्वारा सत्यापित' : 'Payment Verified & Entitlements Unlocked'}
              </p>
              <h2 className="font-display text-2xl font-bold text-emerald-950">
                {locale === 'hi' ? 'आपका ऑर्डर सफलतापूर्वक पूर्ण हो गया!' : 'Order Confirmed & Access Activated'}
              </h2>
              <p className="text-sm text-emerald-900 font-mono tabular-nums">
                Order: {receipt.orderNumber} · Invoice: {receipt.invoiceNumber} · Paid:{' '}
                {formatInrFromPaiseUi(receipt.amountPaise)}
                {receipt.gatewayPaymentId ? ` · Ref: ${receipt.gatewayPaymentId}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await downloadAuthenticatedBlob(
                    `/api/student/invoices/${encodeURIComponent(receipt.invoiceNumber)}/pdf`,
                    `${receipt.invoiceNumber}.pdf`
                  );
                } catch (e) {
                  setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Unable to download invoice.' });
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {locale === 'hi' ? 'PDF चालान डाउनलोड करें' : 'Download PDF Invoice'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-emerald-200/80">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'student' })}
              className="px-4 py-2 text-xs font-semibold text-emerald-950 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100/50 cursor-pointer"
            >
              {locale === 'hi' ? 'छात्र पोर्टल और ऑर्डर खोलें' : 'Open Student Dashboard & Billing'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'courses' })}
              className="px-4 py-2 text-xs font-semibold text-emerald-950 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100/50 cursor-pointer"
            >
              {locale === 'hi' ? 'कोर्स शुरू करें' : 'Go to My Courses'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'test-series' })}
              className="px-4 py-2 text-xs font-semibold text-emerald-950 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100/50 cursor-pointer"
            >
              {locale === 'hi' ? 'अनलॉक CBT मॉक दें' : 'Launch Unlocked CBT Tests'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'store' })}
              className="px-4 py-2 text-xs font-semibold text-emerald-950 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100/50 cursor-pointer"
            >
              {locale === 'hi' ? 'अन्य प्लान व PDF देखें' : 'Browse More Plans & PDFs'}
            </button>
          </div>
        </section>
      )}

      {loading ? (
        <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />
      ) : !cart || cart.itemsWithIds.length === 0 ? (
        receipt ? null : (
          <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
            <ShoppingCart className="w-9 h-9 text-slate-400 mx-auto" />
            <h2 className="font-display text-xl font-bold text-slate-900">
              {locale === 'hi' ? 'आपका कार्ट खाली है' : 'Your Shopping Cart Is Empty'}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {locale === 'hi'
                ? 'प्रीपेड एग्जाम पास, सशुल्क वीडियो बैच, CBT टेस्ट सीरीज़ या सुरक्षित PDF नोट्स जोड़ें।'
                : 'Add a Prepaid Exam Pass, paid video batch, RRB NTPC CBT test series, or protected PDF handbook to begin checkout.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate({ type: 'store' })}
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="px-4 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
              >
                {locale === 'hi' ? 'प्लान व PDF स्टोर देखें' : 'Browse Plans & PDF Store'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'courses' })}
                className="px-4 py-2.5 text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {locale === 'hi' ? 'कोर्स कैटलॉग' : 'Explore Courses'}
              </button>
            </div>
          </section>
        )
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Cart Items, Coupon & Billing Form */}
          <div className="lg:col-span-8 space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {locale === 'hi' ? 'कार्ट में चयनित उत्पाद' : 'Selected Items'} ({cart.itemsWithIds.length})
              </h2>
              <div className="divide-y divide-slate-100">
                {cart.itemsWithIds.map((it) => (
                  <div
                    key={`${it.product_type}-${it.product_id}`}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-semibold text-blue-700">
                        {productTypeLabel(it.product_type, locale)}
                        {it.validity_days ? ` · ${it.validity_days} days validity` : ''}
                      </p>
                      <h3 className="font-semibold text-sm sm:text-base text-slate-900">
                        {pickLocale(locale, it.title_en, it.title_hi)}
                      </h3>
                      {it.discount_paise > 0 && (
                        <p className="text-xs text-emerald-700 font-mono tabular-nums">
                          Coupon Discount: -{formatInrFromPaiseUi(it.discount_paise)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      {it.product_type === 'material_bundle' && it.cart_item_id && (
                        <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden text-xs font-mono">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => handleUpdateQty(it.cart_item_id!, Math.max(1, it.quantity - 1))}
                            className="px-2.5 py-1 hover:bg-slate-100 cursor-pointer"
                          >
                            -
                          </button>
                          <span className="px-2.5 py-1 font-semibold">{it.quantity}</span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => handleUpdateQty(it.cart_item_id!, Math.min(5, it.quantity + 1))}
                            className="px-2.5 py-1 hover:bg-slate-100 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      )}

                      <div className="text-right font-mono tabular-nums">
                        <p className="text-sm font-bold text-slate-900">{formatInrFromPaiseUi(it.final_paise)}</p>
                        {it.discount_paise > 0 && (
                          <p className="text-xs text-slate-400 line-through">
                            {formatInrFromPaiseUi(it.original_paise)}
                          </p>
                        )}
                      </div>

                      {it.cart_item_id && (
                        <button
                          type="button"
                          aria-label={`Remove ${it.title_en}`}
                          onClick={() => handleRemoveItem(it.cart_item_id!)}
                          className="p-2 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Coupon Code Validation & Discount Application */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <Tag className="w-4 h-4 text-blue-700" />
                  {locale === 'hi' ? 'प्रोमो / कूपन कोड लागू करें' : 'Apply Promo or Referral Coupon'}
                </h2>
                {cart.summary.applied_coupon_code && cart.summary.discount_paise > 0 && (
                  <span className="text-xs font-mono font-semibold text-emerald-700">
                    {locale === 'hi' ? 'बचत' : 'Saving'}{' '}
                    {formatInrFromPaiseUi(cart.summary.discount_paise)} (
                    {calculateDiscountPercent(cart.summary.original_paise, cart.summary.discount_paise)}%)
                  </span>
                )}
              </div>

              {cart.summary.applied_coupon_code && cart.summary.discount_paise > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-emerald-950">
                        <span className="font-mono">{cart.summary.applied_coupon_code}</span>{' '}
                        {locale === 'hi' ? 'सफलतापूर्वक लागू' : 'applied to your cart'}
                      </p>
                      <p className="text-xs text-emerald-800 font-mono tabular-nums mt-0.5">
                        {locale === 'hi'
                          ? `छूट: -${formatInrFromPaiseUi(cart.summary.discount_paise)} (${calculateDiscountPercent(
                              cart.summary.original_paise,
                              cart.summary.discount_paise
                            )}% बचत)`
                          : `Discount: -${formatInrFromPaiseUi(cart.summary.discount_paise)} (${calculateDiscountPercent(
                              cart.summary.original_paise,
                              cart.summary.discount_paise
                            )}% off)`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={couponBusy}
                    aria-label={`Remove applied coupon ${cart.summary.applied_coupon_code}`}
                    onClick={handleClearCoupon}
                    className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                  >
                    {couponBusy
                      ? locale === 'hi'
                        ? 'हटाया जा रहा है...'
                        : 'Removing...'
                      : locale === 'hi'
                      ? 'हटाएं'
                      : 'Remove'}
                  </button>
                </div>
              )}

              <form onSubmit={handleApplyCoupon} noValidate className="space-y-2">
                <label htmlFor="checkout-coupon-input" className="sr-only">
                  {locale === 'hi' ? 'कूपन कोड' : 'Coupon code'}
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="checkout-coupon-input"
                    type="text"
                    aria-label={locale === 'hi' ? 'कूपन कोड' : 'Coupon code'}
                    aria-invalid={Boolean(couponError || cart.summary.coupon_error)}
                    aria-describedby={
                      couponError || cart.summary.coupon_error ? 'checkout-coupon-error' : undefined
                    }
                    value={couponInput}
                    disabled={couponBusy}
                    maxLength={32}
                    onChange={(e) => {
                      setCouponInput(normalizeCouponCode(e.target.value));
                      if (couponError) setCouponError(null);
                      if (couponNotice) setCouponNotice(null);
                    }}
                    placeholder={
                      locale === 'hi'
                        ? 'कूपन कोड दर्ज करें (जैसे TAIYARI15)'
                        : 'Enter coupon code (e.g. TAIYARI15)'
                    }
                    className={`flex-1 px-3.5 py-2 text-sm font-mono uppercase border rounded-lg focus:outline-none focus:ring-2 ${
                      couponError || cart.summary.coupon_error
                        ? 'border-red-400 focus:ring-red-200 bg-red-50/30'
                        : 'border-slate-300 focus:ring-blue-200'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={couponBusy}
                    className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer shrink-0"
                  >
                    {couponBusy
                      ? locale === 'hi'
                        ? 'सत्यापित हो रहा है...'
                        : 'Validating...'
                      : locale === 'hi'
                      ? 'लागू करें'
                      : 'Apply Coupon'}
                  </button>
                </div>

                {(couponError || cart.summary.coupon_error) && (
                  <p
                    id="checkout-coupon-error"
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-medium text-red-700 pt-0.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{couponError || cart.summary.coupon_error}</span>
                  </p>
                )}

                {couponNotice && !couponError && (
                  <p role="status" className="text-xs font-medium text-emerald-700 pt-0.5">
                    {couponNotice}
                  </p>
                )}
              </form>

              {cart.availableCoupons && cart.availableCoupons.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {locale === 'hi' ? 'उपलब्ध कूपन ऑफ़र' : 'Available Coupons for Your Cart'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {cart.availableCoupons.map((offer) => {
                      const isApplied =
                        normalizeCouponCode(cart.summary.applied_coupon_code || '') ===
                        normalizeCouponCode(offer.code);
                      return (
                        <div
                          key={offer.id}
                          className={`rounded-lg border p-3 flex flex-col justify-between gap-2.5 ${
                            isApplied
                              ? 'border-emerald-300 bg-emerald-50/50'
                              : offer.eligible
                              ? 'border-slate-200 bg-slate-50/60 hover:border-blue-300'
                              : 'border-slate-200 bg-slate-50/40 opacity-75'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-bold text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded">
                                {offer.code}
                              </span>
                              {offer.eligible && offer.estimated_discount_paise > 0 && (
                                <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700">
                                  {locale === 'hi' ? 'बचाएं ' : 'Save '}
                                  {formatInrFromPaiseUi(offer.estimated_discount_paise)}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-medium text-slate-800">
                              {pickLocale(locale, offer.title_en, offer.title_hi)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatCouponRuleSummary(offer, locale)}
                            </p>
                            {!offer.eligible && offer.ineligible_reason && (
                              <p className="text-[11px] text-amber-800 pt-0.5">{offer.ineligible_reason}</p>
                            )}
                          </div>

                          <div className="flex items-center justify-end">
                            {isApplied ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {locale === 'hi' ? 'लागू है' : 'Applied'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={!offer.eligible || couponBusy}
                                aria-label={`Apply coupon ${offer.code}`}
                                onClick={() => applyCouponCode(offer.code)}
                                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                                  offer.eligible
                                    ? 'text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 cursor-pointer'
                                    : 'text-slate-400 bg-slate-100 border border-slate-200 cursor-not-allowed'
                                }`}
                              >
                                {locale === 'hi' ? 'लागू करें' : 'Apply'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Billing Details Form */}
            <form id="checkout-billing-form" onSubmit={handleStartCheckout} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {locale === 'hi' ? 'बिलिंग एवं चालान विवरण' : 'Billing & Invoice Details'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="bill-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    {locale === 'hi' ? 'पूरा नाम' : 'Full Name on Invoice'}
                  </label>
                  <input
                    id="bill-name"
                    required
                    value={billingName}
                    onChange={(e) => setBillingName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="bill-state" className="block text-xs font-semibold text-slate-700 mb-1">
                    {locale === 'hi' ? 'राज्य (GST स्थान हेतु)' : 'State (for GST Place of Supply)'}
                  </label>
                  <select
                    id="bill-state"
                    value={billingState}
                    onChange={(e) => {
                      const next = e.target.value;
                      setBillingState(next);
                      loadCart(next, walletRequestedPaise);
                    }}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {INDIAN_STATES.map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="bill-address" className="block text-xs font-semibold text-slate-700 mb-1">
                    {locale === 'hi' ? 'पता (वैकल्पिक)' : 'Billing Address (Optional)'}
                  </label>
                  <input
                    id="bill-address"
                    value={billingAddress}
                    onChange={(e) => setBillingAddress(e.target.value)}
                    placeholder="House / Street / City"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="bill-pin" className="block text-xs font-semibold text-slate-700 mb-1">
                    PIN Code
                  </label>
                  <input
                    id="bill-pin"
                    value={billingPin}
                    onChange={(e) => setBillingPin(e.target.value)}
                    placeholder="834001"
                    maxLength={10}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="bill-gstin" className="block text-xs font-semibold text-slate-700 mb-1">
                    GSTIN (Optional)
                  </label>
                  <input
                    id="bill-gstin"
                    value={billingGstin}
                    onChange={(e) => setBillingGstin(e.target.value.toUpperCase())}
                    placeholder="20ABCDE1234F1Z5"
                    maxLength={15}
                    className="w-full px-3.5 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Optional Student Wallet Credit (ONLY visible when Admin enabled Wallet & user has balance) */}
              {cart.walletEnabled && cart.walletBalancePaise > 0 && (
                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label htmlFor="wallet-apply" className="block text-xs font-semibold text-slate-700 mb-1">
                      Apply Internal Study Wallet Credit (Available: {formatInrFromPaiseUi(cart.walletBalancePaise)})
                    </label>
                    <input
                      id="wallet-apply"
                      type="number"
                      min={0}
                      max={Math.floor(cart.walletBalancePaise / 100)}
                      value={walletInrInput}
                      onChange={(e) => setWalletInrInput(e.target.value)}
                      placeholder="Amount in INR"
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => loadCart(billingState, walletRequestedPaise)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Recalculate Total
                  </button>
                </div>
              )}
            </form>
          </div>

          {/* Right Column: Server-Authoritative Order Summary */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-5 lg:sticky lg:top-24">
            <h2 className="font-display text-lg font-bold text-slate-900">
              {locale === 'hi' ? 'ऑर्डर सारांश (सर्वर सत्यापित)' : 'Server-Verified Summary'}
            </h2>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>{locale === 'hi' ? 'मूल मूल्य' : 'Original Total'}</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900">
                  {formatInrFromPaiseUi(cart.summary.original_paise)}
                </dd>
              </div>
              {cart.summary.discount_paise > 0 && (
                <div className="flex justify-between items-center text-emerald-700">
                  <dt className="flex items-center gap-1.5">
                    <span>
                      {locale === 'hi' ? 'कूपन छूट' : 'Coupon Discount'} (
                      <span className="font-mono">{cart.summary.applied_coupon_code}</span>)
                    </span>
                  </dt>
                  <dd className="font-mono tabular-nums font-semibold">
                    -{formatInrFromPaiseUi(cart.summary.discount_paise)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <dt>{locale === 'hi' ? 'कर योग्य राशि' : 'Taxable Subtotal'}</dt>
                <dd className="font-mono tabular-nums">{formatInrFromPaiseUi(cart.summary.taxable_paise)}</dd>
              </div>
              {cart.summary.tax_paise > 0 ? (
                (cart.summary.tax_type ? cart.summary.tax_type === 'cgst_sgst' : cart.summary.is_intra_state) ? (
                  <>
                    <div className="flex justify-between text-slate-600 text-xs">
                      <dt>CGST</dt>
                      <dd className="font-mono tabular-nums">{formatInrFromPaiseUi(cart.summary.cgst_paise)}</dd>
                    </div>
                    <div className="flex justify-between text-slate-600 text-xs">
                      <dt>SGST</dt>
                      <dd className="font-mono tabular-nums">{formatInrFromPaiseUi(cart.summary.sgst_paise)}</dd>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-slate-600 text-xs">
                    <dt>IGST</dt>
                    <dd className="font-mono tabular-nums">{formatInrFromPaiseUi(cart.summary.igst_paise)}</dd>
                  </div>
                )
              ) : (
                <div className="flex justify-between text-slate-500 text-xs">
                  <dt>GST (0%)</dt>
                  <dd className="font-mono tabular-nums">₹0</dd>
                </div>
              )}
              {cart.summary.wallet_applied_paise > 0 && (
                <div className="flex justify-between text-blue-700">
                  <dt>Wallet Credit</dt>
                  <dd className="font-mono tabular-nums">
                    -{formatInrFromPaiseUi(cart.summary.wallet_applied_paise)}
                  </dd>
                </div>
              )}
              <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline">
                <dt className="font-display font-bold text-slate-900">
                  {locale === 'hi' ? 'कुल देय राशि' : 'Final Payable'}
                </dt>
                <dd className="font-display font-mono tabular-nums text-2xl font-bold text-slate-900">
                  {formatInrFromPaiseUi(cart.summary.final_payable_paise)}
                </dd>
              </div>
            </dl>

            {cart.summary.discount_paise > 0 && cart.summary.applied_coupon_code && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2">
                <span>
                  {locale === 'hi'
                    ? `${cart.summary.applied_coupon_code} से कुल बचत`
                    : `Total savings with ${cart.summary.applied_coupon_code}`}
                </span>
                <span className="font-mono tabular-nums font-bold text-emerald-800">
                  {formatInrFromPaiseUi(cart.summary.discount_paise)} (
                  {calculateDiscountPercent(cart.summary.original_paise, cart.summary.discount_paise)}%)
                </span>
              </div>
            )}

            <button
              type="submit"
              form="checkout-billing-form"
              disabled={busy}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="w-full py-3 px-4 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <CreditCard className="w-4 h-4" />
              {busy
                ? locale === 'hi'
                  ? 'ऑर्डर तैयार हो रहा है...'
                  : 'Creating Secure Order...'
                : locale === 'hi'
                ? 'रेज़रपे के साथ भुगतान करें'
                : 'Proceed to Razorpay Checkout'}
            </button>

            <div className="space-y-1.5 text-xs text-slate-500 pt-1">
              <p className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  {locale === 'hi'
                    ? 'HMAC-SHA256 सर्वर हस्ताक्षर सत्यापन के बाद ही प्रवेश अनलॉक होता है।'
                    : 'Access unlocks strictly after server-side HMAC-SHA256 payment verification.'}
                </span>
              </p>
              {config && !config.tax.gstEnabled && (
                <p>0% GST applied (tax module disabled pending Indian tax review).</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Server-Signed Razorpay Test-Mode Simulator Dialog */}
      {pendingSimOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Razorpay Test-Mode Server Simulator"
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono font-semibold text-blue-700 uppercase">
                  Razorpay Test-Mode Checkout Simulator
                </p>
                <h3 className="font-display text-xl font-bold text-slate-900 mt-1">
                  {formatInrFromPaiseUi(pendingSimOrder.amountPaise)}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {pendingSimOrder.orderNumber} · {pendingSimOrder.gatewayOrderId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close checkout simulator"
                onClick={() => handleTestSimulatorAction('cancelled')}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
              Razorpay test keys are not configured in environment secrets. This test-mode simulator runs the exact
              server-side HMAC-SHA256 signature verification, amount check, invoice PDF generator, and transactional
              entitlement activation (strictly disabled in Live mode).
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleTestSimulatorAction('success', 'upi')}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {busy ? 'Verifying Signature...' : 'Simulate Verified Payment (UPI)'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleTestSimulatorAction('success', 'card')}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                Simulate Verified Payment (Card / Netbanking)
              </button>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTestSimulatorAction('failed')}
                  className="py-2 px-3 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Simulate Failed
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTestSimulatorAction('cancelled')}
                  className="py-2 px-3 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Cancel Checkout
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </main>
  );
}
