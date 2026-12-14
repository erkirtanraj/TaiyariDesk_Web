import { ArrowLeft, ArrowRight, CheckCircle2, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { formatExamDate, pickLocale, t } from '../lib/i18n';
import type { CmsPage, ExamCategory, ExamItem, Locale, SubjectItem } from '../types';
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
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="mb-8">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'home' })}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-4 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {t(locale, 'backToHome')}
        </button>
        <h1 className="font-display text-3xl font-bold text-slate-900">
          {t(locale, 'navExams')}
        </h1>
        <p className="text-slate-600 mt-1.5">
          {locale === 'hi'
            ? `कुल ${total} परीक्षाएं डेटाबेस में उपलब्ध हैं। श्रेणी या नाम से खोजें।`
            : `Showing ${total} active competitive examinations from the academic database.`}
        </p>
      </div>

      {/* Search + Category Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-8 flex flex-col lg:flex-row gap-4 lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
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
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
              category === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t(locale, 'allCategories')}
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCategory(c.slug);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                category === c.slug ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {pickLocale(locale, c.name_en, c.name_hi)}
            </button>
          ))}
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
            className="mt-4 px-4 py-2 text-sm font-semibold text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
          >
            {locale === 'hi' ? 'फ़िल्टर रीसेट करें' : 'Reset Filters'}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {items.map((exam) => (
              <article
                key={exam.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {pickLocale(locale, exam.category_name_en, exam.category_name_hi)} · {exam.conducting_body}
                  </p>
                  <h2 className="font-display text-lg font-bold text-slate-900 mt-1.5">
                    {pickLocale(locale, exam.name_en, exam.name_hi)}
                  </h2>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    {pickLocale(locale, exam.description_en, exam.description_hi)}
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-mono-num text-slate-500">
                    {exam.subject_count ?? 0} {t(locale, 'subjectsLabel')} · {exam.topic_count ?? 0}{' '}
                    {t(locale, 'topicsLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'exam-detail', slug: exam.slug })}
                    className="text-sm font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    {t(locale, 'exploreSyllabus')}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-between">
              <p className="text-sm text-slate-600 font-mono-num">
                Page {page} / {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3.5 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3.5 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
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
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <button
        type="button"
        onClick={() => onNavigate({ type: 'exams' })}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        {t(locale, 'backToExams')}
      </button>

      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 mb-8">
        <p className="text-xs font-medium text-slate-500">
          {pickLocale(locale, exam.category_name_en, exam.category_name_hi)} · {exam.conducting_body} ·{' '}
          {exam.exam_level}
        </p>
        <h1 className="font-display text-3xl font-bold text-slate-900 mt-2">
          {pickLocale(locale, exam.name_en, exam.name_hi)}
        </h1>
        <p className="text-slate-600 mt-3 leading-relaxed">
          {pickLocale(locale, exam.description_en, exam.description_hi)}
        </p>

        <div className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <p className="text-xs text-slate-500">{t(locale, 'upcomingDate')}</p>
            <p className="font-mono-num font-semibold text-slate-900 mt-0.5">
              {formatExamDate(exam.upcoming_date, locale)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t(locale, 'subjectsLabel')}</p>
            <p className="font-mono-num font-semibold text-slate-900 mt-0.5">{syllabus.length}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t(locale, 'topicsLabel')}</p>
            <p className="font-mono-num font-semibold text-slate-900 mt-0.5">
              {syllabus.reduce((sum, s) => sum + (s.topics?.length || 0), 0)}
            </p>
          </div>
        </div>
      </div>

      <h2 className="font-display text-2xl font-bold text-slate-900 mb-5">
        {t(locale, 'syllabusBreakdown')}
      </h2>

      {syllabus.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-slate-600 text-sm">
          {t(locale, 'noSubjectsYet')}
        </div>
      ) : (
        <div className="space-y-6">
          {syllabus.map((subj, idx) => (
            <section key={subj.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-slate-100">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {String(idx + 1).padStart(2, '0')}. {pickLocale(locale, subj.name_en, subj.name_hi)}
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  {pickLocale(locale, subj.description_en, subj.description_hi)}
                </p>
              </div>
              {subj.topics && subj.topics.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-500 border-b border-slate-100">
                        <th className="py-2.5 px-6">{t(locale, 'topicsLabel')}</th>
                        <th className="py-2.5 px-6">{locale === 'hi' ? 'महत्व / भार' : 'Weightage'}</th>
                        <th className="py-2.5 px-6">{locale === 'hi' ? 'कठिनाई' : 'Difficulty'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {subj.topics.map((topic) => (
                        <tr key={topic.id}>
                          <td className="py-3 px-6 font-medium text-slate-900">
                            {pickLocale(locale, topic.name_en, topic.name_hi)}
                          </td>
                          <td className="py-3 px-6 text-slate-600 font-mono-num">
                            {topic.weightage_note || '—'}
                          </td>
                          <td className="py-3 px-6 text-slate-600">{topic.difficulty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="p-5 text-sm text-slate-500">
                  {locale === 'hi' ? 'टॉपिक शीघ्र जोड़े जाएंगे।' : 'Topics coming soon.'}
                </p>
              )}
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

export function CmsPageView({
  slug,
  locale,
  onNavigate,
}: {
  slug: string;
  locale: Locale;
  onNavigate: (view: AppView) => void;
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
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="h-56 bg-slate-200/70 rounded-xl animate-pulse" />
      </main>
    );
  }

  if (!page) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <p className="text-slate-700">Page not found.</p>
      </main>
    );
  }

  const body = pickLocale(locale, page.body_en, page.body_hi);

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <button
        type="button"
        onClick={() => onNavigate({ type: 'home' })}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        {t(locale, 'backToHome')}
      </button>

      <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10">
        <p className="text-xs font-medium text-slate-500">
          {page.page_type.toUpperCase()} · {locale === 'hi' ? 'द्विभाषी सीएमएस' : 'CMS Managed'}
        </p>
        <h1 className="font-display text-3xl font-bold text-slate-900 mt-2">
          {pickLocale(locale, page.title_en, page.title_hi)}
        </h1>
        {page.excerpt_en && (
          <p className="text-base text-slate-600 mt-3 pb-6 border-b border-slate-100">
            {pickLocale(locale, page.excerpt_en, page.excerpt_hi)}
          </p>
        )}
        <div className="mt-6 space-y-4 text-slate-700 leading-relaxed whitespace-pre-line">
          {body}
        </div>
      </article>
    </main>
  );
}

export function ContactView({
  settings,
  locale,
  onNavigate,
}: {
  settings: Record<string, string>;
  locale: Locale;
  onNavigate: (view: AppView) => void;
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
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <button
        type="button"
        onClick={() => onNavigate({ type: 'home' })}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        {t(locale, 'backToHome')}
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-5">
          <h1 className="font-display text-3xl font-bold text-slate-900">{t(locale, 'contactTitle')}</h1>
          <p className="text-slate-600 text-sm leading-relaxed">{t(locale, 'contactSubtitle')}</p>
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-sm">
            <div>
              <p className="text-xs text-slate-500">Email</p>
              <p className="font-medium text-slate-900">{settings.contact_email || 'support@taiyaridesk.in'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Helpline</p>
              <p className="font-mono-num font-medium text-slate-900">
                {settings.contact_phone || '+91 80024 19000'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Office</p>
              <p className="text-slate-700">
                {pickLocale(locale, settings.contact_address_en, settings.contact_address_hi)}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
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
                  <input
                    id="contact-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="contact-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone (Optional)
                  </label>
                  <input
                    id="contact-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="contact-exam" className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Examination
                  </label>
                  <input
                    id="contact-exam"
                    value={examInterest}
                    onChange={(e) => setExamInterest(e.target.value)}
                    placeholder="e.g. SSC CGL, RRB NTPC, JPSC"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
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
                className="px-6 py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Sending...' : t(locale, 'sendMessage')}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
