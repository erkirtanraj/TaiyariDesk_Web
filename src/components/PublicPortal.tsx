import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  ClipboardCheck,
  Compass,
  FileText,
  Globe,
  GraduationCap,
  HelpCircle,
  Layers,
  Mail,
  MapPin,
  Newspaper,
  Phone,
  PhoneCall,
  PlayCircle,
  Quote,
  Search,
  ShieldCheck,
  Target,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { resolveCatalogImage } from '../lib/catalogMedia';
import { formatExamDate, pickLocale, t } from '../lib/i18n';
import type { CatalogPreview, Locale, PublicBootstrap } from '../types';
import type { AppView } from './Navbar';

interface PublicPortalProps {
  bootstrap: PublicBootstrap;
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
  onNavigate: (view: AppView) => void;
}

const HERO_IMAGE_URL = '/src/assets/images/hero_exam_prep_1796658834628.jpg';

export function PublicPortal({ bootstrap, locale, onChangeLocale, onNavigate }: PublicPortalProps) {
  const [heroQuery, setHeroQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [catalogTab, setCatalogTab] = useState<CatalogPreview['item_type']>('test_series');
  const [openFaqId, setOpenFaqId] = useState<number | null>(bootstrap.faqs[0]?.id ?? null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const settings = bootstrap.settings;
  const brandName = settings.brand_name || 'TaiyariDesk';
  const tagline = pickLocale(locale, settings.brand_tagline_en, settings.brand_tagline_hi);

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    onNavigate({ type: 'exams', initialQuery: heroQuery.trim() });
  };

  const filteredPopularExams =
    selectedCat === 'all'
      ? bootstrap.popularExams
      : bootstrap.popularExams.filter((ex) => ex.category_slug === selectedCat);

  const filteredCatalog = bootstrap.catalogPreviews.filter((item) => item.item_type === catalogTab);

  const sectionOrder = bootstrap.sections;

  const renderSection = (sectionKey: string) => {
    const sec = sectionOrder.find((s) => s.section_key === sectionKey);
    if (!sec) return null;
    const title = pickLocale(locale, sec.title_en, sec.title_hi);
    const subtitle = pickLocale(locale, sec.subtitle_en, sec.subtitle_hi);
    const ctaLabel = pickLocale(locale, sec.cta_label_en, sec.cta_label_hi);

    switch (sectionKey) {
      case 'hero':
        return (
          <section key="hero" className="academic-bg-hero border-b border-slate-200">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-14 lg:pb-16">
              {/* Utility strip: Tagline + Bilingual Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-8 border-b border-slate-100">
                <p className="text-sm font-medium text-slate-600">
                  {brandName} <span aria-hidden="true" className="mx-1.5 text-slate-300">/</span> {tagline}
                </p>

                <div
                  role="group"
                  aria-label="Language switcher"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                >
                  <Globe className="w-3.5 h-3.5 text-slate-500 ml-2 mr-1" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => onChangeLocale('en')}
                    aria-pressed={locale === 'en'}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      locale === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLocale('hi')}
                    aria-pressed={locale === 'hi'}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      locale === 'hi' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    हिन्दी
                  </button>
                </div>
              </div>

              {/* Balanced 2-Column Hero Split */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch pt-10">
                <div className="lg:col-span-7 flex flex-col justify-between gap-8">
                  <div className="space-y-5">
                    <h1 className="font-display text-balance text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12]">
                      {title}
                    </h1>
                    <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                      {subtitle}
                    </p>
                  </div>

                  {/* Functional Exam Search Bar */}
                  <div className="space-y-4">
                    <form onSubmit={handleHeroSearch} className="flex flex-col sm:flex-row gap-3">
                      <label htmlFor="hero-exam-search" className="sr-only">
                        {t(locale, 'searchPlaceholder')}
                      </label>
                      <div className="relative flex-1">
                        <Search
                          className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="hero-exam-search"
                          type="search"
                          value={heroQuery}
                          onChange={(e) => setHeroQuery(e.target.value)}
                          placeholder={t(locale, 'searchPlaceholder')}
                          className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                        />
                      </div>
                      <button
                        type="submit"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-6 py-3 text-sm font-semibold text-white rounded-lg hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Search className="w-4 h-4" aria-hidden="true" />
                        {t(locale, 'searchButton')}
                      </button>
                    </form>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'auth', mode: 'register' })}
                        className="font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        {ctaLabel}
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'exams' })}
                        className="text-red-700 hover:text-red-800 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <BookOpen className="w-4 h-4" aria-hidden="true" />
                        {t(locale, 'navExams')} ({bootstrap.stats.exams})
                      </button>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500">
                        SSC · Railway · Teaching · JSSC · JPSC
                      </span>
                    </div>
                  </div>
                </div>

                {/* Editorial 16:9 Photo Frame */}
                <div className="lg:col-span-5">
                  <div className="h-64 sm:h-80 lg:h-full w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    {!brokenImages[HERO_IMAGE_URL] ? (
                      <img
                        src={HERO_IMAGE_URL}
                        alt="Competitive exam student studying bilingual notes at TaiyariDesk"
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenImages((p) => ({ ...p, [HERO_IMAGE_URL]: true }))}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-slate-100 text-slate-600">
                        <BookOpen className="w-10 h-10 text-blue-700 mb-3" />
                        <p className="font-display font-semibold text-slate-900">{brandName}</p>
                        <p className="text-sm mt-1">{tagline}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Full-Width 4-Column RGB KPI Strip Below Hero Split */}
              <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                <div className="rgb-kpi-blue rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs sm:text-sm font-medium text-slate-600 no-justify">
                      {t(locale, 'categoriesLabel')}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl sm:text-3xl font-bold mt-1.5">
                      {bootstrap.stats.categories}
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-9 h-9 rounded-lg flex items-center justify-center shrink-0">
                    <Layers className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="rgb-kpi-green rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs sm:text-sm font-medium text-slate-600 no-justify">
                      {t(locale, 'examsLabel')}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl sm:text-3xl font-bold mt-1.5">
                      {bootstrap.stats.exams}
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-9 h-9 rounded-lg flex items-center justify-center shrink-0">
                    <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="rgb-kpi-red rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs sm:text-sm font-medium text-slate-600 no-justify">
                      {t(locale, 'subjectsLabel')}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl sm:text-3xl font-bold mt-1.5">
                      {bootstrap.stats.subjects}
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-9 h-9 rounded-lg flex items-center justify-center shrink-0">
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="rgb-kpi-blue rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs sm:text-sm font-medium text-slate-600 no-justify">
                      {t(locale, 'topicsLabel')}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl sm:text-3xl font-bold mt-1.5">
                      {bootstrap.stats.topics}
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-9 h-9 rounded-lg flex items-center justify-center shrink-0">
                    <Target className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>
          </section>
        );

      case 'popular_exams':
        return (
          <section key="popular_exams" className="py-16 academic-bg-section border-b border-slate-200">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
                <div className="max-w-2xl">
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance flex items-center gap-2.5">
                    <Compass className="w-6 h-6 text-blue-700 shrink-0" aria-hidden="true" />
                    <span>{title}</span>
                  </h2>
                  <p className="text-slate-700 mt-2">{subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'exams' })}
                  className="text-sm font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {ctaLabel}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Interactive Category Filter Segmented Control */}
              <div className="responsive-scroll-row mb-8">
                <div className="inline-flex items-center gap-1.5 p-1 bg-white/90 border border-slate-200/80 rounded-lg shadow-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedCat('all')}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedCat === 'all'
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t(locale, 'allCategories')}
                  </button>
                  {bootstrap.categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCat(cat.slug)}
                      className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedCat === cat.slug
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {pickLocale(locale, cat.name_en, cat.name_hi)} ({cat.exam_count ?? 0})
                    </button>
                  ))}
                </div>
              </div>

              {/* Exam Cards with Domain Photography & Complete Current Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredPopularExams.map((exam) => {
                  const imgUrl = resolveCatalogImage({ categorySlug: exam.category_slug, slug: exam.slug });
                  const imgKey = `exam-${exam.id}-${imgUrl}`;
                  return (
                    <article
                      key={exam.id}
                      className="bg-white/95 border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md hover:border-blue-300 transition-all"
                    >
                      <div>
                        {/* Card Visual Header with Measured Contrast Scrim */}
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
                            className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent"
                            aria-hidden="true"
                          />
                          <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-2 text-white">
                            <div>
                              <p className="text-[11px] font-medium text-slate-200 no-justify">
                                {pickLocale(locale, exam.category_name_en, exam.category_name_hi)}
                                <span aria-hidden="true" className="mx-1.5">·</span>
                                {exam.exam_level}
                              </p>
                              <h3 className="font-display text-lg font-bold text-white leading-tight mt-0.5">
                                {pickLocale(locale, exam.name_en, exam.name_hi)}
                              </h3>
                            </div>
                            <span className="font-mono-num text-[11px] font-semibold text-amber-300 shrink-0">
                              {exam.short_code}
                            </span>
                          </div>
                        </div>

                        {/* All Current Available Details */}
                        <div className="p-5 space-y-3.5">
                          <p className="text-xs font-medium text-slate-500 inline-flex items-center gap-1.5 no-justify">
                            <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                            <span>{exam.conducting_body}</span>
                          </p>
                          <p className="text-sm text-slate-600 leading-relaxed">
                            {pickLocale(locale, exam.description_en, exam.description_hi)}
                          </p>

                          <dl className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Calendar className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                              <dd className="font-mono-num truncate">
                                {exam.upcoming_date
                                  ? formatExamDate(exam.upcoming_date, locale)
                                  : locale === 'hi'
                                  ? 'शीघ्र घोषित'
                                  : 'Date TBA'}
                              </dd>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Award className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                              <dd className="truncate">{exam.exam_level}</dd>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-600">
                              <Layers className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                              <dd className="font-mono-num truncate">
                                {exam.subject_count ?? 0} {t(locale, 'subjectsLabel')}
                              </dd>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-600">
                              <Target className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                              <dd className="font-mono-num truncate">
                                {exam.topic_count ?? 0} {t(locale, 'topicsLabel')}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      </div>

                      <div className="px-5 py-3.5 bg-slate-50/90 border-t border-slate-100 flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-slate-500">
                          {locale === 'hi' ? 'द्विभाषी पाठ्यक्रम' : 'Bilingual Syllabus'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigate({ type: 'exam-detail', slug: exam.slug })}
                          className="text-sm font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {t(locale, 'exploreSyllabus')}
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case 'featured_catalog':
        return (
          <section id="featured-catalog" key="featured_catalog" className="py-16 bg-white border-b border-slate-200">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
                <div className="max-w-2xl">
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance flex items-center gap-2.5">
                    <GraduationCap className="w-6 h-6 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>{title}</span>
                  </h2>
                  <p className="text-slate-600 mt-2">{subtitle}</p>
                </div>

                {/* Interactive Segmented Control */}
                <div className="responsive-scroll-row">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        ['test_series', t(locale, 'tabTestSeries'), ClipboardCheck],
                        ['course', t(locale, 'tabCourses'), GraduationCap],
                        ['free_mock', t(locale, 'tabFreeMocks'), PlayCircle],
                        ['study_material', t(locale, 'tabStudyNotes'), FileText],
                      ] as Array<[CatalogPreview['item_type'], string, typeof ClipboardCheck]>
                    ).map(([key, label, TabIcon]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCatalogTab(key)}
                        className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                          catalogTab === key
                            ? 'bg-emerald-700 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <TabIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredCatalog.map((item) => {
                  const thumbUrl = resolveCatalogImage({ slug: item.exam_slug || item.title_en });
                  const imgKey = `cat-preview-${item.id}`;
                  return (
                    <article
                      key={item.id}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md transition-all"
                    >
                      <div>
                        <div className="relative h-36 w-full bg-slate-900 overflow-hidden">
                          {!brokenImages[imgKey] ? (
                            <img
                              src={thumbUrl}
                              alt={pickLocale(locale, item.title_en, item.title_hi)}
                              referrerPolicy="no-referrer"
                              onError={() => setBrokenImages((p) => ({ ...p, [imgKey]: true }))}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-slate-800 text-slate-200">
                              <BookOpen className="w-7 h-7 text-emerald-400" aria-hidden="true" />
                            </div>
                          )}
                          <div
                            className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/25 to-transparent"
                            aria-hidden="true"
                          />
                          <p className="absolute left-4 bottom-2.5 text-[11px] font-medium text-slate-100 no-justify">
                            {item.access_type}
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            {locale === 'hi' ? `${item.phase_tag} मॉड्यूल` : `${item.phase_tag} Rollout`}
                          </p>
                        </div>
                        <div className="p-5">
                          <h3 className="font-display text-base font-bold text-slate-900">
                            {pickLocale(locale, item.title_en, item.title_hi)}
                          </h3>
                          <p className="text-sm text-slate-600 mt-2">
                            {pickLocale(locale, item.meta_en, item.meta_hi)}
                          </p>
                        </div>
                      </div>
                      <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() =>
                            item.item_type === 'test_series' || item.item_type === 'free_mock'
                              ? onNavigate({ type: 'test-series' })
                              : item.item_type === 'course' || item.item_type === 'study_material'
                              ? onNavigate({ type: 'courses' })
                              : item.exam_slug
                              ? onNavigate({ type: 'exam-detail', slug: item.exam_slug })
                              : onNavigate({ type: 'exams' })
                          }
                          className="text-sm font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          {item.item_type === 'test_series' || item.item_type === 'free_mock'
                            ? locale === 'hi'
                              ? 'लाइव मॉक टेस्ट देखें'
                              : 'Open Live CBT Tests'
                            : item.item_type === 'course' || item.item_type === 'study_material'
                            ? locale === 'hi'
                              ? 'कोर्स व नोट्स देखें'
                              : 'Explore Live Courses'
                            : t(locale, 'exploreSyllabus')}
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case 'upcoming_exams':
        return (
          <section key="upcoming_exams" className="py-16 bg-slate-50 border-b border-slate-200">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="max-w-2xl mb-8">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance flex items-center gap-2.5">
                  <Calendar className="w-6 h-6 text-red-600 shrink-0" aria-hidden="true" />
                  <span>{title}</span>
                </h2>
                <p className="text-slate-600 mt-2">{subtitle}</p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3.5 px-5">{t(locale, 'examsLabel')}</th>
                      <th className="py-3.5 px-5">{t(locale, 'conductingBody')}</th>
                      <th className="py-3.5 px-5">{t(locale, 'examLevel')}</th>
                      <th className="py-3.5 px-5">{t(locale, 'upcomingDate')}</th>
                      <th className="py-3.5 px-5 text-right">{t(locale, 'exploreSyllabus')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {bootstrap.upcomingExams.map((exam) => (
                      <tr key={exam.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-semibold text-slate-900">
                            {pickLocale(locale, exam.name_en, exam.name_hi)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {pickLocale(locale, exam.category_name_en, exam.category_name_hi)}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-slate-700">{exam.conducting_body}</td>
                        <td className="py-3.5 px-5 text-slate-600">{exam.exam_level}</td>
                        <td className="py-3.5 px-5 font-mono-num text-slate-900">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                            {formatExamDate(exam.upcoming_date, locale)}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => onNavigate({ type: 'exam-detail', slug: exam.slug })}
                            className="text-sm font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            {ctaLabel}
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        );

      case 'faculty':
        return (
          <section key="faculty" className="py-16 bg-white border-b border-slate-200">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="max-w-2xl mb-10">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance flex items-center gap-2.5">
                  <Users className="w-6 h-6 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>{title}</span>
                </h2>
                <p className="text-slate-600 mt-2">{subtitle}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {bootstrap.instructors.map((inst) => (
                  <article
                    key={inst.id}
                    className="border border-slate-200 rounded-xl overflow-hidden bg-white flex flex-col"
                  >
                    <div className="aspect-square w-full bg-slate-100 overflow-hidden">
                      {inst.avatar_url && !brokenImages[inst.avatar_url] ? (
                        <img
                          src={inst.avatar_url}
                          alt={pickLocale(locale, inst.name_en, inst.name_hi)}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenImages((p) => ({ ...p, [inst.avatar_url]: true }))}
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-slate-200 text-slate-700 font-display text-2xl font-bold">
                          {inst.name_en.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="p-6 flex-1 flex flex-col">
                      <p className="text-xs font-medium text-slate-500 inline-flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                        <span>
                          {inst.experience_years} {locale === 'hi' ? 'वर्ष अनुभव' : 'Years Experience'} ·{' '}
                          {inst.qualification}
                        </span>
                      </p>
                      <h3 className="font-display text-lg font-bold text-slate-900 mt-1.5">
                        {pickLocale(locale, inst.name_en, inst.name_hi)}
                      </h3>
                      <p className="text-sm font-medium text-blue-700 mt-1">
                        {pickLocale(locale, inst.specialization_en, inst.specialization_hi)}
                      </p>
                      <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                        {pickLocale(locale, inst.bio_en, inst.bio_hi)}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        );

      case 'testimonials':
        return (
          <section key="testimonials" className="bg-slate-950 text-slate-100">
            <div className="rgb-accent-bar" aria-hidden="true" />
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
                <div className="max-w-2xl">
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white text-balance tracking-wide flex items-center gap-2.5">
                    <Trophy className="w-6 h-6 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{title}</span>
                  </h2>
                  <p className="text-slate-300 mt-2">{subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'auth', mode: 'register' })}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-600 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer self-start md:self-auto"
                >
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  {ctaLabel}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {bootstrap.testimonials.map((item) => (
                  <blockquote
                    key={item.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-6"
                  >
                    <div className="space-y-3">
                      <Quote className="w-5 h-5 text-blue-400 opacity-80" aria-hidden="true" />
                      <p className="text-sm text-slate-200 leading-relaxed">
                        “{pickLocale(locale, item.quote_en, item.quote_hi)}”
                      </p>
                    </div>
                    <footer className="pt-4 border-t border-slate-800 space-y-1">
                      <p className="font-semibold text-white text-sm no-justify">{item.student_name}</p>
                      <p className="text-xs text-emerald-400 font-medium inline-flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{item.exam_cleared} · {item.rank_or_result}</span>
                      </p>
                      <p className="text-xs text-slate-400 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                        <span>{item.location}</span>
                      </p>
                    </footer>
                  </blockquote>
                ))}
              </div>
            </div>
          </section>
        );

      case 'faq':
        return (
          <section key="faq" className="py-16 bg-white">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="mb-8">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance flex items-center gap-2.5">
                  <HelpCircle className="w-6 h-6 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>{title}</span>
                </h2>
                <p className="text-slate-600 mt-2">{subtitle}</p>
              </div>

              <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                {bootstrap.faqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div key={faq.id} className="py-4">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full flex items-center justify-between gap-4 text-left py-1 cursor-pointer"
                      >
                        <span className="font-semibold text-slate-900 text-sm sm:text-base">
                          {pickLocale(locale, faq.question_en, faq.question_hi)}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                      {isOpen && (
                        <p className="mt-3 text-sm text-slate-600 leading-relaxed pr-8">
                          {pickLocale(locale, faq.answer_en, faq.answer_hi)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <main>
      {sectionOrder.map((sec) => renderSection(sec.section_key))}
    </main>
  );
}

interface FooterProps {
  bootstrap: PublicBootstrap;
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
  onNavigate: (view: AppView) => void;
}

export function Footer({ bootstrap, locale, onChangeLocale, onNavigate }: FooterProps) {
  const s = bootstrap.settings;
  const brandName = s.brand_name || 'TaiyariDesk';
  const tagline = pickLocale(locale, s.brand_tagline_en, s.brand_tagline_hi);
  const showRgbBar = s.show_rgb_bar !== '0';

  return (
    <footer className="site-footer-themed">
      {showRgbBar && <div className="rgb-accent-bar" aria-hidden="true" />}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
            </span>
            <p className="font-display text-lg font-bold text-white no-justify">{brandName}</p>
          </div>
          <p className="text-sm opacity-80 no-justify">{tagline}</p>
          <p className="text-xs opacity-75 no-justify inline-flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
            {s.domain_name || 'taiyaridesk.in'}
          </p>
          <div className="pt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeLocale('en')}
              className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                locale === 'en'
                  ? 'border-white text-white font-semibold'
                  : 'border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onChangeLocale('hi')}
              className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                locale === 'hi'
                  ? 'border-white text-white font-semibold'
                  : 'border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              हिन्दी
            </button>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white mb-3">{t(locale, 'footerQuickLinks')}</h3>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'courses' })}
                className="hover:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <GraduationCap className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                {t(locale, 'navCourses')}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'exams' })}
                className="hover:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                {t(locale, 'navExams')}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'page', slug: 'current-affairs' })}
                className="hover:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <Newspaper className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                {t(locale, 'navCurrentAffairs')}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'verify-certificate' })}
                className="hover:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <Award className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                {locale === 'hi' ? 'प्रमाणपत्र सत्यापन' : 'Verify Certificate'}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'contact' })}
                className="hover:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
                {t(locale, 'navContact')}
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white mb-3">{t(locale, 'footerLegal')}</h3>
          <ul className="space-y-2 text-sm">
            {['privacy-policy', 'terms-and-conditions', 'refund-policy', 'disclaimer'].map((slug) => {
              const p = bootstrap.pages.find((x) => x.slug === slug);
              return (
                <li key={slug}>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'page', slug })}
                    className="hover:text-white inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                    {p ? pickLocale(locale, p.title_en, p.title_hi) : slug}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2.5 text-sm">
          <h3 className="text-sm font-semibold text-white mb-3">{t(locale, 'footerContact')}</h3>
          <p className="text-slate-400 flex items-center gap-2 no-justify">
            <Mail className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
            <span>{s.contact_email || 'support@taiyaridesk.in'}</span>
          </p>
          <p className="text-slate-400 font-mono-num flex items-center gap-2 no-justify">
            <Phone className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{s.contact_phone || '+91 80024 19000'}</span>
          </p>
          <p className="text-xs text-slate-400 leading-relaxed flex items-start gap-2">
            <MapPin className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{pickLocale(locale, s.contact_address_en, s.contact_address_hi)}</span>
          </p>
        </div>
      </div>

      <div className="border-t border-slate-800 py-5 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
        <p>© {new Date().getFullYear()} {brandName}. All rights reserved.</p>
        <p>{tagline}</p>
      </div>
    </footer>
  );
}
