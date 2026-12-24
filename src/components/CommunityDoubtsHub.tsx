import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Send,
  Share2,
  ShieldCheck,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { AuthUser, Locale } from '../types';
import type { AppView } from './Navbar';

interface DoubtListItem {
  id: number;
  author_id: number;
  author_name: string;
  subject_id: number | null;
  subject_name_en: string | null;
  subject_name_hi: string | null;
  title: string;
  body: string;
  tags: string;
  status: 'open' | 'solved' | 'closed';
  upvotes: number;
  views: number;
  is_pinned: number;
  answer_count: number;
  verified_answer_count: number;
  has_voted: boolean;
  created_at: string;
}

interface DoubtAnswer {
  id: number;
  doubt_id: number;
  author_id: number;
  author_name: string;
  body: string;
  is_instructor_verified: number;
  is_accepted: number;
  upvotes: number;
  has_voted: boolean;
  created_at: string;
}

interface DoubtDetailPayload {
  doubt: DoubtListItem & { can_accept: boolean };
  answers: DoubtAnswer[];
}

interface SubjectOption {
  id: number;
  name_en: string;
  name_hi: string;
}

interface CommunityDoubtsHubProps {
  locale: Locale;
  user: AuthUser | null;
  onNavigate?: (view: AppView) => void;
}

export function CommunityDoubtsHub({ locale, user, onNavigate }: CommunityDoubtsHubProps) {
  const [doubts, setDoubts] = useState<DoubtListItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [stats, setStats] = useState({ total: 0, solved: 0, open: 0 });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'solved'>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'votes' | 'unanswered'>('recent');

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<DoubtDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [showAskForm, setShowAskForm] = useState(false);
  const [askTitle, setAskTitle] = useState('');
  const [askBody, setAskBody] = useState('');
  const [askSubjectId, setAskSubjectId] = useState('');
  const [askTags, setAskTags] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askError, setAskError] = useState('');

  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyMsg, setReplyMsg] = useState('');

  const isModerator = Boolean(
    user &&
      (user.roles.includes('super_admin') ||
        user.roles.includes('admin') ||
        user.permissions.includes('cms.manage'))
  );

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        q: query.trim(),
        status: statusFilter,
        sort: sortBy,
      });
      if (subjectFilter !== 'all') params.set('subject_id', subjectFilter);
      const res = await apiRequest<{
        doubts: DoubtListItem[];
        subjects: SubjectOption[];
        stats: { total: number; solved: number; open: number };
      }>(`/api/public/doubts?${params.toString()}`);
      setDoubts(res.doubts || []);
      setSubjects(res.subjects || []);
      setStats(res.stats || { total: 0, solved: 0, open: 0 });
    } catch {
      setDoubts([]);
    } finally {
      setLoading(false);
    }
  }, [query, subjectFilter, statusFilter, sortBy]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openDoubt = async (id: number) => {
    setSelectedId(id);
    setDetailLoading(true);
    setReplyBody('');
    setReplyMsg('');
    try {
      const res = await apiRequest<DoubtDetailPayload>(`/api/public/doubts/${id}`);
      setDetail(res);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onNavigate?.({ type: 'auth', mode: 'login' });
      return;
    }
    setAskBusy(true);
    setAskError('');
    try {
      const created = await apiRequest<{ id: number }>('/api/student/doubts', {
        method: 'POST',
        body: {
          title: askTitle.trim(),
          body: askBody.trim(),
          subject_id: askSubjectId ? Number(askSubjectId) : null,
          tags: askTags.trim(),
        },
      });
      setAskTitle('');
      setAskBody('');
      setAskTags('');
      setShowAskForm(false);
      await loadList();
      openDoubt(created.id);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to post your doubt.');
    } finally {
      setAskBusy(false);
    }
  };

  const handleVote = async (doubtId: number, targetType: 'doubt' | 'answer', targetId?: number) => {
    if (!user) {
      onNavigate?.({ type: 'auth', mode: 'login' });
      return;
    }
    try {
      const res = await apiRequest<{ voted: boolean; upvotes: number }>(`/api/student/doubts/${doubtId}/vote`, {
        method: 'POST',
        body: { target_type: targetType, target_id: targetId },
      });
      if (targetType === 'doubt') {
        setDoubts((prev) =>
          prev.map((d) => (d.id === doubtId ? { ...d, has_voted: res.voted, upvotes: res.upvotes } : d))
        );
        if (detail && detail.doubt.id === doubtId) {
          setDetail({ ...detail, doubt: { ...detail.doubt, has_voted: res.voted, upvotes: res.upvotes } });
        }
      } else if (detail) {
        setDetail({
          ...detail,
          answers: detail.answers.map((a) =>
            a.id === targetId ? { ...a, has_voted: res.voted, upvotes: res.upvotes } : a
          ),
        });
      }
    } catch {
      // Ignore transient error
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (!user) {
      onNavigate?.({ type: 'auth', mode: 'login' });
      return;
    }
    setReplyBusy(true);
    setReplyMsg('');
    try {
      await apiRequest(`/api/student/doubts/${detail.doubt.id}/answers`, {
        method: 'POST',
        body: { body: replyBody.trim() },
      });
      setReplyBody('');
      setReplyMsg(
        locale === 'hi'
          ? 'आपका उत्तर जुड़ गया! प्रश्नकर्ता को सूचना भेजी गई।'
          : 'Your answer has been posted and the student has been notified.'
      );
      await openDoubt(detail.doubt.id);
      loadList();
    } catch (err) {
      setReplyMsg(err instanceof Error ? err.message : 'Unable to post reply.');
    } finally {
      setReplyBusy(false);
    }
  };

  const handleAccept = async (doubtId: number, answerId: number) => {
    try {
      await apiRequest(`/api/student/doubts/${doubtId}/accept/${answerId}`, { method: 'POST' });
      await openDoubt(doubtId);
      loadList();
    } catch {
      // ignore
    }
  };

  const handlePin = async (doubtId: number) => {
    try {
      await apiRequest(`/api/admin/doubts/${doubtId}/pin`, { method: 'POST' });
      await openDoubt(doubtId);
      loadList();
    } catch {
      // ignore
    }
  };

  const handleDelete = async (doubtId: number) => {
    try {
      await apiRequest(`/api/admin/doubts/${doubtId}`, { method: 'DELETE' });
      setSelectedId(null);
      setDetail(null);
      loadList();
    } catch {
      // ignore
    }
  };

  const shareOnWhatsApp = (title: string) => {
    const url = `${window.location.origin}/doubts`;
    const text = encodeURIComponent(`Help solve this exam doubt on TaiyariDesk:\n"${title}"\n${url}`);
    const anchor = document.createElement('a');
    anchor.href = `https://wa.me/?text=${text}`;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header Banner */}
      <header className="rounded-2xl overflow-hidden shadow-sm">
        <div className="rgb-accent-bar" aria-hidden="true" />
        <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-900 text-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-blue-100">
              <MessageSquare className="w-3.5 h-3.5" />
              {locale === 'hi' ? 'छात्र डाउट फ़ोरम और समुदाय' : 'Student Doubt Forum & Community'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
              {locale === 'hi'
                ? 'कठिन प्रश्न पूछें, सहपाठियों और शिक्षकों से सटीक हल पाएँ'
                : 'Ask tough exam doubts, get verified faculty & peer solutions'}
            </h1>
            <p className="text-sm text-blue-100/90 no-justify">
              {locale === 'hi'
                ? 'सभी चर्चाएँ निःशुल्क पढ़ें। प्रश्न पूछने, उत्तर देने और अपवोट करने के लिए साइन इन करें।'
                : 'Browse solved discussions freely. Sign in to ask a doubt, post shortcuts, or upvote helpful answers.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="bg-white/10 border border-white/20 rounded-xl px-4 py-2.5 text-center">
              <p className="font-mono text-[11px] text-blue-100">{locale === 'hi' ? 'हल प्रश्न' : 'Solved'}</p>
              <p className="font-mono tabular-nums text-xl font-bold">
                {stats.solved}/{stats.total}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  onNavigate?.({ type: 'auth', mode: 'login' });
                  return;
                }
                setSelectedId(null);
                setShowAskForm((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                {!user
                  ? locale === 'hi'
                    ? 'प्रश्न के लिए साइन इन करें'
                    : 'Sign In to Ask'
                  : locale === 'hi'
                  ? 'नया डाउट पूछें'
                  : 'Ask a Doubt'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Ask a Doubt Form */}
      {showAskForm && !selectedId && (
        <section className="bg-white border border-blue-200 rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900">
              {locale === 'hi' ? 'अपना परीक्षा प्रश्न लिखें' : 'Post a Question to the Community'}
            </h2>
            <button
              type="button"
              onClick={() => setShowAskForm(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {locale === 'hi' ? 'बंद करें' : 'Cancel'}
            </button>
          </div>

          <form onSubmit={handleAskSubmit} className="space-y-3">
            <input
              type="text"
              required
              minLength={8}
              value={askTitle}
              onChange={(e) => setAskTitle(e.target.value)}
              placeholder={
                locale === 'hi'
                  ? 'संक्षिप्त शीर्षक (जैसे: SSC CGL 2-वर्ष CI-SI अंतर की सबसे तेज़ ट्रिक?)'
                  : 'Clear title (e.g. Fastest way to solve 3-year CI − SI difference?)'
              }
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={askSubjectId}
                onChange={(e) => setAskSubjectId(e.target.value)}
                className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">{locale === 'hi' ? 'विषय चुनें (वैकल्पिक)' : 'Select Subject (optional)'}</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {pickLocale(locale, s.name_en, s.name_hi)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={askTags}
                onChange={(e) => setAskTags(e.target.value)}
                placeholder={locale === 'hi' ? 'टैग्स (जैसे: SSC CGL, Maths)' : 'Tags (comma-separated, e.g. SSC CGL, Algebra)'}
                className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <textarea
              required
              minLength={12}
              rows={4}
              value={askBody}
              onChange={(e) => setAskBody(e.target.value)}
              placeholder={
                locale === 'hi'
                  ? 'अपना प्रश्न, विकल्प या जहाँ आप अटक रहे हैं वह लिखें...'
                  : 'Describe the question, options, or step where you got stuck...'
              }
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            />
            {askError && <p className="text-xs text-red-700 font-medium">{askError}</p>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={askBusy}
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-60 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {askBusy
                  ? locale === 'hi'
                    ? 'पोस्ट हो रहा है...'
                    : 'Posting...'
                  : locale === 'hi'
                  ? 'डाउट पोस्ट करें'
                  : 'Post Doubt'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Detail Thread View */}
      {selectedId && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetail(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {locale === 'hi' ? 'सभी डाउट पर वापस जाएँ' : 'Back to All Doubts'}
            </button>
            {detail && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shareOnWhatsApp(detail.doubt.title)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
                {isModerator && (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePin(detail.doubt.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg cursor-pointer"
                    >
                      <Pin className="w-3.5 h-3.5" />
                      {detail.doubt.is_pinned ? 'Unpin' : 'Pin'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(detail.doubt.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {detailLoading || !detail ? (
            <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
          ) : (
            <div className="space-y-6">
              <div className="space-y-3 border-b border-slate-200 pb-5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {detail.doubt.is_pinned === 1 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                      <Pin className="w-3 h-3" /> Pinned
                    </span>
                  )}
                  <span
                    className={`font-semibold uppercase px-2 py-0.5 rounded ${
                      detail.doubt.status === 'solved'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-blue-50 text-blue-800 border border-blue-200'
                    }`}
                  >
                    {detail.doubt.status}
                  </span>
                  {detail.doubt.subject_name_en && (
                    <span className="text-slate-600 font-medium">
                      {pickLocale(locale, detail.doubt.subject_name_en, detail.doubt.subject_name_hi || detail.doubt.subject_name_en)}
                    </span>
                  )}
                  <span className="text-slate-400 font-mono-num">
                    · {detail.doubt.author_name} · {detail.doubt.views} views
                  </span>
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  {detail.doubt.title}
                </h2>
                <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed no-justify">
                  {detail.doubt.body}
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => handleVote(detail.doubt.id, 'doubt')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                      detail.doubt.has_voted
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span className="font-mono-num">{detail.doubt.upvotes}</span>
                    <span>{locale === 'hi' ? 'अपवोट' : 'Upvote'}</span>
                  </button>
                </div>
              </div>

              {/* Answers */}
              <div className="space-y-4">
                <h3 className="font-display text-base font-bold text-slate-900">
                  {detail.answers.length} {locale === 'hi' ? 'उत्तर' : detail.answers.length === 1 ? 'Answer' : 'Answers'}
                </h3>
                {detail.answers.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    {locale === 'hi'
                      ? 'अभी तक कोई उत्तर नहीं — पहला हल साझा करें!'
                      : 'No answers yet. Be the first to share a solution or shortcut!'}
                  </p>
                ) : (
                  detail.answers.map((ans) => (
                    <article
                      key={ans.id}
                      className={`p-4 rounded-xl border space-y-2.5 ${
                        ans.is_accepted
                          ? 'bg-emerald-50/60 border-emerald-300'
                          : ans.is_instructor_verified
                          ? 'bg-blue-50/40 border-blue-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">{ans.author_name}</span>
                          {ans.is_instructor_verified === 1 && (
                            <span className="inline-flex items-center gap-1 font-semibold text-blue-800 bg-blue-100 px-2 py-0.5 rounded">
                              <ShieldCheck className="w-3 h-3" />
                              {locale === 'hi' ? 'शिक्षक सत्यापित' : 'Verified Faculty'}
                            </span>
                          )}
                          {ans.is_accepted === 1 && (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                              <CheckCircle2 className="w-3 h-3" />
                              {locale === 'hi' ? 'सर्वश्रेष्ठ उत्तर' : 'Accepted Solution'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleVote(detail.doubt.id, 'answer', ans.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border font-semibold cursor-pointer ${
                              ans.has_voted
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span className="font-mono-num">{ans.upvotes}</span>
                          </button>
                          {detail.doubt.can_accept && ans.is_accepted === 0 && (
                            <button
                              type="button"
                              onClick={() => handleAccept(detail.doubt.id, ans.id)}
                              className="px-2.5 py-1 rounded border border-emerald-300 bg-white text-emerald-800 font-semibold hover:bg-emerald-50 cursor-pointer"
                            >
                              {locale === 'hi' ? 'सही मानें' : 'Mark Solved'}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed no-justify">
                        {ans.body}
                      </p>
                    </article>
                  ))
                )}
              </div>

              {/* Reply Box */}
              <form onSubmit={handleReplySubmit} className="pt-4 border-t border-slate-200 space-y-3">
                <h4 className="text-sm font-bold text-slate-900">
                  {locale === 'hi' ? 'अपना समाधान या ट्रिक लिखें' : 'Write Your Solution or Shortcut'}
                </h4>
                <textarea
                  rows={3}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  disabled={!user}
                  placeholder={
                    user
                      ? locale === 'hi'
                        ? 'चरणबद्ध हल लिखें...'
                        : 'Share a step-by-step explanation or memory trick...'
                      : locale === 'hi'
                      ? 'उत्तर देने के लिए साइन इन करें।'
                      : 'Sign in to post your answer and help fellow aspirants.'
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                />
                {replyMsg && <p className="text-xs font-medium text-emerald-700">{replyMsg}</p>}
                <button
                  type="submit"
                  disabled={replyBusy || (Boolean(user) && replyBody.trim().length < 6)}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-60 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {!user
                    ? locale === 'hi'
                      ? 'उत्तर देने के लिए साइन इन करें'
                      : 'Sign In to Answer'
                    : replyBusy
                    ? locale === 'hi'
                      ? 'भेजा जा रहा है...'
                      : 'Posting...'
                    : locale === 'hi'
                    ? 'उत्तर पोस्ट करें'
                    : 'Post Answer'}
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      {/* List & Filters */}
      {!selectedId && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'open', 'solved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                    statusFilter === st
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st === 'all'
                    ? locale === 'hi'
                      ? 'सभी'
                      : 'All'
                    : st === 'open'
                    ? locale === 'hi'
                      ? 'खुले प्रश्न'
                      : 'Open'
                    : locale === 'hi'
                    ? 'हल प्रश्न'
                    : 'Solved'}
                </button>
              ))}
              <select
                aria-label="Filter doubts by subject"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">{locale === 'hi' ? 'सभी विषय' : 'All Subjects'}</option>
                {subjects.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {pickLocale(locale, s.name_en, s.name_hi)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort doubts"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'recent' | 'votes' | 'unanswered')}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="recent">{locale === 'hi' ? 'नवीनतम' : 'Most Recent'}</option>
                <option value="votes">{locale === 'hi' ? 'सर्वाधिक अपवोट' : 'Top Voted'}</option>
                <option value="unanswered">{locale === 'hi' ? 'बिना उत्तर' : 'Unanswered First'}</option>
              </select>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={locale === 'hi' ? 'डाउट या टैग खोजें...' : 'Search doubts or tags...'}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 rounded-xl bg-slate-200/70 animate-pulse" />
              ))}
            </div>
          ) : doubts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              {locale === 'hi'
                ? 'कोई डाउट नहीं मिला। नया प्रश्न पूछने वाले पहले बनें!'
                : 'No matching doubts found. Ask a new question to get started!'}
            </div>
          ) : (
            <div className="space-y-3">
              {doubts.map((d) => (
                <article
                  key={d.id}
                  onClick={() => openDoubt(d.id)}
                  className="bg-white border border-slate-200 rounded-xl p-5 hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {d.is_pinned === 1 && (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          <Pin className="w-3 h-3" /> Pinned
                        </span>
                      )}
                      <span
                        className={`font-semibold uppercase px-2 py-0.5 rounded ${
                          d.status === 'solved'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {d.status}
                      </span>
                      {d.subject_name_en && (
                        <span className="font-semibold text-blue-700">
                          {pickLocale(locale, d.subject_name_en, d.subject_name_hi || d.subject_name_en)}
                        </span>
                      )}
                      {d.verified_answer_count > 0 && (
                        <span className="inline-flex items-center gap-1 text-blue-800 font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" /> Faculty Answered
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 leading-snug">
                      {d.title}
                    </h2>
                    <p className="text-xs text-slate-600 line-clamp-2 no-justify">{d.body}</p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {d.author_name} {d.tags ? `· ${d.tags}` : ''}
                    </p>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end gap-3 text-xs font-mono-num text-slate-600 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleVote(d.id, 'doubt');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                        d.has_voted
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      {d.upvotes}
                    </button>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                      {d.answer_count}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5 text-slate-400" />
                      {d.views}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
