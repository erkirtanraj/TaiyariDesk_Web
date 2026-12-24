import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  GraduationCap,
  Layers,
  Mail,
  MapPin,
  MessageSquare,
  Newspaper,
  Phone,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Target,
  User,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import {
  CARD_PALETTE,
  getCardPalette,
  resolveCatalogImage,
} from '../lib/catalogMedia';
import { formatExamDate, pickLocale, t } from '../lib/i18n';
import type {
  CmsPage,
  CourseSummaryItem,
  ExamCategory,
  ExamItem,
  Locale,
  SubjectDetailPayload,
  SubjectItem,
  TestSeriesItem,
} from '../types';
import type { AppView } from './Navbar';

interface ExamDirectoryProps {
  categories: ExamCategory[];
  locale: Locale;
  initialCategory?: string;
  initialQuery?: string;
  onNavigate: (view: AppView) => void;
}

export function ExamDirectory({
  categories,
  locale,
  initialCategory = 'all',
  initialQuery = '',
  onNavigate,
}: ExamDirectoryProps) {
  const [category, setCategory] = useState(initialCategory);
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ExamItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({
      category,
      q: query,
      page: String(page),
      limit: '9',
    });
    apiRequest<{
      items: ExamItem[];
      pagination: { page: number; totalPages: number; total: number };
    }>(`/api/public/exams?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotalPages(res.pagination.totalPages);
        setTotal(res.pagination.total);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category, query, page]);

  return (
    <main className="academic-bg-section min-h-[70vh]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12">
      {/* Eye-catching Exams Header Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#1d4ed8] via-[#1e3a8a] to-[#047857] text-white shadow-md mb-6">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="px-6 py-5 sm:px-8 sm:py-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0 backdrop-blur-xs">
              <BookOpen className="w-6 h-6 text-amber-200" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
                {locale === 'hi'
                  ? 'राष्ट्रीय एवं राज्य स्तरीय प्रतियोगी परीक्षाएं'
                  : 'National & State Competitive Examinations'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight mt-0.5">
                {t(locale, 'navExams')}
              </h1>
              <p className="text-sm text-blue-100 mt-1 max-w-2xl no-justify">
                {locale === 'hi'
                  ? `कुल ${total} परीक्षाएं डेटाबेस में उपलब्ध हैं। श्रेणी या नाम से खोजें।`
                  : `Showing ${total} active competitive examinations from the academic database.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-6 md:pl-6 md:border-l md:border-white/20 shrink-0">
            <div>
              <p className="text-[11px] font-medium text-blue-100/90 no-justify">
                {locale === 'hi' ? 'सक्रिय परीक्षाएं' : 'Active Exams'}
              </p>
              <p className="font-mono-num text-2xl font-bold text-white leading-tight">{total}</p>
            </div>
            <div className="h-8 w-px bg-white/20" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-medium text-blue-100/90 no-justify">
                {locale === 'hi' ? 'श्रेणियां' : 'Categories'}
              </p>
              <p className="font-mono-num text-2xl font-bold text-amber-200 leading-tight">
                {categories.length}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Search + Category Controls */}
      <div className="bg-white/95 border border-blue-200/80 rounded-xl p-4 mb-6 flex flex-col lg:flex-row gap-4 lg:items-center justify-between shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-blue-600 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="catalog-search" className="sr-only">
            {t(locale, 'searchPlaceholder')}
          </label>
          <input
            id="catalog-search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={t(locale, 'searchPlaceholder')}
            className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-700"
          />
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setCategory('all');
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
              category === 'all' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            {t(locale, 'allCategories')}
          </button>
          {categories.map((c, cIdx) => {
            const tabTone = getCardPalette(c.slug, cIdx);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategory(c.slug);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  category === c.slug ? tabTone.activeTab : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                {pickLocale(locale, c.name_en, c.name_hi)}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-44 rounded-xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="font-semibold text-slate-900">
            {locale === 'hi' ? 'कोई परीक्षा नहीं मिली।' : 'No examinations matched your filter.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('all');
              setPage(1);
            }}
            className="mt-4 px-4 py-2 text-sm font-semibold text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            {locale === 'hi' ? 'फ़िल्टर रीसेट करें' : 'Reset Filters'}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((exam, idx) => {
              const imgUrl = resolveCatalogImage({
                thumbnailUrl: exam.thumbnail_url,
                categorySlug: exam.category_slug,
                slug: exam.slug,
              });
              const imgKey = `dir-${exam.id}-${imgUrl}`;
              const tone = getCardPalette(exam.category_slug || exam.slug, idx);
              return (
                <article
                  key={exam.id}
                  className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md transition-all`}
                >
                  <div>
                    <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                    <div className="relative h-44 w-full bg-slate-900 overflow-hidden">
                      {!brokenImages[imgKey] ? (
                        <img
                          src={imgUrl}
                          alt={`${pickLocale(locale, exam.name_en, exam.name_hi)} — ${exam.conducting_body}`}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenImages((p) => ({ ...p, [imgKey]: true }))}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-800 text-slate-200 p-4">
                          <GraduationCap className="w-8 h-8 text-blue-400 mb-1.5" aria-hidden="true" />
                          <span className="font-display font-bold text-sm">{exam.short_code}</span>
                        </div>
                      )}
                      <div
                        className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent"
                        aria-hidden="true"
                      />
                      <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-2 text-white">
                        <div>
                          <p className={`text-[11px] font-semibold ${tone.eyebrow} no-justify`}>
                            {pickLocale(locale, exam.category_name_en, exam.category_name_hi)}
                            <span aria-hidden="true" className="mx-1.5 text-white/70">·</span>
                            <span className="text-white/95">{exam.exam_level}</span>
                          </p>
                          <h2 className="font-display text-lg font-bold text-white leading-tight mt-0.5">
                            {pickLocale(locale, exam.name_en, exam.name_hi)}
                          </h2>
                        </div>
                        <span className="font-mono-num text-[11px] font-semibold text-amber-300 shrink-0">
                          {exam.short_code}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 space-y-3.5">
                      <p className={`text-xs font-semibold ${tone.bodyLabel} inline-flex items-center gap-1.5 no-justify`}>
                        <Building2 className={`w-3.5 h-3.5 ${tone.bodyIcon} shrink-0`} aria-hidden="true" />
                        <span>{exam.conducting_body}</span>
                      </p>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {pickLocale(locale, exam.description_en, exam.description_hi)}
                      </p>

                      <dl className={`pt-3 border-t ${tone.divider} grid grid-cols-2 gap-x-3 gap-y-2 text-xs`}>
                        <div className="flex items-center gap-1.5 text-slate-800">
                          <Calendar className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                          <dd className="font-mono-num truncate">
                            {exam.upcoming_date
                              ? formatExamDate(exam.upcoming_date, locale)
                              : locale === 'hi'
                              ? 'शीघ्र घोषित'
                              : 'Date TBA'}
                          </dd>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-800">
                          <Award className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                          <dd className="truncate">{exam.exam_level}</dd>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <Layers className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                          <dd className="font-mono-num truncate">
                            {exam.subject_count ?? 0} {t(locale, 'subjectsLabel')}
                          </dd>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <Target className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                          <dd className="font-mono-num truncate">
                            {exam.topic_count ?? 0} {t(locale, 'topicsLabel')}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  <div className={`px-5 py-3.5 ${tone.footerBg} border-t flex items-center justify-between gap-3`}>
                    <span className={`text-xs font-semibold ${tone.footerMeta}`}>
                      {locale === 'hi' ? 'द्विभाषी पाठ्यक्रम' : 'Bilingual Syllabus'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate({ type: 'exam-detail', slug: exam.slug })}
                      className={`text-sm font-bold ${tone.ctaText} inline-flex items-center gap-1 whitespace-nowrap cursor-pointer`}
                    >
                      {t(locale, 'exploreSyllabus')}
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-between">
              <p className="text-sm text-slate-700 font-mono-num">
                Page {page} / {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3.5 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3.5 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
      </div>
    </main>
  );
}

export function ExamDetailView({
  slug,
  locale,
  onNavigate,
}: {
  slug: string;
  locale: Locale;
  onNavigate: (view: AppView) => void;
}) {
  const [exam, setExam] = useState<ExamItem | null>(null);
  const [syllabus, setSyllabus] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest<{ exam: ExamItem; syllabus: SubjectItem[] }>(`/api/public/exams/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!active) return;
        setExam(res.exam);
        setSyllabus(res.syllabus);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load examination.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="h-48 rounded-xl bg-slate-200/70 animate-pulse" />
      </main>
    );
  }

  if (error || !exam) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-slate-900 font-semibold">{error || 'Examination not found.'}</p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'exams' })}
            className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            {t(locale, 'backToExams')}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12">
      <div className="bg-white/95 border border-blue-200/80 rounded-2xl overflow-hidden shadow-md mb-8">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="bg-gradient-to-r from-[#1d4ed8] via-[#1e3a8a] to-[#047857] p-6 sm:p-8 text-white">
          <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
            {pickLocale(locale, exam.category_name_en, exam.category_name_hi)} · {exam.conducting_body} ·{' '}
            {exam.exam_level}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1.5">
            {pickLocale(locale, exam.name_en, exam.name_hi)}
          </h1>
          <p className="text-blue-100 mt-2.5 leading-relaxed text-sm sm:text-base no-justify">
            {pickLocale(locale, exam.description_en, exam.description_hi)}
          </p>
        </div>

        <div className="p-6 sm:p-8 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div className="flex items-center gap-3 p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80">
            <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs text-blue-900/75 font-medium">{t(locale, 'upcomingDate')}</p>
              <p className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatExamDate(exam.upcoming_date, locale)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
            <div className="w-9 h-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs text-emerald-900/75 font-medium">{t(locale, 'subjectsLabel')}</p>
              <p className="font-mono-num font-bold text-slate-900 mt-0.5">{syllabus.length}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3.5 rounded-xl bg-red-50/70 border border-red-200/80">
            <div className="w-9 h-9 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs text-red-900/75 font-medium">{t(locale, 'topicsLabel')}</p>
              <p className="font-mono-num font-bold text-slate-900 mt-0.5">
                {syllabus.reduce((sum, s) => sum + (s.topics?.length || 0), 0)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <h2 className="font-display text-2xl font-bold text-slate-900 mb-5 flex items-center gap-2.5">
        <Layers className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
        {t(locale, 'syllabusBreakdown')}
      </h2>

      {syllabus.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-slate-600 text-sm">
          {t(locale, 'noSubjectsYet')}
        </div>
      ) : (
        <div className="space-y-6">
          {syllabus.map((subj, idx) => {
            const tone = getCardPalette(undefined, idx);
            return (
              <section key={subj.id} className={`${tone.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                <div className={`p-5 sm:p-6 border-b ${tone.divider} flex flex-wrap items-start justify-between gap-3`}>
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      <span className={tone.bodyIcon}>{String(idx + 1).padStart(2, '0')}.</span>{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'subject-detail', slug: subj.slug })}
                        className="hover:text-blue-700 hover:underline text-left cursor-pointer"
                      >
                        {pickLocale(locale, subj.name_en, subj.name_hi)}
                      </button>
                    </h3>
                    <p className="text-sm text-slate-700 mt-1">
                      {pickLocale(locale, subj.description_en, subj.description_hi)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'subject-detail', slug: subj.slug })}
                    className={`text-xs font-bold ${tone.ctaText} inline-flex items-center gap-1 cursor-pointer shrink-0`}
                  >
                    {locale === 'hi' ? 'विषय विवरण' : 'View Subject'}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                {subj.topics && subj.topics.length > 0 ? (
                  <div className="overflow-x-auto bg-white/85">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className={`${tone.footerBg} text-xs font-semibold ${tone.bodyLabel} border-b`}>
                          <th className="py-2.5 px-6">{t(locale, 'topicsLabel')}</th>
                          <th className="py-2.5 px-6">{locale === 'hi' ? 'महत्व / भार' : 'Weightage'}</th>
                          <th className="py-2.5 px-6">{locale === 'hi' ? 'कठिनाई' : 'Difficulty'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {subj.topics.map((topic) => (
                          <tr key={topic.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-6 font-medium text-slate-900">
                              {pickLocale(locale, topic.name_en, topic.name_hi)}
                            </td>
                            <td className="py-3 px-6 text-slate-700 font-mono-num">
                              {topic.weightage_note || '—'}
                            </td>
                            <td className="py-3 px-6 text-slate-700">{topic.difficulty}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="p-5 text-sm text-slate-600">
                    {locale === 'hi' ? 'टॉपिक शीघ्र जोड़े जाएंगे।' : 'Topics coming soon.'}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
      </div>
    </main>
  );
}

export function SubjectDetailView({
  slug,
  locale,
  onNavigate,
}: {
  slug: string;
  locale: Locale;
  onNavigate: (view: AppView) => void;
}) {
  const [payload, setPayload] = useState<SubjectDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest<SubjectDetailPayload>(`/api/public/subjects/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!active) return;
        setPayload(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load subject.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="h-48 rounded-xl bg-slate-200/70 animate-pulse" />
      </main>
    );
  }

  if (error || !payload) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-slate-900 font-semibold">{error || 'Subject not found.'}</p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'exams' })}
            className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            {locale === 'hi' ? 'परीक्षा सूची देखें' : 'Browse Exams'}
          </button>
        </div>
      </main>
    );
  }

  const { subject, exams, topics, linkedCourses, linkedTestSeries } = payload;

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-8">
        <section className="bg-white/95 border border-blue-200/80 rounded-2xl overflow-hidden shadow-md">
          <div
            className="h-1 w-full"
            style={{
              background:
                'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="bg-gradient-to-r from-[#1e3a8a] via-[#1d4ed8] to-[#047857] p-6 sm:p-8 text-white">
            <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
              {subject.subject_code ? `${subject.subject_code} · ` : ''}
              {locale === 'hi' ? 'केंद्रीकृत विषय निर्देशिका' : 'Centralized Subject Hub'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
              {pickLocale(locale, subject.name_en, subject.name_hi)}
            </h1>
            <p className="text-blue-100 mt-2 text-sm sm:text-base max-w-3xl no-justify">
              {pickLocale(locale, subject.description_en, subject.description_hi)}
            </p>
          </div>
          <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-700 font-mono-num">
            <span>{exams.length} {locale === 'hi' ? 'संबद्ध परीक्षाएं' : 'Linked Exams'}</span>
            <span>{topics.length} {locale === 'hi' ? 'टॉपिक्स' : 'Syllabus Topics'}</span>
            <span>{linkedCourses.length} {locale === 'hi' ? 'कोर्स' : 'Courses'}</span>
            <span>{linkedTestSeries.length} {locale === 'hi' ? 'टेस्ट सीरीज़' : 'Test Series'}</span>
          </div>
        </section>

        {exams.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900">
              {locale === 'hi' ? 'संबद्ध प्रतियोगी परीक्षाएं' : 'Associated Examinations'}
            </h2>
            <div className="flex flex-wrap gap-2">
              {exams.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onNavigate({ type: 'exam-detail', slug: ex.slug })}
                  className="px-3.5 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                >
                  {pickLocale(locale, ex.name_en, ex.name_hi)}
                </button>
              ))}
            </div>
          </section>
        )}

        {topics.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {locale === 'hi' ? 'प्रमुख विषय टॉपिक' : 'Key Syllabus Topics'}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <th className="py-2.5 px-5">{locale === 'hi' ? 'टॉपिक' : 'Topic'}</th>
                    <th className="py-2.5 px-5">{locale === 'hi' ? 'महत्व' : 'Weightage'}</th>
                    <th className="py-2.5 px-5">{locale === 'hi' ? 'कठिनाई' : 'Difficulty'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {topics.map((tp) => (
                    <tr key={tp.id}>
                      <td className="py-3 px-5 font-medium text-slate-900">
                        {pickLocale(locale, tp.name_en, tp.name_hi)}
                      </td>
                      <td className="py-3 px-5 text-slate-600 font-mono-num">{tp.weightage_note || '—'}</td>
                      <td className="py-3 px-5 text-slate-600">{tp.difficulty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {linkedCourses.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900">
              {locale === 'hi' ? 'संबंधित ऑनलाइन कोर्स' : 'Related Online Courses'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {linkedCourses.map((c: CourseSummaryItem, idx: number) => {
                const tone = getCardPalette(c.category_slug || c.slug, idx);
                return (
                  <article key={c.id} className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between`}>
                    <div>
                      <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                      <div className="p-5 space-y-2">
                        <p className={`text-xs font-semibold ${tone.bodyLabel}`}>
                          {c.course_type.toUpperCase()} · {c.level}
                        </p>
                        <h3 className="font-display text-base font-bold text-slate-900">
                          {pickLocale(locale, c.title_en, c.title_hi)}
                        </h3>
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {pickLocale(locale, c.short_description_en, c.short_description_hi)}
                        </p>
                      </div>
                    </div>
                    <div className={`px-5 py-3 ${tone.footerBg} border-t flex items-center justify-between`}>
                      <span className="font-mono-num text-sm font-bold text-slate-900">
                        {c.course_type === 'free' ? (locale === 'hi' ? 'निःशुल्क' : 'Free') : `₹${c.discount_price_inr || c.price_inr}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'course-detail', slug: c.slug })}
                        className={`text-xs font-bold ${tone.ctaText} inline-flex items-center gap-1 cursor-pointer`}
                      >
                        {locale === 'hi' ? 'कोर्स देखें' : 'Preview Course'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {linkedTestSeries.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900">
              {locale === 'hi' ? 'संबंधित टेस्ट सीरीज़' : 'Related Test Series'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {linkedTestSeries.map((ts: TestSeriesItem, idx: number) => {
                const tone = getCardPalette(ts.exam_slug || ts.slug, idx);
                return (
                  <article key={ts.id} className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between`}>
                    <div>
                      <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                      <div className="p-5 space-y-1.5">
                        <p className={`text-xs font-semibold ${tone.bodyLabel}`}>
                          {pickLocale(locale, ts.exam_name_en, ts.exam_name_hi)} · {ts.test_count ?? 0} Tests
                        </p>
                        <h3 className="font-display text-base font-bold text-slate-900">
                          {pickLocale(locale, ts.title_en, ts.title_hi)}
                        </h3>
                      </div>
                    </div>
                    <div className={`px-5 py-3 ${tone.footerBg} border-t flex items-center justify-between`}>
                      <span className="font-mono-num text-sm font-bold text-slate-900">
                        {ts.is_paid ? `₹${ts.discount_price_inr || ts.price_inr}` : locale === 'hi' ? 'निःशुल्क' : 'Free'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'test-series-detail', slug: ts.slug })}
                        className={`text-xs font-bold ${tone.ctaText} inline-flex items-center gap-1 cursor-pointer`}
                      >
                        {locale === 'hi' ? 'टेस्ट सीरीज़ देखें' : 'View Details'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

export function CmsPageView({
  slug,
  locale,
}: {
  slug: string;
  locale: Locale;
  onNavigate?: (view: AppView) => void;
}) {
  const [page, setPage] = useState<CmsPage | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ page: CmsPage }>(`/api/public/pages/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (active) setPage(res.page);
      })
      .catch(() => {
        if (active) setPage(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12">
        <div className="h-56 bg-slate-200/70 rounded-xl animate-pulse" />
      </main>
    );
  }

  if (!page) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12">
        <p className="text-slate-700">Page not found.</p>
      </main>
    );
  }

  const body = pickLocale(locale, page.body_en, page.body_hi);

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12">
      <article className="bg-white/95 border border-blue-200/80 rounded-2xl overflow-hidden shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="bg-gradient-to-r from-[#1e3a8a] via-[#1d4ed8] to-[#047857] p-6 sm:p-8 text-white">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
              {slug === 'current-affairs' ? (
                <Newspaper className="w-6 h-6 text-amber-200" aria-hidden="true" />
              ) : page.page_type === 'legal' ? (
                <ShieldCheck className="w-6 h-6 text-amber-200" aria-hidden="true" />
              ) : (
                <FileText className="w-6 h-6 text-amber-200" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
                {page.page_type.toUpperCase()} · {locale === 'hi' ? 'द्विभाषी सीएमएस' : 'CMS Managed'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
                {pickLocale(locale, page.title_en, page.title_hi)}
              </h1>
              {page.excerpt_en && (
                <p className="text-sm sm:text-base text-blue-100 mt-2 no-justify">
                  {pickLocale(locale, page.excerpt_en, page.excerpt_hi)}
                </p>
              )}
            </div>
          </div>
        </div>
        <div className="p-6 sm:p-10 space-y-4 text-slate-700 leading-relaxed whitespace-pre-line">
          {body}
        </div>
      </article>
      </div>
    </main>
  );
}

export function ContactView({
  settings,
  locale,
}: {
  settings: Record<string, string>;
  locale: Locale;
  onNavigate?: (view: AppView) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [examInterest, setExamInterest] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/api/public/contact', {
        method: 'POST',
        body: { name, email, phone, exam_interest: examInterest, message },
      });
      setSubmitted(true);
      setName('');
      setEmail('');
      setPhone('');
      setExamInterest('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit inquiry.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-6">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-[#047857] via-[#1d4ed8] to-[#b91c1c] text-white shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="px-6 py-5 sm:px-8 sm:py-6 flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-6 h-6 text-amber-200" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
              {locale === 'hi' ? 'TaiyariDesk छात्र सहायता डेस्क' : 'TaiyariDesk Student Support Desk'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
              {t(locale, 'contactTitle')}
            </h1>
            <p className="text-blue-100 text-sm leading-relaxed mt-1 max-w-2xl no-justify">
              {t(locale, 'contactSubtitle')}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-5">
          <div className={`${CARD_PALETTE.blue.cardSurface} border rounded-xl overflow-hidden text-sm shadow-sm`}>
            <div className={`h-1 w-full ${CARD_PALETTE.blue.topBar}`} aria-hidden="true" />
            <div className="p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-900/75">Email</p>
                <p className="font-medium text-slate-900 no-justify">{settings.contact_email || 'support@taiyaridesk.in'}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-emerald-900/75">Helpline</p>
                <p className="font-mono-num font-medium text-slate-900 no-justify">
                  {settings.contact_phone || '+91 80024 19000'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-red-900/75">Office</p>
                <p className="text-slate-700">
                  {pickLocale(locale, settings.contact_address_en, settings.contact_address_hi)}
                </p>
              </div>
            </div>
            </div>
          </div>
        </div>

        <div className={`${CARD_PALETTE.green.cardSurface} border rounded-xl overflow-hidden shadow-sm lg:col-span-7`}>
          <div className={`h-1 w-full ${CARD_PALETTE.green.topBar}`} aria-hidden="true" />
          <div className="p-6 sm:p-8">
          {submitted ? (
            <div className="py-8 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <p className="font-semibold text-slate-900">{t(locale, 'contactSuccess')}</p>
              <button
                type="button"
                onClick={() => setSubmitted(false)}
                className="text-sm font-semibold text-blue-700 cursor-pointer"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="contact-name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="contact-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="contact-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone (Optional)
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="contact-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="contact-exam" className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Examination
                  </label>
                  <div className="relative">
                    <Target className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="contact-exam"
                      value={examInterest}
                      onChange={(e) => setExamInterest(e.target.value)}
                      placeholder="e.g. SSC CGL, RRB NTPC, JPSC"
                      className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
              <div>
                <label htmlFor="contact-message" className="block text-xs font-semibold text-slate-700 mb-1">
                  Message
                </label>
                <textarea
                  id="contact-message"
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="px-6 py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {busy ? 'Sending...' : t(locale, 'sendMessage')}
              </button>
            </form>
          )}
          </div>
        </div>
      </div>
      </div>
    </main>
  );
}
