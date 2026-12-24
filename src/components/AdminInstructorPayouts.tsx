import { CheckCircle2, Download, IndianRupee, Wallet, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { downloadAuthenticatedBlob } from './CourseCatalog';
import { formatInrFromPaiseUi } from './StorefrontAndCheckout';

interface InstructorEarningsSummary {
  profile: {
    user_id: number;
    name: string;
    email: string;
    revenue_share_percent: number;
    payout_method: string;
    payout_handle: string;
    account_holder_name: string;
  };
  totals: {
    grossPaise: number;
    refundedPaise: number;
    netRevenuePaise: number;
    sharePercent: number;
    instructorSharePaise: number;
    platformFeePaise: number;
    paidOutPaise: number;
    pendingReservedPaise: number;
    availablePaise: number;
    totalEnrollments: number;
  };
  courseBreakdown: Array<{
    id: number;
    title_en: string;
    enrolled_count: number;
    paid_orders: number;
    grossPaise: number;
    netRevenuePaise: number;
    instructorSharePaise: number;
  }>;
  payouts: Array<{
    id: number;
    period_label: string;
    requested_paise: number;
    status: string;
    payout_method: string;
    payout_handle: string;
    reference_note: string;
    requested_at: string;
    paid_at: string | null;
  }>;
}

interface PayoutQueueRow {
  id: number;
  instructor_name: string;
  instructor_email: string;
  period_label: string;
  requested_paise: number;
  share_percent: number;
  status: string;
  payout_method: string;
  payout_handle: string;
  reference_note: string;
  requested_at: string;
}

export function AdminInstructorPayouts() {
  const [instructors, setInstructors] = useState<InstructorEarningsSummary[]>([]);
  const [recentPayouts, setRecentPayouts] = useState<PayoutQueueRow[]>([]);
  const [shareDrafts, setShareDrafts] = useState<Record<number, string>>({});
  const [refNotes, setRefNotes] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ instructors: InstructorEarningsSummary[]; recentPayouts: PayoutQueueRow[] }>(
        '/api/admin/finance/instructor-payouts'
      );
      setInstructors(res.instructors || []);
      setRecentPayouts(res.recentPayouts || []);
      const map: Record<number, string> = {};
      for (const inst of res.instructors || []) {
        map[inst.profile.user_id] = String(inst.profile.revenue_share_percent);
      }
      setShareDrafts(map);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load instructor payouts.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveShare = async (userId: number) => {
    const val = Number(shareDrafts[userId] ?? 60);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/finance/instructor-payouts/${userId}/share`, {
        method: 'PATCH',
        body: { revenue_share_percent: val },
      });
      setFeedback({ type: 'ok', text: `Updated instructor revenue share to ${val}%.` });
      await load();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not update share.' });
    }
  };

  const handleProcessPayout = async (payoutId: number, action: 'approve' | 'paid' | 'reject') => {
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/finance/instructor-payouts/${payoutId}/process`, {
        method: 'POST',
        body: { action, reference_note: refNotes[payoutId] || (action === 'paid' ? 'Settled via NEFT/UPI' : '') },
      });
      setFeedback({ type: 'ok', text: `Payout marked as ${action}.` });
      await load();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Payout update failed.' });
    }
  };

  if (loading && instructors.length === 0) {
    return <div className="h-48 rounded-xl bg-slate-200/70 animate-pulse" />;
  }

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

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-700" />
              Instructor Revenue Share & Breakdown ({instructors.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Calculated from verified paid course orders minus refunds. Configure per-instructor revenue share percentages.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedBlob('/api/admin/finance/instructor-payouts/export.csv', 'taiyaridesk_instructor_payouts.csv').catch(
                (e) => setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Export failed.' })
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Payouts CSV
          </button>
        </div>

        {instructors.length === 0 ? (
          <p className="text-sm text-slate-500">No instructor accounts with assigned courses found yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-3">Instructor</th>
                  <th className="py-2.5 px-3 text-right">Net Sales</th>
                  <th className="py-2.5 px-3 text-center">Share %</th>
                  <th className="py-2.5 px-3 text-right">Accrued</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {instructors.map((inst) => (
                  <tr key={inst.profile.user_id}>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{inst.profile.name}</p>
                      <p className="text-slate-500 font-mono">
                        {inst.profile.email} · {inst.totals.totalEnrollments} students
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatInrFromPaiseUi(inst.totals.netRevenuePaise)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={90}
                          aria-label={`Share percent for ${inst.profile.name}`}
                          value={shareDrafts[inst.profile.user_id] ?? String(inst.profile.revenue_share_percent)}
                          onChange={(e) =>
                            setShareDrafts((prev) => ({ ...prev, [inst.profile.user_id]: e.target.value }))
                          }
                          className="w-14 px-2 py-1 text-center font-mono border border-slate-300 rounded"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveShare(inst.profile.user_id)}
                          className="px-2 py-1 font-semibold text-blue-700 border border-blue-200 rounded hover:bg-blue-50 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                      {formatInrFromPaiseUi(inst.totals.instructorSharePaise)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                      {formatInrFromPaiseUi(inst.totals.paidOutPaise)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700">
                      {formatInrFromPaiseUi(inst.totals.availablePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
          <Wallet className="w-4 h-4 text-blue-700" />
          Payout Request Queue ({recentPayouts.length})
        </h3>
        {recentPayouts.length === 0 ? (
          <p className="text-sm text-slate-500">No instructor payout requests submitted yet.</p>
        ) : (
          <div className="space-y-3 text-xs">
            {recentPayouts.map((p) => (
              <div key={p.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {p.instructor_name} · Period {p.period_label}
                    </p>
                    <p className="text-slate-500 font-mono">
                      {p.payout_method.toUpperCase()}: {p.payout_handle || 'Not set'} · Requested{' '}
                      {p.requested_at.slice(0, 10)}
                    </p>
                  </div>
                  <span className="font-mono font-bold uppercase text-blue-700">
                    {formatInrFromPaiseUi(p.requested_paise)} · {p.status}
                  </span>
                </div>
                {(p.status === 'pending' || p.status === 'approved') && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      placeholder="UTR / Reference note"
                      value={refNotes[p.id] || ''}
                      onChange={(e) => setRefNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg w-52"
                    />
                    <button
                      type="button"
                      onClick={() => handleProcessPayout(p.id, 'paid')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Paid
                    </button>
                    {p.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleProcessPayout(p.id, 'reject')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function InstructorPayoutPanel() {
  const [data, setData] = useState<InstructorEarningsSummary | null>(null);
  const [method, setMethod] = useState<'upi' | 'bank_transfer'>('upi');
  const [handle, setHandle] = useState('');
  const [holder, setHolder] = useState('');
  const [reqAmountInr, setReqAmountInr] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<InstructorEarningsSummary>('/api/instructor/payouts');
      setData(res);
      setMethod(res.profile.payout_method === 'bank_transfer' ? 'bank_transfer' : 'upi');
      setHandle(res.profile.payout_handle || '');
      setHolder(res.profile.account_holder_name || res.profile.name);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load earnings.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/instructor/payout-profile', {
        method: 'PUT',
        body: { payout_method: method, payout_handle: handle.trim(), account_holder_name: holder.trim() },
      });
      setFeedback({ type: 'ok', text: 'Payout details saved.' });
      await load();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    }
  };

  const handleRequestPayout = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setFeedback(null);
    try {
      const amtPaise = reqAmountInr ? Math.round(Number(reqAmountInr) * 100) : data.totals.availablePaise;
      await apiRequest('/api/instructor/payout-requests', {
        method: 'POST',
        body: { amount_paise: amtPaise },
      });
      setReqAmountInr('');
      setFeedback({ type: 'ok', text: 'Payout request submitted for admin settlement.' });
      await load();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Request failed.' });
    }
  };

  if (!data) return <div className="h-48 rounded-xl bg-slate-200/70 animate-pulse" />;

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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Your Revenue Share</p>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1">{data.totals.sharePercent}%</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Earned</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 mt-1">
            {formatInrFromPaiseUi(data.totals.instructorSharePaise)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Paid Out</p>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1">
            {formatInrFromPaiseUi(data.totals.paidOutPaise)}
          </p>
        </div>
        <div className="bg-white border border-blue-200 bg-blue-50/40 rounded-xl p-4">
          <p className="text-xs text-blue-800">Available to Withdraw</p>
          <p className="font-mono text-2xl font-bold text-blue-700 mt-1">
            {formatInrFromPaiseUi(data.totals.availablePaise)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-slate-900">Payout Account Settings</h3>
          <select
            aria-label="Payout method"
            value={method}
            onChange={(e) => setMethod(e.target.value as 'upi' | 'bank_transfer')}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="upi">UPI ID</option>
            <option value="bank_transfer">Bank Transfer (NEFT/IMPS)</option>
          </select>
          <input
            required
            value={holder}
            onChange={(e) => setHolder(e.target.value)}
            placeholder="Account Holder Name"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            required
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder={method === 'upi' ? 'name@upi' : 'Bank Account / IFSC reference'}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
          >
            Save Payout Details
          </button>
        </form>

        <form onSubmit={handleRequestPayout} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-slate-900">Request Payout</h3>
          <p className="text-xs text-slate-500">Minimum payout request is ₹100. Leave blank to request your full available balance.</p>
          <input
            type="number"
            min={100}
            value={reqAmountInr}
            onChange={(e) => setReqAmountInr(e.target.value)}
            placeholder={`Amount INR (max ₹${Math.floor(data.totals.availablePaise / 100)})`}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            disabled={data.totals.availablePaise < 10000}
            style={{ backgroundColor: 'var(--brand-primary)' }}
            className="px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
          >
            Submit Payout Request
          </button>
        </form>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="font-display text-sm font-bold text-slate-900">Per-Course Revenue Breakdown</h3>
        {data.courseBreakdown.length === 0 ? (
          <p className="text-xs text-slate-500">No courses assigned yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {data.courseBreakdown.map((c) => (
              <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{c.title_en}</p>
                  <p className="text-slate-500 font-mono">
                    {c.enrolled_count} enrolled · {c.paid_orders} paid orders
                  </p>
                </div>
                <p className="font-mono font-bold text-emerald-700">
                  Your Share: {formatInrFromPaiseUi(c.instructorSharePaise)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
