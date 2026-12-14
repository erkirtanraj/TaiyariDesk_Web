import {
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Gift,
  Receipt,
  RefreshCcw,
  ShieldCheck,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { Locale, StudentFinanceHubPayload } from '../types';
import { downloadAuthenticatedBlob } from './CourseCatalog';
import type { AppView } from './Navbar';
import { formatInrFromPaiseUi, productTypeLabel } from './StorefrontAndCheckout';

interface StudentFinanceModulesProps {
  locale: Locale;
  onNavigate: (view: AppView) => void;
}

type FinanceSubTab = 'orders' | 'subscriptions' | 'referrals' | 'refunds' | 'wallet';

export function StudentFinanceModules({ locale, onNavigate }: StudentFinanceModulesProps) {
  const [subTab, setSubTab] = useState<FinanceSubTab>('orders');
  const [hub, setHub] = useState<StudentFinanceHubPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Refund request form state
  const [refundOrderId, setRefundOrderId] = useState<number | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<StudentFinanceHubPayload>('/api/student/finance-hub');
      setHub(res);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load billing history.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  const handleCancelRenewal = async (subId: number) => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/student/subscriptions/${subId}/cancel-renewal`, {
        method: 'POST',
      });
      setFeedback({ type: 'ok', text: res.message });
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not update renewal preference.' });
    }
  };

  const handleRequestRefund = async (e: FormEvent) => {
    e.preventDefault();
    if (!refundOrderId) return;
    setSubmittingRefund(true);
    setFeedback(null);
    try {
      await apiRequest('/api/student/refund-requests', {
        method: 'POST',
        body: { order_id: refundOrderId, reason: refundReason.trim() },
      });
      setRefundOrderId(null);
      setRefundReason('');
      setFeedback({
        type: 'ok',
        text:
          locale === 'hi'
            ? 'रिफंड अनुरोध सफलतापूर्वक दर्ज किया गया।'
            : 'Refund request submitted for administrator review.',
      });
      setSubTab('refunds');
      await loadFinance();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to submit refund request.' });
    } finally {
      setSubmittingRefund(false);
    }
  };

  const handleCopyReferral = () => {
    if (!hub?.referral.code) return;
    const link = `${window.location.origin}/?ref=${hub.referral.code}`;
    navigator.clipboard?.writeText(link).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading || !hub) {
    return <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />;
  }

  const invoiceByOrderId = new Map(hub.invoices.map((i) => [i.order_id, i]));
  const tabs: Array<{ id: FinanceSubTab; label: string }> = [
    { id: 'orders', label: locale === 'hi' ? `ऑर्डर व चालान (${hub.orders.length})` : `Orders & Invoices (${hub.orders.length})` },
    {
      id: 'subscriptions',
      label:
        locale === 'hi'
          ? `पास व अनलॉक (${hub.subscriptions.length + hub.entitlements.length})`
          : `Plans & Access (${hub.subscriptions.length + hub.entitlements.length})`,
    },
    { id: 'referrals', label: locale === 'hi' ? 'रेफरल व रिवॉर्ड' : 'Referrals' },
    { id: 'refunds', label: locale === 'hi' ? `रिफंड (${hub.refundRequests.length})` : `Refunds (${hub.refundRequests.length})` },
  ];
  if (hub.wallet.enabled) {
    tabs.push({ id: 'wallet', label: locale === 'hi' ? 'स्टडी वॉलेट' : 'Study Wallet' });
  }

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            {locale === 'hi' ? 'ऑर्डर, चालान, सब्सक्रिप्शन और रेफरल' : 'Orders, Invoices, Plans & Referrals'}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {locale === 'hi'
              ? 'अपने सभी सत्यापित भुगतान, डाउनलोड योग्य PDF चालान और सक्रिय प्रीपेड पास प्रबंधित करें।'
              : 'Track server-verified payments, download PDF invoices, manage prepaid pass validity, and submit refund requests.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate({ type: 'store' })}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            {locale === 'hi' ? 'प्लान व PDF स्टोर' : 'Plans & PDF Store'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'checkout' })}
            style={{ backgroundColor: 'var(--brand-primary)' }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {locale === 'hi' ? 'कार्ट खोलें' : 'Open Cart'}
          </button>
        </div>
      </div>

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

      {/* Segmented Sub-tabs */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setSubTab(tb.id)}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
              subTab === tb.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {/* 1. ORDERS & INVOICES */}
      {subTab === 'orders' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-blue-700" />
            {locale === 'hi' ? 'ऑर्डर और डाउनलोड योग्य चालान' : 'Order History & PDF Invoices'}
          </h3>

          {hub.orders.length === 0 ? (
            <p className="text-sm text-slate-500">
              {locale === 'hi'
                ? 'अभी तक कोई ऑर्डर दर्ज नहीं किया गया है।'
                : 'No orders placed yet. Explore Prepaid Exam Passes or Paid PDFs to start.'}
            </p>
          ) : (
            <div className="space-y-4">
              {hub.orders.map((ord) => {
                const inv = invoiceByOrderId.get(ord.id);
                const refundable =
                  (ord.status === 'paid' || ord.status === 'partially_refunded') &&
                  ord.final_paise - (ord.refunded_paise || 0) > 0;

                return (
                  <div key={ord.id} className="border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {ord.order_number}{' '}
                          <span
                            className={`ml-2 text-xs uppercase font-semibold ${
                              ord.status === 'paid'
                                ? 'text-emerald-700'
                                : ord.status === 'refunded' || ord.status === 'partially_refunded'
                                ? 'text-amber-700'
                                : ord.status === 'failed' || ord.status === 'cancelled'
                                ? 'text-red-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {ord.status.replace(/_/g, ' ')}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          {ord.created_at}
                          {ord.gateway_payment_id ? ` · Payment Ref: ${ord.gateway_payment_id}` : ''}
                          {ord.coupon_code ? ` · Coupon: ${ord.coupon_code}` : ''}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="text-base font-bold text-slate-900">{formatInrFromPaiseUi(ord.final_paise)}</p>
                        {ord.refunded_paise > 0 && (
                          <p className="text-xs text-amber-700">
                            Refunded: {formatInrFromPaiseUi(ord.refunded_paise)}
                          </p>
                        )}
                      </div>
                    </div>

                    {ord.items && ord.items.length > 0 && (
                      <div className="border-t border-slate-100 pt-2.5 space-y-1 text-xs text-slate-700">
                        {ord.items.map((it) => (
                          <div key={it.id} className="flex justify-between gap-2">
                            <span>
                              {pickLocale(locale, it.title_en, it.title_hi)} ({productTypeLabel(it.product_type, locale)})
                            </span>
                            <span className="font-mono tabular-nums">{formatInrFromPaiseUi(it.final_paise)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {inv && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await downloadAuthenticatedBlob(
                                `/api/student/invoices/${encodeURIComponent(inv.invoice_number)}/pdf`,
                                `${inv.invoice_number}.pdf`
                              );
                            } catch (e) {
                              setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Download failed.' });
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Invoice PDF ({inv.invoice_number})
                        </button>
                      )}
                      {refundable && (
                        <button
                          type="button"
                          onClick={() => {
                            setRefundOrderId(ord.id);
                            setRefundReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          <RefreshCcw className="w-3.5 h-3.5" />
                          {locale === 'hi' ? 'रिफंड अनुरोध करें' : 'Request Refund'}
                        </button>
                      )}
                    </div>

                    {refundOrderId === ord.id && (
                      <form
                        onSubmit={handleRequestRefund}
                        className="mt-2 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5"
                      >
                        <label htmlFor={`refund-reason-${ord.id}`} className="block text-xs font-semibold text-slate-700">
                          {locale === 'hi' ? 'रिफंड का कारण (न्यूनतम 8 अक्षर)' : 'Refund Reason (min 8 characters)'}
                        </label>
                        <textarea
                          id={`refund-reason-${ord.id}`}
                          required
                          minLength={8}
                          rows={2}
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          placeholder="Explain why you are requesting a refund..."
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={submittingRefund}
                            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                          >
                            {submittingRefund ? 'Submitting...' : 'Submit Refund Request'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRefundOrderId(null)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2. SUBSCRIPTIONS & PURCHASED ENTITLEMENTS */}
      {subTab === 'subscriptions' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-blue-700" />
              {locale === 'hi' ? 'प्रीपेड सब्सक्रिप्शन पास' : 'Prepaid Subscription Passes'}
            </h3>
            {hub.subscriptions.length === 0 ? (
              <p className="text-sm text-slate-500">
                No active prepaid subscriptions yet. Visit Plans & Store to unlock All-Access passes.
              </p>
            ) : (
              <div className="space-y-3">
                {hub.subscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-900">
                        {pickLocale(locale, sub.name_en, sub.name_hi)}
                      </p>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        Status: <span className="uppercase font-semibold text-emerald-700">{sub.status}</span> · Valid
                        until: {sub.expires_at.slice(0, 10)} · Manual Renewal
                      </p>
                    </div>
                    {sub.status === 'active' && !sub.cancel_renewal_requested ? (
                      <button
                        type="button"
                        onClick={() => handleCancelRenewal(sub.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel Renewal Reminder
                      </button>
                    ) : sub.cancel_renewal_requested === 1 ? (
                      <span className="text-xs text-slate-500">Renewal reminder cancelled</span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              {locale === 'hi' ? 'अनलॉक उत्पाद अधिकार (टेस्ट सीरीज़ / PDF)' : 'Unlocked Product Entitlements'}
            </h3>
            {hub.entitlements.length === 0 ? (
              <p className="text-sm text-slate-500">No individual paid test series or PDF purchases yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {hub.entitlements.map((ent) => (
                  <div key={ent.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {pickLocale(locale, ent.title_en, ent.title_hi)}
                      </p>
                      <p className="text-xs text-slate-500 font-mono">
                        {productTypeLabel(ent.product_type, locale)} · Status:{' '}
                        <span className={ent.status === 'active' ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                          {ent.status}
                        </span>
                        {ent.max_downloads ? ` · Downloads: ${ent.downloads_used}/${ent.max_downloads}` : ''}
                        {ent.expires_at ? ` · Until ${ent.expires_at.slice(0, 10)}` : ''}
                      </p>
                    </div>
                    {ent.status === 'active' && ent.product_type === 'pdf_material' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await downloadAuthenticatedBlob(
                              `/api/materials/${ent.product_id}/download`,
                              `material-${ent.product_id}.pdf`
                            );
                            await loadFinance();
                          } catch (e) {
                            setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Download failed.' });
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download PDF
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 3. REFERRALS & REWARD COUPONS */}
      {subTab === 'referrals' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <Gift className="w-5 h-5 text-blue-700" />
                {locale === 'hi' ? 'मित्र को आमंत्रित करें और रिवॉर्ड पाएं' : 'Invite Friends & Earn Verified Referral Credit'}
              </h3>
              <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                {locale === 'hi'
                  ? `जब आपका आमंत्रित मित्र कम से कम ${formatInrFromPaiseUi(hub.referral.minOrderPaise)} का पहला सत्यापित सशुल्क ऑर्डर पूरा करता है, तो प्रशासक अनुमोदन के बाद आपको ${formatInrFromPaiseUi(hub.referral.rewardPaise)} का रिवॉर्ड कूपन मिलता है।`
                  : `Earn a ${formatInrFromPaiseUi(hub.referral.rewardPaise)} reward (${hub.referral.rewardType}) after your referred friend completes their first verified paid order of at least ${formatInrFromPaiseUi(hub.referral.minOrderPaise)} and Admin reviews it. Bare sign-ups do not generate rewards.`}
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex items-center gap-3">
              <div>
                <p className="text-xs text-slate-500">Your Referral Code</p>
                <p className="font-mono text-lg font-bold text-slate-900">{hub.referral.code}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyReferral}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
              >
                {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied Link' : 'Copy Invite Link'}
              </button>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Referral Tracking ({hub.referral.history.length})
            </h4>
            {hub.referral.history.length === 0 ? (
              <p className="text-sm text-slate-500">No referred friends have registered using your code yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-sm">
                {hub.referral.history.map((r) => (
                  <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{r.referred_name}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        Status: {r.status} · Joined {r.created_at.slice(0, 10)}
                      </p>
                    </div>
                    <div className="text-right text-xs font-mono">
                      {r.reward_coupon_code ? (
                        <span className="font-bold text-emerald-700">
                          Reward Coupon: {r.reward_coupon_code} ({formatInrFromPaiseUi(r.reward_paise || 0)})
                        </span>
                      ) : r.reward_status ? (
                        <span className="text-amber-700 font-semibold">Reward: {r.reward_status}</span>
                      ) : (
                        <span className="text-slate-400">Awaiting first paid order ≥ {formatInrFromPaiseUi(hub.referral.minOrderPaise)}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 4. REFUND REQUESTS */}
      {subTab === 'refunds' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900">
            {locale === 'hi' ? 'मेरे रिफंड अनुरोध' : 'Refund Requests & Gateway Status'}
          </h3>
          {hub.refundRequests.length === 0 ? (
            <p className="text-sm text-slate-500">
              No refund requests submitted. You can request a refund directly from any eligible paid order in the Orders
              tab.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {hub.refundRequests.map((rr) => (
                <div key={rr.id} className="py-3.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono font-bold text-slate-900">
                      {rr.order_number} · Requested {formatInrFromPaiseUi(rr.requested_paise)}
                    </p>
                    <span className="text-xs font-mono font-semibold uppercase text-blue-700">{rr.status}</span>
                  </div>
                  <p className="text-xs text-slate-600">Reason: {rr.reason}</p>
                  {rr.admin_note && <p className="text-xs text-slate-700">Admin Note: {rr.admin_note}</p>}
                  {rr.gateway_refund_id && (
                    <p className="text-xs font-mono text-emerald-700">
                      Gateway Refund Ref: {rr.gateway_refund_id} ({formatInrFromPaiseUi(rr.refunded_amount_paise || 0)})
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. OPTIONAL WALLET LEDGER (ONLY WHEN ENABLED BY ADMIN) */}
      {subTab === 'wallet' && hub.wallet.enabled && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-blue-700" />
                Internal Study Credit Wallet
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Redeemable strictly on TaiyariDesk purchases. Cash withdrawal is not supported.
              </p>
            </div>
            <p className="font-display font-mono tabular-nums text-2xl font-bold text-slate-900">
              {formatInrFromPaiseUi(hub.wallet.balance_paise)}
            </p>
          </div>
          {hub.wallet.transactions.length === 0 ? (
            <p className="text-sm text-slate-500">No wallet ledger entries yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {hub.wallet.transactions.map((wt) => (
                <div key={wt.id} className="py-2.5 flex justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">{wt.description}</p>
                    <p className="text-slate-500 font-mono">{wt.created_at}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className={wt.txn_type === 'credit' ? 'text-emerald-700 font-bold' : 'text-red-700 font-bold'}>
                      {wt.txn_type === 'credit' ? '+' : '-'}
                      {formatInrFromPaiseUi(wt.amount_paise)}
                    </p>
                    <p className="text-slate-500">Bal: {formatInrFromPaiseUi(wt.balance_after_paise)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
