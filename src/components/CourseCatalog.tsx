import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Globe,
  GraduationCap,
  Lock,
  Play,
  Search,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest, getAuthToken } from '../lib/api';
import {
  CARD_PALETTE,
  getCardPalette,
  resolveCatalogImage,
  resolveCategoryAccent,
} from '../lib/catalogMedia';
import { pickLocale } from '../lib/i18n';
import type {
  AuthUser,
  CourseCategoryItem,
  CourseDetailPayload,
  CourseSummaryItem,
  Locale,
} from '../types';
import type { AppView } from './Navbar';

export async function downloadAuthenticatedBlob(url: string, fallbackName: string): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error) msg = String(errJson.error);
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
}

// ===========================================================================
// 1. PUBLIC COURSE CATALOG
// ===========================================================================

interface CourseCatalogProps {
  locale: Locale;
  initialCategory?: string;
  onNavigate: (view: AppView) => void;
}

export function CourseCatalog({ locale, initialCategory, onNavigate }: CourseCatalogProps) {
  const [categories, setCategories] = useState<CourseCategoryItem[]>([]);
  const [courses, setCourses] = useState<CourseSummaryItem[]>([]);
  const [selectedCat, setSelectedCat] = useState(initialCategory || 'all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [langFilter, setLangFilter] = useState('all');
  const [levelFilter, setLevelFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const loadCourses = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        category: selectedCat,
        type: typeFilter,
        language: langFilter,
        level: levelFilter,
        q: query,
      });
      const res = await apiRequest<{
        categories: CourseCategoryItem[];
        courses: CourseSummaryItem[];
      }>(`/api/public/courses?${params.toString()}`);
      setCategories(res.categories);
      setCourses(res.courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load courses.');
    } finally {
      setLoading(false);
    }
  }, [selectedCat, typeFilter, langFilter, levelFilter, query]);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#047857] via-[#1e3a8a] to-[#1d4ed8] text-white shadow-md">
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
              <GraduationCap className="w-6 h-6 text-amber-200" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wide text-amber-200 no-justify">
                {locale === 'hi' ? 'ऑनलाइन कोचिंग एवं एलएमएस' : 'Online Coaching & Structured LMS'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
                {locale === 'hi' ? 'प्रतियोगी परीक्षा कोर्स कैटलॉग' : 'Competitive Exam Courses'}
              </h1>
              <p className="text-sm text-blue-100 max-w-2xl no-justify">
                {locale === 'hi'
                  ? 'SSC, रेलवे, CTET/JTET, JSSC/JPSC और बैंकिंग के लिए द्विभाषी वीडियो बैच, सुरक्षित पीडीएफ नोट्स, लाइव डाउट क्लासेस और सीबीटी अभ्यास।'
                  : 'Bilingual video batches, protected chapter PDF handbooks, graded assignments, live doubt classes, and integrated Phase 2 CBT practice tests.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'verify-certificate' })}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-900 bg-white rounded-lg hover:bg-amber-50 transition-colors cursor-pointer self-start md:self-auto shrink-0 shadow-xs"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            {locale === 'hi' ? 'प्रमाणपत्र सत्यापित करें' : 'Verify Certificate'}
          </button>
        </div>
      </section>

      {/* Category Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedCat('all')}
          className={`px-3.5 py-2 text-sm font-semibold rounded-lg border transition-colors cursor-pointer ${
            selectedCat === 'all'
              ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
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
              className={`px-3.5 py-2 text-sm font-semibold rounded-lg border transition-colors cursor-pointer ${
                selectedCat === cat.slug
                  ? tabTone.activeTab
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {pickLocale(locale, cat.name_en, cat.name_hi)}
            </button>
          );
        })}
      </div>

      {/* Search & Facet Controls */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative md:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label={locale === 'hi' ? 'कोर्स खोजें' : 'Search courses'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              locale === 'hi'
                ? 'SSC CGL, RRB NTPC, CTET, JPSC कोर्स खोजें...'
                : 'Search SSC CGL, RRB NTPC, CTET, JPSC courses...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          aria-label="Filter by pricing type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">{locale === 'hi' ? 'सभी प्रकार (निःशुल्क/सशुल्क)' : 'All Types (Free & Paid)'}</option>
          <option value="free">{locale === 'hi' ? 'निःशुल्क कोर्स' : 'Free Courses'}</option>
          <option value="paid">{locale === 'hi' ? 'सशुल्क बैच' : 'Paid Batches'}</option>
          <option value="subscription">{locale === 'hi' ? 'सब्सक्रिप्शन' : 'Subscription'}</option>
        </select>
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Filter by language"
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
            className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{locale === 'hi' ? 'भाषा' : 'Language'}</option>
            <option value="bilingual">Bilingual</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </select>
          <select
            aria-label="Filter by level"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">{locale === 'hi' ? 'स्तर' : 'Level'}</option>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-60 bg-white border border-slate-200 rounded-xl p-6 animate-pulse" />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {locale === 'hi' ? 'कोई कोर्स नहीं मिला' : 'No matching courses found'}
          </h2>
          <p className="text-sm text-slate-600">
            {locale === 'hi'
              ? 'कृपया खोज शब्द या फ़िल्टर बदलकर पुनः प्रयास करें।'
              : 'Try adjusting your category, pricing type, or search filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map((course, idx) => {
            const isFree = course.course_type === 'free';
            const hasDiscount =
              !isFree && course.discount_price_inr > 0 && course.discount_price_inr < course.price_inr;
            const enrolled = course.my_enrollment_status === 'active' || course.my_enrollment_status === 'completed';
            const imgUrl = resolveCatalogImage({
              thumbnailUrl: course.thumbnail_url,
              categorySlug: course.category_slug,
              slug: course.slug,
            });
            const imgKey = `course-${course.id}-${imgUrl}`;
            const tone = getCardPalette(course.category_slug || course.slug, idx);

            return (
              <article
                key={course.id}
                className={`${tone.cardSurface} border rounded-xl overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md transition-all`}
              >
                <div>
                  <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                  {/* Course Cover Image with Measured Contrast Scrim */}
                  <div className="relative h-48 w-full bg-slate-900 overflow-hidden">
                    {!brokenImages[imgKey] ? (
                      <img
                        src={imgUrl}
                        alt={pickLocale(locale, course.title_en, course.title_hi)}
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenImages((p) => ({ ...p, [imgKey]: true }))}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-800 text-slate-200 p-4">
                        <GraduationCap className="w-9 h-9 text-emerald-400 mb-2" aria-hidden="true" />
                        <span className="font-display font-semibold text-sm text-center">
                          {pickLocale(locale, course.category_name_en, course.category_name_hi)}
                        </span>
                      </div>
                    )}
                    <div
                      className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/50 to-slate-950/10"
                      aria-hidden="true"
                    />
                    <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-2 text-white">
                      <div className="drop-shadow-xs">
                        <p className={`text-[11px] font-semibold tracking-wide ${tone.eyebrow} no-justify`}>
                          {pickLocale(locale, course.category_name_en, course.category_name_hi)}
                          <span aria-hidden="true" className="mx-1.5 text-white/70">·</span>
                          <span className="text-white/95">{course.level}</span>
                        </p>
                        <h2 className="font-display text-lg font-bold text-white leading-snug mt-0.5">
                          <button
                            type="button"
                            onClick={() => onNavigate({ type: 'course-detail', slug: course.slug })}
                            className="text-left hover:text-amber-300 transition-colors cursor-pointer"
                          >
                            {pickLocale(locale, course.title_en, course.title_hi)}
                          </button>
                        </h2>
                      </div>
                    </div>
                  </div>

                  {/* All Current Available Course Details */}
                  <div className="p-5 space-y-4">
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {pickLocale(locale, course.short_description_en, course.short_description_hi)}
                    </p>

                    <dl className={`pt-3 border-t ${tone.divider} grid grid-cols-2 gap-x-3 gap-y-2 text-xs`}>
                      <div className="flex items-center gap-1.5 text-slate-800">
                        <BookOpen className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                        <dd className="font-mono-num truncate">
                          {course.lesson_count || 0}{' '}
                          {locale === 'hi' ? 'पाठ' : (course.lesson_count || 0) === 1 ? 'Lesson' : 'Lessons'}
                        </dd>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-800">
                        <FileText className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                        <dd className="font-mono-num truncate">
                          {course.material_count || 0} {(course.material_count || 0) === 1 ? 'PDF' : 'PDFs'}
                        </dd>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-800">
                        <Video className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                        <dd className="font-mono-num truncate">
                          {course.live_class_count || 0} {locale === 'hi' ? 'लाइव सत्र' : 'Live Classes'}
                        </dd>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-800">
                        <Clock className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                        <dd className="font-mono-num truncate">{course.duration_label}</dd>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-700">
                        <Globe className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                        <dd className="truncate uppercase">{course.language}</dd>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-700">
                        <Users className={`w-3.5 h-3.5 ${tone.bodyIcon} shrink-0`} aria-hidden="true" />
                        <dd className="font-mono-num truncate">
                          {course.enrolled_count || 0} {locale === 'hi' ? 'छात्र' : 'Learners'}
                        </dd>
                      </div>
                    </dl>

                    <p className={`text-xs ${tone.bodyLabel} font-medium flex items-center gap-1.5 pt-2.5 border-t ${tone.divider} no-justify`}>
                      <GraduationCap className={`w-3.5 h-3.5 ${tone.bodyIcon} shrink-0`} aria-hidden="true" />
                      <span>
                        {locale === 'hi' ? 'शिक्षक:' : 'Faculty:'}{' '}
                        <span className="font-semibold text-slate-900">
                          {pickLocale(locale, course.instructor_name_en, course.instructor_name_hi)}
                        </span>
                      </span>
                    </p>
                  </div>
                </div>

                <div className={`px-5 py-4 ${tone.footerBg} border-t flex items-center justify-between gap-4`}>
                  <div>
                    {isFree ? (
                      <span className="font-display text-lg font-bold text-emerald-800">
                        {locale === 'hi' ? 'निःशुल्क (FREE)' : 'Free'}
                      </span>
                    ) : (
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="font-display text-xl font-bold text-slate-900">
                          ₹{hasDiscount ? course.discount_price_inr : course.price_inr}
                        </span>
                        {hasDiscount && (
                          <span className="text-xs text-slate-500 line-through">₹{course.price_inr}</span>
                        )}
                        <span className="text-xs uppercase text-slate-600">
                          {course.course_type === 'subscription' ? '/ plan' : ''}
                        </span>
                      </div>
                    )}
                    {enrolled && (
                      <p className="text-xs font-semibold text-emerald-800 flex items-center gap-1 mt-0.5 no-justify">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {locale === 'hi' ? 'नामांकित' : 'Enrolled'}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        enrolled
                          ? { type: 'learn', slug: course.slug }
                          : { type: 'course-detail', slug: course.slug }
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold ${tone.ctaButton} rounded-lg cursor-pointer whitespace-nowrap shrink-0 shadow-xs`}
                  >
                    {enrolled
                      ? locale === 'hi'
                        ? 'अध्ययन जारी रखें'
                        : 'Continue Learning'
                      : locale === 'hi'
                      ? 'कोर्स देखें'
                      : 'View Course'}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      </div>
    </main>
  );
}

// ===========================================================================
// 2. COURSE DETAIL VIEW (WITH SEO METADATA, JSON-LD & CURRICULUM PREVIEW)
// ===========================================================================

interface CourseDetailViewProps {
  slug: string;
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}

export function CourseDetailView({ slug, locale, user, onNavigate }: CourseDetailViewProps) {
  const [data, setData] = useState<CourseDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [openSubjects, setOpenSubjects] = useState<Record<number, boolean>>({});

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<CourseDetailPayload>(`/api/public/courses/${encodeURIComponent(slug)}`);
      setData(res);
      if (res.curriculum[0]) {
        setOpenSubjects({ [res.curriculum[0].id]: true });
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load course.' });
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  // Inject dynamic SEO title, canonical link, meta description & Schema.org Course JSON-LD
  useEffect(() => {
    if (!data?.seo) return;
    const prevTitle = document.title;
    document.title = data.seo.metaTitle;

    let metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && data.seo.metaDescription) {
      metaDesc.setAttribute('content', data.seo.metaDescription);
    }

    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = data.seo.canonicalUrl;

    const scriptId = 'taiyaridesk-course-jsonld';
    let ldScript = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!ldScript) {
      ldScript = document.createElement('script');
      ldScript.id = scriptId;
      ldScript.type = 'application/ld+json';
      document.head.appendChild(ldScript);
    }
    ldScript.textContent = JSON.stringify(data.seo.jsonLd);

    return () => {
      document.title = prevTitle;
      const existing = document.getElementById(scriptId);
      if (existing) existing.remove();
    };
  }, [data]);

  const handleEnroll = async () => {
    if (!data) return;
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    setEnrolling(true);
    setMsg(null);
    try {
      if (data.course.course_type !== 'free') {
        await apiRequest('/api/cart/items', {
          method: 'POST',
          body: { product_type: 'course', product_id: data.course.id },
        });
        onNavigate({ type: 'checkout' });
        return;
      }
      await apiRequest(`/api/student/courses/${data.course.id}/enroll`, { method: 'POST' });
      setMsg({
        type: 'ok',
        text:
          locale === 'hi'
            ? 'नामांकन सफल रहा! अब आप सभी पाठ और सुरक्षित पीडीएफ खोल सकते हैं।'
            : 'Enrolled successfully! Opening your structured lesson workspace.',
      });
      await loadDetail();
      onNavigate({ type: 'learn', slug: data.course.slug });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Enrollment could not be completed.' });
    } finally {
      setEnrolling(false);
    }
  };

  if (loading) {
    return (
      <main className="max-w-7xl mx-auto px-4 py-12">
        <p className="text-sm text-slate-500">{locale === 'hi' ? 'कोर्स विवरण लोड हो रहा है...' : 'Loading course details...'}</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-12 space-y-4">
        <p className="text-sm text-red-700">{msg?.text || 'Course not found.'}</p>
        <button
          type="button"
          onClick={() => onNavigate({ type: 'courses' })}
          className="text-sm font-semibold text-blue-700 cursor-pointer"
        >
          ← Back to Courses
        </button>
      </main>
    );
  }

  const { course, curriculum, enrollmentAccessible, progress, liveClasses, materials, certificate } = data;
  const isFree = course.course_type === 'free';
  const hasDiscount = !isFree && course.discount_price_inr > 0 && course.discount_price_inr < course.price_inr;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <button type="button" onClick={() => onNavigate({ type: 'home' })} className="hover:text-slate-900 cursor-pointer">
          {locale === 'hi' ? 'होम' : 'Home'}
        </button>
        <span>/</span>
        <button type="button" onClick={() => onNavigate({ type: 'courses' })} className="hover:text-slate-900 cursor-pointer">
          {locale === 'hi' ? 'कोर्स' : 'Courses'}
        </button>
        <span>/</span>
        <span className="text-slate-800 font-medium">{pickLocale(locale, course.title_en, course.title_hi)}</span>
      </nav>

      {/* Hero Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        <div className="lg:col-span-2 space-y-6">
          <div
            className="relative bg-slate-900 text-white rounded-2xl overflow-hidden border border-slate-800"
            style={{
              backgroundImage: `linear-gradient(135deg, rgba(15, 23, 42, 0.90) 0%, rgba(15, 23, 42, 0.78) 60%, rgba(30, 58, 138, 0.78) 100%), url('${resolveCatalogImage({
                thumbnailUrl: course.thumbnail_url,
                categorySlug: course.category_slug,
                slug: course.slug,
              })}')`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            <div className="p-6 sm:p-8 space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-200 font-mono">
                <span className="text-amber-300 font-semibold">
                  {pickLocale(locale, course.category_name_en, course.category_name_hi)}
                </span>
                <span>·</span>
                <span>{course.level}</span>
                <span>·</span>
                <span>{course.language.toUpperCase()}</span>
                <span>·</span>
                <span>{course.duration_label}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-white">
                {pickLocale(locale, course.title_en, course.title_hi)}
              </h1>
              <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
                {pickLocale(locale, course.description_en, course.description_hi)}
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-5 text-xs text-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-amber-300" />
                  {pickLocale(locale, course.instructor_name_en, course.instructor_name_hi)}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Clock className="w-4 h-4 text-sky-300" />
                  {course.starts_at || 'Open Enrollment'}
                </span>
                {course.certificate_enabled === 1 && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <Award className="w-4 h-4" />
                    {locale === 'hi' ? 'सत्यापित प्रमाणपत्र शामिल' : 'Verified Certificate Included'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Learning Outcomes & Prerequisites */}
          <section className={`${CARD_PALETTE.green.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
            <div className={`h-1 w-full ${CARD_PALETTE.green.topBar}`} aria-hidden="true" />
            <div className="p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900">
              {locale === 'hi' ? 'इस कोर्स में आप क्या सीखेंगे' : 'What Students Will Learn'}
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700">
              {course.what_you_learn.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            {course.prerequisites.length > 0 && (
              <div className={`pt-4 border-t ${CARD_PALETTE.green.divider}`}>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-900/75 mb-2">
                  {locale === 'hi' ? 'आवश्यक योग्यता / पूर्व-अपेक्षाएं' : 'Prerequisites'}
                </h3>
                <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
                  {course.prerequisites.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            </div>
          </section>

          {/* 5-Level Curriculum Accordion */}
          <section className={`${CARD_PALETTE.blue.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
            <div className={`h-1 w-full ${CARD_PALETTE.blue.topBar}`} aria-hidden="true" />
            <div className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {locale === 'hi'
                  ? 'पाठ्यक्रम संरचना (विषय → मॉड्यूल → अध्याय → पाठ)'
                  : 'Course Curriculum (Subjects → Modules → Chapters → Lessons)'}
              </h2>
            </div>

            <div className="space-y-3">
              {curriculum.map((subj) => {
                const isOpen = Boolean(openSubjects[subj.id]);
                return (
                  <div key={subj.id} className="border border-slate-200 rounded-lg overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setOpenSubjects((prev) => ({ ...prev, [subj.id]: !isOpen }))}
                      aria-expanded={isOpen}
                      className="w-full px-4 py-3 bg-slate-50 flex items-center justify-between text-left cursor-pointer hover:bg-slate-100"
                    >
                      <div className="flex items-center gap-2">
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4 text-slate-600" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-600" />
                        )}
                        <span className="font-semibold text-sm text-slate-900">
                          {pickLocale(locale, subj.title_en, subj.title_hi)}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {subj.lesson_count} {locale === 'hi' ? 'पाठ' : 'lessons'}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="p-4 space-y-4 bg-white">
                        {subj.modules.map((mod) => (
                          <div key={mod.id} className="space-y-2.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-blue-700">
                              {pickLocale(locale, mod.title_en, mod.title_hi)}
                            </p>
                            {mod.chapters.map((ch) => (
                              <div key={ch.id} className="pl-3 border-l border-slate-200 space-y-2">
                                <p className="text-sm font-semibold text-slate-800">
                                  {pickLocale(locale, ch.title_en, ch.title_hi)}
                                </p>
                                <div className="space-y-1.5">
                                  {ch.lessons.map((lesson) => (
                                    <div
                                      key={lesson.id}
                                      className="flex flex-wrap items-center justify-between gap-2 py-2 px-3 rounded-lg bg-slate-50 border border-slate-100 text-sm"
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        {lesson.lesson_type === 'youtube' || lesson.lesson_type === 'video' ? (
                                          <Video className="w-4 h-4 text-blue-600 shrink-0" />
                                        ) : (
                                          <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                                        )}
                                        <span className="text-slate-800 truncate">
                                          {pickLocale(locale, lesson.title_en, lesson.title_hi)}
                                        </span>
                                        <span className="text-xs text-slate-400 font-mono">
                                          {Math.round(lesson.duration_seconds / 60)}m
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {lesson.can_access ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onNavigate({ type: 'learn', slug: course.slug, lessonId: lesson.id })
                                            }
                                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                                          >
                                            <Play className="w-3 h-3" />
                                            {lesson.is_preview && !enrollmentAccessible
                                              ? locale === 'hi'
                                                ? 'निःशुल्क प्रीव्यू'
                                                : 'Free Preview'
                                              : locale === 'hi'
                                              ? 'खोलें'
                                              : 'Open'}
                                          </button>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                                            <Lock className="w-3.5 h-3.5" />
                                            {locale === 'hi' ? 'नामांकन आवश्यक' : 'Enrolled Only'}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            </div>
          </section>

          {/* Study Materials & Live Classes Summary */}
          {(materials.length > 0 || liveClasses.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className={`${CARD_PALETTE.red.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                <div className={`h-1 w-full ${CARD_PALETTE.red.topBar}`} aria-hidden="true" />
                <div className="p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900">
                  {locale === 'hi' ? 'सुरक्षित अध्ययन सामग्री (PDF)' : 'Protected Study Materials'}
                </h3>
                {materials.map((m) => (
                  <div key={m.id} className={`flex items-center justify-between gap-2 text-sm border-t ${CARD_PALETTE.red.divider} pt-2.5`}>
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{pickLocale(locale, m.title_en, m.title_hi)}</p>
                      <p className="text-xs text-slate-600 font-mono">
                        {m.access_type.toUpperCase()} · {Math.max(1, Math.round(m.file_size_bytes / 1024))} KB
                      </p>
                    </div>
                    {m.access_type === 'free' || enrollmentAccessible ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await downloadAuthenticatedBlob(`/api/materials/${m.id}/download`, m.file_name);
                          } catch (e) {
                            setMsg({ type: 'err', text: e instanceof Error ? e.message : 'Download blocked.' });
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                    ) : (
                      <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </div>
                ))}
                </div>
              </section>

              <section className={`${CARD_PALETTE.green.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                <div className={`h-1 w-full ${CARD_PALETTE.green.topBar}`} aria-hidden="true" />
                <div className="p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900">
                  {locale === 'hi' ? 'आगामी लाइव कक्षाएं' : 'Scheduled Live Classes'}
                </h3>
                {liveClasses.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    {locale === 'hi' ? 'कोई लाइव सत्र निर्धारित नहीं है।' : 'No live sessions scheduled yet.'}
                  </p>
                ) : (
                  liveClasses.map((lc) => (
                    <div key={lc.id} className={`border-t ${CARD_PALETTE.green.divider} pt-2.5 text-sm space-y-1`}>
                      <p className="font-medium text-slate-900">{pickLocale(locale, lc.title_en, lc.title_hi)}</p>
                      <p className="text-xs text-emerald-900/80 font-mono flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                        {lc.scheduled_date} · {lc.start_time}–{lc.end_time}
                      </p>
                    </div>
                  ))
                )}
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Sticky Enrollment Card */}
        <aside className={`${CARD_PALETTE.blue.cardSurface} border rounded-2xl overflow-hidden shadow-sm lg:sticky lg:top-24`}>
          <div className="rgb-accent-bar" aria-hidden="true" />
          <div className="p-6 space-y-5">
          <div className="space-y-1">
            {isFree ? (
              <p className="font-display text-3xl font-bold text-emerald-700">
                {locale === 'hi' ? 'निःशुल्क' : 'Free Course'}
              </p>
            ) : (
              <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                <span className="font-display text-3xl font-bold text-slate-900">
                  ₹{hasDiscount ? course.discount_price_inr : course.price_inr}
                </span>
                {hasDiscount && (
                  <span className="text-sm text-slate-400 line-through">₹{course.price_inr}</span>
                )}
              </div>
            )}
            <p className="text-xs text-slate-500">
              {course.course_type === 'free'
                ? locale === 'hi'
                  ? 'पूर्ण प्रवेश + प्रमाणपत्र पात्रता'
                  : 'Full course access + verified completion certificate'
                : locale === 'hi'
                ? 'सुरक्षित रेज़रपे चेकआउट · सत्यापित भुगतान पर तुरंत प्रवेश'
                : 'Razorpay verified checkout · Instant access upon server verification'}
            </p>
          </div>

          {msg && (
            <div
              className={`p-3 rounded-lg text-xs ${
                msg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {msg.text}
            </div>
          )}

          {enrollmentAccessible ? (
            <div className="space-y-3">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {locale === 'hi' ? 'आप इस कोर्स में नामांकित हैं' : 'Active Enrollment Verified'}
                </p>
                <p className="font-mono tabular-nums">
                  Progress: {progress?.completion_percent ?? 0}% ({progress?.completed_lessons ?? 0}/
                  {progress?.total_lessons ?? 0} lessons)
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onNavigate({
                    type: 'learn',
                    slug: course.slug,
                    lessonId: progress?.last_lesson_id ?? undefined,
                  })
                }
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                {locale === 'hi' ? 'क्लासरूम खोलें' : 'Go to Course Player'}
              </button>
              {certificate && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigate({ type: 'verify-certificate', code: certificate.certificate_number })
                  }
                  className="w-full py-2 px-4 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg cursor-pointer"
                >
                  Certificate: {certificate.certificate_number}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={enrolling}
              onClick={handleEnroll}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {enrolling
                ? locale === 'hi'
                  ? 'प्रक्रिया जारी...'
                  : 'Processing...'
                : isFree
                ? locale === 'hi'
                  ? 'अभी निःशुल्क नामांकन करें'
                  : 'Enroll Free Now'
                : locale === 'hi'
                ? 'कार्ट में जोड़ें और खरीदें'
                : 'Add to Cart & Checkout'}
            </button>
          )}

          <div className="pt-4 border-t border-slate-100 space-y-2.5 text-sm text-slate-700">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {locale === 'hi' ? 'कोर्स की विशेषताएं' : 'Included Features'}
            </p>
            {course.features.map((f, idx) => (
              <div key={idx} className="flex items-start gap-2 text-xs text-slate-600">
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>{f}</span>
              </div>
            ))}
          </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

// ===========================================================================
// 3. PUBLIC CERTIFICATE VERIFICATION PORTAL (PRIVACY-SAFE)
// ===========================================================================

interface CertificateVerifyViewProps {
  initialCode?: string;
  locale: Locale;
  onNavigate: (view: AppView) => void;
}

export function CertificateVerifyView({ initialCode, locale }: CertificateVerifyViewProps) {
  const [code, setCode] = useState(initialCode || '');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    valid: boolean;
    status?: string;
    error?: string;
    certificate?: {
      certificate_number: string;
      student_name: string;
      course_title: string;
      category_name: string;
      completion_percent: number;
      issued_at: string;
      revoked: boolean;
    };
  } | null>(null);

  const verifyCode = useCallback(async (targetCode: string) => {
    const clean = targetCode.trim();
    if (!clean) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await apiRequest<NonNullable<typeof result>>(
        `/api/public/certificates/verify/${encodeURIComponent(clean)}`
      );
      setResult(res);
    } catch (err) {
      setResult({
        valid: false,
        error: err instanceof Error ? err.message : 'Certificate could not be verified.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode) verifyCode(initialCode);
  }, [initialCode, verifyCode]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    verifyCode(code);
  };

  return (
    <main className="academic-bg-section min-h-[75vh]">
      <div className="max-w-2xl mx-auto px-4 pt-6 pb-12 space-y-6">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-[#047857] via-[#1e3a8a] to-[#1d4ed8] text-white shadow-md">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--rgb-red, #dc2626) 0%, var(--rgb-green, #16a34a) 50%, var(--rgb-blue, #2563eb) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="px-6 py-6 text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 text-amber-200" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {locale === 'hi' ? 'TaiyariDesk प्रमाणपत्र सत्यापन' : 'Verify TaiyariDesk Certificate'}
          </h1>
          <p className="text-sm text-blue-100 max-w-lg mx-auto no-justify">
            {locale === 'hi'
              ? 'सार्वजनिक सत्यापन के लिए अद्वितीय प्रमाणपत्र क्रमांक दर्ज करें। छात्रों की निजी जानकारी गोपनीय रखी जाती है।'
              : 'Enter the unique certificate serial number to confirm authenticity. Private student account details are never exposed.'}
          </p>
        </div>
      </section>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            {locale === 'hi' ? 'प्रमाणपत्र क्रमांक (Serial Number)' : 'Certificate Serial Number'}
          </span>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. TD-2026-SSCCGL-00001-A4F9"
            required
            className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
        >
          {loading
            ? locale === 'hi'
              ? 'सत्यापन जारी...'
              : 'Verifying...'
            : locale === 'hi'
            ? 'प्रमाणपत्र सत्यापित करें'
            : 'Verify Authenticity'}
        </button>
      </form>

      {result && (
        <div
          className={`rounded-xl border p-6 space-y-3 ${
            result.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-lg font-bold">
              {result.valid
                ? locale === 'hi'
                  ? 'सत्यापित आधिकारिक प्रमाणपत्र'
                  : 'Verified Official Certificate'
                : locale === 'hi'
                ? 'सत्यापन असफल / निरस्त'
                : 'Verification Failed'}
            </span>
            <span className="text-xs font-mono font-bold uppercase px-2.5 py-1 rounded bg-white/80">
              {result.status || 'INVALID'}
            </span>
          </div>

          {result.certificate ? (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-2 border-t border-emerald-200/70">
              <div>
                <dt className="text-xs text-emerald-700">Recipient</dt>
                <dd className="font-semibold">{result.certificate.student_name}</dd>
              </div>
              <div>
                <dt className="text-xs text-emerald-700">Serial Number</dt>
                <dd className="font-mono font-semibold">{result.certificate.certificate_number}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-emerald-700">Course Completed</dt>
                <dd className="font-semibold">{result.certificate.course_title}</dd>
              </div>
              <div>
                <dt className="text-xs text-emerald-700">Issued Date</dt>
                <dd className="font-mono">{result.certificate.issued_at.slice(0, 10)}</dd>
              </div>
              <div>
                <dt className="text-xs text-emerald-700">Completion Verified</dt>
                <dd className="font-mono">{result.certificate.completion_percent}%</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm">{result.error}</p>
          )}
        </div>
      )}

      </div>
    </main>
  );
}
