import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileQuestion,
  Layers,
  Play,
  Search,
  ShoppingCart,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { CARD_PALETTE, getCardPalette, resolveCategoryAccent } from '../lib/catalogMedia';
import { pickLocale } from '../lib/i18n';
import type {
  AuthUser,
  ExamCategory,
  LeaderboardEntryItem,
  Locale,
  PublicTestSummary,
  TestSeriesItem,
} from '../types';
import type { AppView } from './Navbar';

interface TestSeriesCatalogProps {
  categories: ExamCategory[];
  locale: Locale;
  user: AuthUser | null;
  initialCategory?: string;
  onNavigate: (view: AppView) => void;
}

function formatMinutes(seconds: number, locale: Locale): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return locale === 'hi' ? `${mins} मिनट` : `${mins} mins`;
}

function formatDurationClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TestSeriesCatalog({
  categories,
  locale,
  user,
  initialCategory = 'all',
  onNavigate,
}: TestSeriesCatalogProps) {
  const [selectedCat, setSelectedCat] = useState(initialCategory);
  const [query, setQuery] = useState('');
  const [series, setSeries] = useState<TestSeriesItem[]>([]);
  const [freeTests, setFreeTests] = useState<PublicTestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingTestId, setStartingTestId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Leaderboard drawer state
  const [lbModal, setLbModal] = useState<{
    testTitle: string;
    rankingStatus: string;
    totalParticipants: number;
    entries: LeaderboardEntryItem[];
  } | null>(null);
  const [lbLoading, setLbLoading] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (selectedCat && selectedCat !== 'all') params.set('category', selectedCat);
      if (query.trim()) params.set('q', query.trim());
      const res = await apiRequest<{ series: TestSeriesItem[]; freeTests: PublicTestSummary[] }>(
        `/api/public/test-series?${params.toString()}`
      );
      setSeries(res.series);
      setFreeTests(res.freeTests);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load test series.');
    } finally {
      setLoading(false);
    }
  }, [selectedCat, query]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const handleStartTest = async (testId: number) => {
    setErrorMsg('');
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    setStartingTestId(testId);
    try {
      const res = await apiRequest<{ attemptId: number; resumed: boolean }>(
        `/api/cbt/tests/${testId}/start`,
        { method: 'POST' }
      );
      onNavigate({ type: 'cbt', attemptId: res.attemptId });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start mock test.');
    } finally {
      setStartingTestId(null);
    }
  };

  const handleBuyTestSeries = async (seriesId: number) => {
    setErrorMsg('');
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    try {
      await apiRequest('/api/cart/items', {
        method: 'POST',
        body: { product_type: 'test_series', product_id: seriesId },
      });
      onNavigate({ type: 'checkout' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add test series to cart.');
    }
  };

  const handleOpenLeaderboard = async (testId: number) => {
    setLbLoading(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{
        test: { title_en: string; title_hi: string };
        rankingStatus: string;
        totalParticipants: number;
        entries: LeaderboardEntryItem[];
      }>(`/api/public/leaderboard/${testId}`);
      setLbModal({
        testTitle: pickLocale(locale, res.test.title_en, res.test.title_hi),
        rankingStatus: res.rankingStatus,
        totalParticipants: res.totalParticipants,
        entries: res.entries,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Leaderboard is currently unavailable.');
    } finally {
      setLbLoading(false);
    }
  };

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-8">
      {/* Eye-catching Header Banner & Search */}
      <section className="overflow-hidden rounded-2xl bg-white/95 border border-blue-200/80 shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="bg-gradient-to-r from-[#1e3a8a] via-[#1d4ed8] to-[#b91c1c] px-6 py-5 sm:px-8 sm:py-6 text-white">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="max-w-2xl flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0 backdrop-blur-xs">
                <ClipboardCheck className="w-6 h-6 text-amber-200" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
                  {locale === 'hi'
                    ? 'कंप्यूटर आधारित टेस्ट (CBT) इंजन · द्विभाषी हिंदी/अंग्रेज़ी'
                    : 'Computer Based Test (CBT) Engine · Bilingual EN / HI'}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5 text-balance">
                  {locale === 'hi'
                    ? 'ऑनलाइन टेस्ट सीरीज़ और निःशुल्क मॉक टेस्ट'
                    : 'Online Test Series & Free CBT Mock Tests'}
                </h1>
                <p className="text-sm text-blue-100 mt-1.5 leading-relaxed no-justify">
                  {locale === 'hi'
                    ? 'वास्तविक परीक्षा इंटरफ़ेस, सर्वर-नियंत्रित टाइमर, निगेटिव मार्किंग, विस्तृत हल और ऑल-इंडिया रैंक के साथ अभ्यास करें।'
                    : 'Practice with real exam interface, server-authoritative timer, accurate negative marking, bilingual solutions, and All-India ranking.'}
                </p>
              </div>
            </div>

            <div className="relative w-full lg:w-80 shrink-0">
              <Search
                className="w-4 h-4 text-blue-700 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search test series"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  locale === 'hi' ? 'SSC, रेलवे, CTET, JSSC खोजें...' : 'Search SSC, RRB, CTET, JSSC...'
                }
                className="w-full pl-10 pr-4 py-2.5 text-sm text-slate-900 bg-white border border-white/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-300 shadow-xs"
              />
            </div>
          </div>
        </div>

        {/* Category Segmented Filter */}
        <div className="px-6 py-3.5 sm:px-8 flex flex-wrap items-center justify-between gap-3 bg-white/95">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSelectedCat('all')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer transition-colors ${
              selectedCat === 'all' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            {locale === 'hi' ? 'सभी श्रेणियां' : 'All Categories'}
          </button>
          {categories.map((cat) => {
            const tabTone = CARD_PALETTE[resolveCategoryAccent(cat.slug)];
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCat(cat.slug)}
                className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer transition-colors ${
                  selectedCat === cat.slug
                    ? tabTone.activeTab
                    : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                {pickLocale(locale, cat.name_en, cat.name_hi)}
              </button>
            );
          })}
        </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex flex-wrap items-center justify-between gap-3"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'store' })}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer shrink-0"
            >
              {locale === 'hi' ? 'प्लान व स्टोर देखें' : 'View Plans & Store'}
            </button>
          </div>
        )}
      </section>

      {/* Live Free Mock Tests Strip */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
              {locale === 'hi' ? 'तुरंत शुरू करने के लिए निःशुल्क मॉक टेस्ट' : 'Free CBT Mock Tests Ready to Attempt'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {locale === 'hi'
                ? 'विज्ञापन-मुक्त CBT परीक्षा कक्ष · तुरंत परिणाम और विस्तृत व्याख्या'
                : 'Zero-distraction CBT exam room · Instant scoring, Chart.js analytics & bilingual solutions'}
            </p>
          </div>
          {!user && (
            <button
              type="button"
              onClick={() => onNavigate({ type: 'auth', mode: 'register' })}
              className="text-sm font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              {locale === 'hi' ? 'निःशुल्क छात्र खाता बनाएं' : 'Create Free Student Account'}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-44 rounded-xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : freeTests.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No free mock tests published yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {freeTests.map((test, idx) => {
              const tone = getCardPalette(test.exam_name_en || test.title_en, idx);
              return (
                <article
                  key={test.id}
                  className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md transition-all`}
                >
                  <div>
                    <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                    <div className="p-6">
                      <p className={`text-xs font-semibold ${tone.bodyLabel}`}>
                        {pickLocale(locale, test.exam_name_en || '', test.exam_name_hi || '')}
                        <span aria-hidden="true" className="mx-1.5 opacity-60">·</span>
                        <span className="text-emerald-700 font-bold">
                          {locale === 'hi' ? 'निःशुल्क मॉक' : 'Free CBT Mock'}
                        </span>
                        <span aria-hidden="true" className="mx-1.5 opacity-60">·</span>
                        <span className="text-slate-600 font-medium">
                          {test.negative_marking ? 'Negative Marking On' : 'No Negative Marking'}
                        </span>
                      </p>
                      <h3 className="font-display text-lg font-bold text-slate-900 mt-1.5">
                        {pickLocale(locale, test.title_en, test.title_hi)}
                      </h3>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-700 font-mono-num">
                        <span className="inline-flex items-center gap-1">
                          <FileQuestion className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                          {test.question_count} Questions
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Award className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                          {test.total_marks} Marks
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
                          {formatMinutes(test.duration_seconds, locale)}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Users className={`w-3.5 h-3.5 ${tone.bodyIcon}`} aria-hidden="true" />
                          {test.submission_count} Attempts
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={`px-6 py-3.5 ${tone.footerBg} border-t flex flex-wrap items-center justify-between gap-3`}>
                    <button
                      type="button"
                      onClick={() => handleOpenLeaderboard(test.id)}
                      disabled={lbLoading}
                      className={`text-xs font-bold ${tone.ctaText} inline-flex items-center gap-1.5 cursor-pointer`}
                    >
                      <Trophy className="w-3.5 h-3.5 text-amber-600" />
                      {locale === 'hi' ? 'लीडरबोर्ड देखें' : 'View Leaderboard'}
                    </button>

                    <button
                      type="button"
                      disabled={startingTestId === test.id}
                      onClick={() => handleStartTest(test.id)}
                      className={`px-4 py-2 text-sm font-semibold ${tone.ctaButton} rounded-lg inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer shadow-xs`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {startingTestId === test.id
                        ? locale === 'hi'
                          ? 'प्रारंभ हो रहा है...'
                          : 'Launching...'
                        : user
                        ? locale === 'hi'
                          ? 'टेस्ट शुरू करें'
                          : 'Start Mock Test'
                        : locale === 'hi'
                        ? 'शुरू करने के लिए साइन इन करें'
                        : 'Sign In to Start'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Published Test Series Directory */}
      <section className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            {locale === 'hi' ? 'प्रकाशित परीक्षा टेस्ट सीरीज़' : 'Published Test Series Packages'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {locale === 'hi'
              ? 'प्रत्येक टेस्ट सीरीज़ एडमिन पैनल द्वारा संचालित है और इसमें अनुभागीय व पूर्ण लंबाई के टेस्ट शामिल हैं।'
              : 'Dynamic test series curated by TaiyariDesk faculty with full-length and sectional CBT papers.'}
          </p>
        </div>

        {!loading && series.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No matching test series found for your filter.
          </div>
        ) : (
          <div className="space-y-5">
            {series.map((s, idx) => {
              const tone = getCardPalette(s.category_name_en || s.exam_name_en || s.title_en, idx);
              return (
                <article
                  key={s.id}
                  className={`${tone.cardSurface} border rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-all`}
                >
                  <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                  <div className="p-6 space-y-5">
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                      <div>
                        <p className={`text-xs font-semibold ${tone.bodyLabel}`}>
                          {pickLocale(locale, s.category_name_en, s.category_name_hi)}
                          <span aria-hidden="true" className="mx-1.5 opacity-60">·</span>
                          {pickLocale(locale, s.exam_name_en, s.exam_name_hi)}
                          <span aria-hidden="true" className="mx-1.5 opacity-60">·</span>
                          <span className="font-mono-num">{s.tests.length} Tests</span>
                        </p>
                        <h3 className="font-display text-xl font-bold text-slate-900 mt-1">
                          {pickLocale(locale, s.title_en, s.title_hi)}
                        </h3>
                        <p className="text-sm text-slate-700 mt-1.5 max-w-3xl leading-relaxed">
                          {pickLocale(locale, s.description_en, s.description_hi)}
                        </p>
                      </div>
                      <div className="text-left md:text-right shrink-0 space-y-2">
                        {s.is_paid ? (
                          <>
                            <div>
                              <p className="font-mono-num text-xl font-bold text-slate-900">
                                ₹{s.discount_price_inr || s.price_inr}
                              </p>
                              {s.discount_price_inr > 0 && s.discount_price_inr < s.price_inr && (
                                <p className="text-xs text-slate-500 line-through font-mono-num">₹{s.price_inr}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleBuyTestSeries(s.id)}
                              className={`px-3.5 py-1.5 text-xs font-semibold ${tone.ctaButton} rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs`}
                            >
                              <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                              {locale === 'hi' ? 'टेस्ट सीरीज़ खरीदें' : 'Buy Test Series'}
                            </button>
                          </>
                        ) : (
                          <p className="text-sm font-bold text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            {locale === 'hi' ? 'निःशुल्क अभ्यास' : 'Free Access'}
                          </p>
                        )}
                      </div>
                    </div>

                    {s.tests.length > 0 && (
                      <div className={`border-t ${tone.divider} pt-3 divide-y divide-slate-200/70`}>
                        {s.tests.map((tItem) => (
                          <div
                            key={tItem.id}
                            className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div>
                              <p className="text-sm font-semibold text-slate-900">
                                {pickLocale(locale, tItem.title_en, tItem.title_hi)}
                              </p>
                              <p className="text-xs text-slate-600 font-mono-num mt-0.5">
                                {tItem.question_count} Qs · {tItem.total_marks} Marks ·{' '}
                                {formatMinutes(tItem.duration_seconds, locale)} · Pass: {tItem.passing_marks} Marks
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenLeaderboard(tItem.id)}
                                className={`text-xs font-semibold ${tone.ctaText} inline-flex items-center gap-1 cursor-pointer`}
                              >
                                <Trophy className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                                {locale === 'hi' ? 'रैंक सूची' : 'Ranks'}
                              </button>
                              <button
                                type="button"
                                disabled={startingTestId === tItem.id}
                                onClick={() => handleStartTest(tItem.id)}
                                className={`px-3.5 py-1.5 text-xs font-semibold ${tone.ctaButton} rounded-lg inline-flex items-center gap-1.5 cursor-pointer shadow-xs`}
                              >
                                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                                {startingTestId === tItem.id
                                  ? 'Starting...'
                                  : locale === 'hi'
                                  ? 'मॉक दें'
                                  : 'Attempt Now'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Public Leaderboard Modal */}
      {lbModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Examination Leaderboard"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <Trophy className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-blue-700">
                    All-India Leaderboard · {lbModal.rankingStatus} Ranking ({lbModal.totalParticipants} Participants)
                  </p>
                  <h3 className="font-display text-lg font-bold text-slate-900 mt-0.5">{lbModal.testTitle}</h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close leaderboard"
                onClick={() => setLbModal(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto">
              {lbModal.entries.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  No submissions recorded yet. Be the first candidate to set a benchmark score!
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500">
                        <th className="py-2 pr-3">Rank</th>
                        <th className="py-2 px-3">Candidate</th>
                        <th className="py-2 px-3 text-right">Score</th>
                        <th className="py-2 px-3 text-right">Accuracy</th>
                        <th className="py-2 px-3 text-right">Percentile</th>
                        <th className="py-2 pl-3 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lbModal.entries.map((row) => (
                        <tr key={`${row.rank_position}-${row.display_name}`}>
                          <td className="py-2.5 pr-3 font-mono-num font-bold text-slate-900">#{row.rank_position}</td>
                          <td className="py-2.5 px-3 font-medium text-slate-800">{row.display_name}</td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-emerald-700">
                            {row.final_score}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">{row.accuracy}%</td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-blue-700">{row.percentile}%</td>
                          <td className="py-2.5 pl-3 text-right font-mono-num text-slate-500">
                            {formatDurationClock(row.time_taken_seconds)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </main>
  );
}
