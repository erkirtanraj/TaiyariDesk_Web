import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileQuestion,
  Layers,
  Lock,
  Play,
  Search,
  ShoppingCart,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { getCardPalette } from '../lib/catalogMedia';
import { pickLocale } from '../lib/i18n';
import type {
  AuthUser,
  ExamCategory,
  LeaderboardEntryItem,
  Locale,
  PublicTestSummary,
  SubjectItem,
  TestSeriesDetailPayload,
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
  const [selectedSubject, setSelectedSubject] = useState('');
  const [seriesTypeFilter, setSeriesTypeFilter] = useState('');
  const [paidFilter, setPaidFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [sortBy, setSortBy] = useState('popular');
  const [query, setQuery] = useState('');
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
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

  useEffect(() => {
    apiRequest<{ subjects: SubjectItem[] }>('/api/public/subjects')
      .then((res) => setSubjects(res.subjects || []))
      .catch(() => {});
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (selectedCat && selectedCat !== 'all') params.set('category', selectedCat);
      if (selectedSubject) params.set('subject', selectedSubject);
      if (seriesTypeFilter) params.set('type', seriesTypeFilter);
      if (paidFilter === 'free') params.set('is_paid', '0');
      if (paidFilter === 'paid') params.set('is_paid', '1');
      if (difficultyFilter) params.set('difficulty', difficultyFilter);
      if (languageFilter) params.set('language', languageFilter);
      if (sortBy) params.set('sort', sortBy);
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
  }, [selectedCat, selectedSubject, seriesTypeFilter, paidFilter, difficultyFilter, languageFilter, sortBy, query]);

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
          {categories.map((cat, cIdx) => {
            const tabTone = getCardPalette(cat.slug, cIdx);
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

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by subject"
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="">{locale === 'hi' ? 'सभी विषय' : 'All Subjects'}</option>
            {subjects.map((sub) => (
              <option key={sub.id} value={sub.slug}>
                {pickLocale(locale, sub.name_en, sub.name_hi)}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by access"
            value={paidFilter}
            onChange={(e) => setPaidFilter(e.target.value as 'all' | 'free' | 'paid')}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{locale === 'hi' ? 'सभी (निःशुल्क/पेड)' : 'All Access'}</option>
            <option value="free">{locale === 'hi' ? 'निःशुल्क' : 'Free'}</option>
            <option value="paid">{locale === 'hi' ? 'सशुल्क' : 'Paid'}</option>
          </select>
          <select
            aria-label="Filter by test series type"
            value={seriesTypeFilter}
            onChange={(e) => setSeriesTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="">{locale === 'hi' ? 'सभी प्रकार' : 'All Types'}</option>
            <option value="full_length">Full-Length</option>
            <option value="sectional">Sectional</option>
            <option value="chapter_wise">Chapter-Wise</option>
            <option value="pyq">Previous Year (PYQ)</option>
            <option value="daily_practice">Daily Practice</option>
          </select>
          <select
            aria-label="Filter by difficulty"
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="">{locale === 'hi' ? 'सभी कठिनाई' : 'All Difficulty'}</option>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
          <select
            aria-label="Filter by language"
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="">{locale === 'hi' ? 'सभी भाषाएं' : 'All Languages'}</option>
            <option value="Bilingual">Bilingual</option>
            <option value="English">English</option>
            <option value="Hindi">Hindi</option>
          </select>
          <select
            aria-label="Sort test series"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="popular">{locale === 'hi' ? 'लोकप्रिय' : 'Most Attempted'}</option>
            <option value="newest">{locale === 'hi' ? 'नवीनतम' : 'Newest'}</option>
            <option value="price_asc">{locale === 'hi' ? 'कीमत: कम से अधिक' : 'Price: Low to High'}</option>
            <option value="price_desc">{locale === 'hi' ? 'कीमत: अधिक से कम' : 'Price: High to Low'}</option>
          </select>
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
                          <button
                            type="button"
                            onClick={() => onNavigate({ type: 'test-series-detail', slug: s.slug })}
                            className="hover:text-blue-700 hover:underline text-left cursor-pointer"
                          >
                            {pickLocale(locale, s.title_en, s.title_hi)}
                          </button>
                        </h3>
                        <p className="text-sm text-slate-700 mt-1.5 max-w-3xl leading-relaxed">
                          {pickLocale(locale, s.description_en, s.description_hi)}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                          {s.difficulty && <span>{s.difficulty}</span>}
                          {s.language && <span>· {s.language}</span>}
                          {s.validity_days ? <span>· {s.validity_days}d validity</span> : null}
                          <button
                            type="button"
                            onClick={() => onNavigate({ type: 'test-series-detail', slug: s.slug })}
                            className={`font-bold ${tone.ctaText} inline-flex items-center gap-1 cursor-pointer ml-1`}
                          >
                            {locale === 'hi' ? 'पूरा विवरण देखें' : 'View Full Series'}
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="text-left md:text-right shrink-0 space-y-2">
                        {s.is_paid && !s.has_access ? (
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
                            {s.is_paid
                              ? locale === 'hi'
                                ? 'अनलॉक्ड एक्सेस'
                                : 'Unlocked Access'
                              : locale === 'hi'
                              ? 'निःशुल्क अभ्यास'
                              : 'Free Access'}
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

export function TestSeriesDetailView({
  slug,
  locale,
  user,
  onNavigate,
}: {
  slug: string;
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}) {
  const [payload, setPayload] = useState<TestSeriesDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [startingTestId, setStartingTestId] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<TestSeriesDetailPayload>(`/api/public/test-series/${encodeURIComponent(slug)}`);
      setPayload(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load test series.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleStartTest = async (testId: number, activeAttemptId?: number | null) => {
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    if (activeAttemptId) {
      onNavigate({ type: 'cbt', attemptId: activeAttemptId });
      return;
    }
    setStartingTestId(testId);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ attemptId: number }>(`/api/cbt/tests/${testId}/start`, { method: 'POST' });
      onNavigate({ type: 'cbt', attemptId: res.attemptId });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start mock test.');
    } finally {
      setStartingTestId(null);
    }
  };

  const handleBuy = async (seriesId: number) => {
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

  if (loading) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="h-56 rounded-2xl bg-slate-200/70 animate-pulse" />
      </main>
    );
  }

  if (!payload) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <p className="font-semibold text-slate-900">{errorMsg || 'Test series not found.'}</p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'test-series' })}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            {locale === 'hi' ? 'सभी टेस्ट सीरीज़ देखें' : 'Browse All Test Series'}
          </button>
        </div>
      </main>
    );
  }

  const { series, tests, offers } = payload;
  const effectivePrice = series.discount_price_inr > 0 ? series.discount_price_inr : series.price_inr;

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-8">
        <section className="overflow-hidden rounded-2xl bg-white/95 border border-blue-200/80 shadow-md">
          <div
            className="h-1 w-full"
            style={{
              background:
                'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="bg-gradient-to-r from-[#1e3a8a] via-[#1d4ed8] to-[#b91c1c] p-6 sm:p-8 text-white">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
              <div className="space-y-2 max-w-3xl">
                <p className="text-xs font-semibold text-amber-200 no-justify">
                  {pickLocale(locale, series.category_name_en, series.category_name_hi)} ·{' '}
                  {pickLocale(locale, series.exam_name_en, series.exam_name_hi)}
                  {series.subject_name_en ? ` · ${pickLocale(locale, series.subject_name_en, series.subject_name_hi || series.subject_name_en)}` : ''}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  {pickLocale(locale, series.title_en, series.title_hi)}
                </h1>
                <p className="text-sm sm:text-base text-blue-100 leading-relaxed no-justify">
                  {pickLocale(locale, series.description_en, series.description_hi)}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-blue-100 font-mono-num">
                  <span>{tests.length} {locale === 'hi' ? 'टेस्ट' : 'CBT Tests'}</span>
                  {series.difficulty && <span>· {series.difficulty}</span>}
                  {series.language && <span>· {series.language}</span>}
                  {series.validity_days ? <span>· {series.validity_days}d validity</span> : null}
                  {series.instructor_name && <span>· {series.instructor_name}</span>}
                </div>
              </div>

              <div className="bg-white text-slate-900 rounded-xl p-5 min-w-[240px] shrink-0 space-y-3 shadow-sm">
                {series.is_paid && !series.has_access ? (
                  <>
                    <div className="flex items-baseline gap-2 font-mono-num">
                      <span className="font-display text-3xl font-bold text-slate-900">₹{effectivePrice}</span>
                      {series.discount_price_inr > 0 && series.discount_price_inr < series.price_inr && (
                        <span className="text-sm text-slate-500 line-through">₹{series.price_inr}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuy(series.id)}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ShoppingCart className="w-4 h-4" />
                      {locale === 'hi' ? 'अभी खरीदें' : 'Buy Test Series'}
                    </button>
                  </>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-emerald-700 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      {series.is_paid
                        ? locale === 'hi'
                          ? 'अनलॉक्ड सीरीज़'
                          : 'Access Unlocked'
                        : locale === 'hi'
                        ? 'निःशुल्क टेस्ट सीरीज़'
                        : 'Free Test Series'}
                    </p>
                    <p className="text-xs text-slate-600">
                      {locale === 'hi' ? 'नीचे किसी भी पेपर से शुरू करें।' : 'Launch any paper below directly in CBT mode.'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {offers.length > 0 && (
            <div className="px-6 py-4 bg-emerald-50/60 border-t border-emerald-200/70 flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-emerald-900">{locale === 'hi' ? 'उपलब्ध ऑफ़र:' : 'Active Offers:'}</span>
              {offers.map((o) => (
                <button
                  key={o.code}
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(o.code).catch(() => {});
                    setCopiedCode(o.code);
                    setTimeout(() => setCopiedCode(null), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-emerald-300 rounded-md font-mono font-semibold text-emerald-800 cursor-pointer hover:bg-emerald-50"
                >
                  <Copy className="w-3 h-3" />
                  {o.code} ({o.discount_type === 'percentage' ? `${o.discount_value}% OFF` : `₹${Math.round(o.discount_value / 100)} OFF`})
                  {copiedCode === o.code && <span className="text-emerald-700">✓</span>}
                </button>
              ))}
            </div>
          )}
        </section>

        {errorMsg && (
          <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900">
              {locale === 'hi' ? 'शामिल CBT मॉक टेस्ट' : 'Included CBT Mock Tests'} ({tests.length})
            </h2>
            {series.passing_percentage ? (
              <span className="text-xs font-mono text-slate-600">
                Pass benchmark: {series.passing_percentage}%
              </span>
            ) : null}
          </div>

          {tests.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">
              {locale === 'hi' ? 'इस सीरीज़ में अभी कोई टेस्ट प्रकाशित नहीं है।' : 'No tests published in this series yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {tests.map((tItem, idx) => {
                const locked = !tItem.has_access && !tItem.is_free;
                return (
                  <div
                    key={tItem.id}
                    className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-500 font-mono-num">
                        #{String(idx + 1).padStart(2, '0')} · {tItem.test_type.toUpperCase()}
                        {tItem.is_free ? (
                          <span className="ml-2 text-emerald-700 font-bold">FREE</span>
                        ) : locked ? (
                          <span className="ml-2 text-amber-700 font-bold">LOCKED</span>
                        ) : (
                          <span className="ml-2 text-blue-700 font-bold">UNLOCKED</span>
                        )}
                      </p>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {pickLocale(locale, tItem.title_en, tItem.title_hi)}
                      </h3>
                      <p className="text-xs text-slate-600 font-mono-num">
                        {tItem.question_count} Qs · {tItem.total_marks} Marks ·{' '}
                        {formatMinutes(tItem.duration_seconds, locale)} · Pass: {tItem.passing_marks}
                        {typeof tItem.remaining_attempts === 'number' && !locked && (
                          <> · {tItem.remaining_attempts}/{tItem.max_attempts} attempts left</>
                        )}
                        {tItem.best_score !== null && tItem.best_score !== undefined && (
                          <> · Best: {tItem.best_score}/{tItem.total_marks}</>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {locked ? (
                        <button
                          type="button"
                          onClick={() => handleBuy(series.id)}
                          className="px-4 py-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          {locale === 'hi' ? 'अनलॉक करने के लिए खरीदें' : 'Buy to Unlock'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={startingTestId === tItem.id || (tItem.remaining_attempts === 0 && !tItem.active_attempt_id)}
                          onClick={() => handleStartTest(tItem.id, tItem.active_attempt_id)}
                          className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {startingTestId === tItem.id
                            ? 'Starting...'
                            : tItem.active_attempt_id
                            ? locale === 'hi'
                              ? 'टेस्ट जारी रखें'
                              : 'Resume CBT'
                            : locale === 'hi'
                            ? 'टेस्ट शुरू करें'
                            : 'Start Test'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
