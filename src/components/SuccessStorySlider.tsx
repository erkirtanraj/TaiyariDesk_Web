import {
  ArrowRight,
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Medal,
  Pause,
  Play,
  Quote,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { pickLocale } from '../lib/i18n';
import {
  formatSlideCounter,
  getStudentInitials,
  resolveStoryCourseImage,
  sanitizeTestimonialPhotoUrl,
  stepSlideIndex,
  wrapSlideIndex,
} from '../lib/testimonialSlider';
import type { Locale, TestimonialItem } from '../types';
import type { AppView } from './Navbar';

interface SuccessStorySliderProps {
  stories: TestimonialItem[];
  locale: Locale;
  showCardImages: boolean;
  enableHoverAnimations: boolean;
  onNavigate: (view: AppView) => void;
}

export function SuccessStorySlider({
  stories,
  locale,
  showCardImages,
  enableHoverAnimations,
  onNavigate,
}: SuccessStorySliderProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [brokenPhotos, setBrokenPhotos] = useState<Record<string, boolean>>({});
  const [brokenCourseImgs, setBrokenCourseImgs] = useState<Record<string, boolean>>({});

  const total = stories.length;
  const safeIndex = wrapSlideIndex(activeIndex, total);
  const active = stories[safeIndex];

  useEffect(() => {
    if (activeIndex !== safeIndex) {
      setActiveIndex(safeIndex);
    }
  }, [activeIndex, safeIndex]);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => stepSlideIndex(prev, 1, total));
  }, [total]);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => stepSlideIndex(prev, -1, total));
  }, [total]);

  useEffect(() => {
    if (total <= 1 || isPaused || isHovered) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => stepSlideIndex(prev, 1, total));
    }, 6500);
    return () => window.clearInterval(timer);
  }, [total, isPaused, isHovered]);

  if (!active || total === 0) {
    return null;
  }

  const photoUrl = sanitizeTestimonialPhotoUrl(active.photo_url);
  const photoBroken = !photoUrl || Boolean(brokenPhotos[`story-${active.id}`]);
  const courseImgUrl = resolveStoryCourseImage(active);
  const courseImgBroken = !showCardImages || !courseImgUrl || Boolean(brokenCourseImgs[`course-${active.id}`]);
  const courseTitle = pickLocale(
    locale,
    active.course_title_en || `${active.exam_cleared} Complete Course`,
    active.course_title_hi || `${active.exam_cleared} संपूर्ण कोर्स`
  );
  const hasSpecificCourse = Boolean(active.course_slug && active.course_slug.trim().length > 0);

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={locale === 'hi' ? 'चयनित विद्यार्थियों की सफलता स्लाइडर' : 'Student success stories slider'}
      tabIndex={0}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          goNext();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goPrev();
        }
      }}
      className="space-y-5 focus:outline-none"
    >
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
        <div className="flex items-center gap-4 text-xs font-medium text-slate-300" data-no-countup="true">
          <span
            aria-live="polite"
            className="font-mono text-sm font-semibold text-white tabular-nums tracking-wider"
          >
            {formatSlideCounter(safeIndex, total)}
          </span>
          <span className="text-slate-600" aria-hidden="true">
            |
          </span>
          <span className="text-slate-300">
            {locale === 'hi' ? 'चयनित बैच' : 'Verified Cohort'} {active.batch_year || '2026'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {total > 1 && (
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              aria-label={
                isPaused
                  ? locale === 'hi'
                    ? 'स्लाइडर चलाएं'
                    : 'Resume story slider'
                  : locale === 'hi'
                  ? 'स्लाइडर रोकें'
                  : 'Pause story slider'
              }
              className="w-11 h-11 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:border-slate-500 transition-colors inline-flex items-center justify-center cursor-pointer"
            >
              {isPaused ? (
                <Play className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <Pause className="w-4 h-4 text-slate-300" aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={goPrev}
            aria-label={locale === 'hi' ? 'पिछली सफलता कहानी' : 'Previous student story'}
            className="w-11 h-11 rounded-lg border border-slate-700 bg-slate-900 text-white hover:bg-slate-800 hover:border-slate-500 transition-colors inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label={locale === 'hi' ? 'अगली सफलता कहानी' : 'Next student story'}
            className="w-11 h-11 rounded-lg border border-slate-700 bg-slate-900 text-white hover:bg-slate-800 hover:border-slate-500 transition-colors inline-flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Slide Frame */}
      <article className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-xl">
        {/* Student Photo Panel */}
        <div className="lg:col-span-5 relative bg-slate-950 min-h-[290px] sm:min-h-[340px] lg:min-h-[400px] overflow-hidden">
          {!photoBroken ? (
            <img
              key={`photo-${active.id}-${photoUrl}`}
              src={photoUrl}
              alt={`${active.student_name} — ${active.exam_cleared}`}
              loading="eager"
              referrerPolicy="no-referrer"
              onError={() =>
                setBrokenPhotos((prev) => ({
                  ...prev,
                  [`story-${active.id}`]: true,
                }))
              }
              className="w-full h-full object-cover object-top absolute inset-0"
            />
          ) : (
            <div className="w-full h-full absolute inset-0 bg-gradient-to-br from-blue-950 via-slate-900 to-emerald-950 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="w-24 h-24 rounded-full bg-slate-800/90 border border-slate-600 flex items-center justify-center font-display text-2xl font-bold text-white">
                {getStudentInitials(active.student_name)}
              </div>
              <span className="text-xs font-medium text-slate-300 uppercase tracking-wider">
                {active.exam_cleared}
              </span>
            </div>
          )}

          {/* Scrim + Bottom Student Identity */}
          <div
            className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/35 to-transparent pointer-events-none"
            aria-hidden="true"
          />
          <div className="relative z-10 h-full flex flex-col justify-end p-6 text-white" data-no-countup="true">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
              {active.exam_cleared} · {active.batch_year || '2026'}
            </p>
            <h3 className="font-display text-2xl font-bold text-white mt-1 no-justify">
              {active.student_name}
            </h3>
            <p className="text-sm text-slate-200 mt-0.5">{active.rank_or_result}</p>
            {active.location && (
              <p className="text-xs text-slate-300 mt-2 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span>{active.location}</span>
              </p>
            )}
          </div>
        </div>

        {/* Metrics, Quote & Linked Course Panel */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-6">
            {/* Verified Score & State Ranking Ledger (Zero-pill hairline grid) */}
            <div
              className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-800 border border-slate-800 rounded-xl bg-slate-950/60"
              data-no-countup="true"
            >
              <div className="p-4 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                  <span>{locale === 'hi' ? 'परीक्षा स्कोर' : 'Verified Exam Score'}</span>
                </p>
                <p className="text-base font-bold text-white font-mono-num tabular-nums no-justify">
                  {active.exam_score || active.rank_or_result}
                </p>
              </div>
              <div className="p-4 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Medal className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>{locale === 'hi' ? 'राज्य / जोन रैंकिंग' : 'State & Zone Ranking'}</span>
                </p>
                <p className="text-base font-bold text-emerald-300 font-mono-num tabular-nums no-justify">
                  {active.state_ranking || active.rank_or_result}
                </p>
              </div>
            </div>

            {/* Testimonial Quote */}
            <blockquote className="space-y-2.5">
              <Quote className="w-6 h-6 text-blue-400 opacity-85" aria-hidden="true" />
              <p className="text-base sm:text-lg text-slate-100 leading-relaxed">
                “{pickLocale(locale, active.quote_en, active.quote_hi)}”
              </p>
            </blockquote>
          </div>

          {/* Specific Linked Course Card with Cover Image */}
          <div className="pt-5 border-t border-slate-800">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
              {locale === 'hi' ? 'इस तैयारी में सहायक विशिष्ट कोर्स' : 'Preparation Course Taken by Student'}
            </p>
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  hasSpecificCourse
                    ? { type: 'course-detail', slug: active.course_slug! }
                    : { type: 'courses' }
                )
              }
              className={`w-full text-left bg-slate-950/90 border border-slate-800 hover:border-blue-500/70 rounded-xl p-3 flex items-center gap-4 group cursor-pointer transition-colors ${
                enableHoverAnimations ? 'hover-lift-card' : ''
              }`}
            >
              <div className="w-24 sm:w-28 aspect-[16/10] rounded-lg overflow-hidden bg-slate-900 border border-slate-800 shrink-0 flex items-center justify-center">
                {!courseImgBroken ? (
                  <img
                    src={courseImgUrl}
                    alt={courseTitle}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenCourseImgs((prev) => ({
                        ...prev,
                        [`course-${active.id}`]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <BookOpen className="w-6 h-6 text-blue-400" aria-hidden="true" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1" data-no-countup="true">
                <p className="text-sm sm:text-base font-semibold text-white group-hover:text-sky-300 transition-colors line-clamp-2 no-justify">
                  {courseTitle}
                </p>
                <p className="text-xs text-slate-400 inline-flex items-center gap-1.5 font-medium">
                  <span className="text-sky-400 group-hover:text-sky-300">
                    {hasSpecificCourse
                      ? locale === 'hi'
                        ? 'विशिष्ट कोर्स विवरण और बैच देखें'
                        : 'Open Specific Course & Curriculum'
                      : locale === 'hi'
                      ? 'सभी लाइव कोर्स देखें'
                      : 'Browse Courses'}
                  </span>
                  <ArrowRight
                    className="w-3.5 h-3.5 text-sky-400 group-hover:translate-x-0.5 transition-transform shrink-0"
                    aria-hidden="true"
                  />
                </p>
              </div>
            </button>
          </div>
        </div>
      </article>

      {/* Bottom Story Selector Strip */}
      {total > 1 && (
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
          role="tablist"
          aria-label={locale === 'hi' ? 'सफलता कहानी चुनें' : 'Select a student story'}
        >
          {stories.map((story, idx) => {
            const selected = idx === safeIndex;
            const thumbUrl = sanitizeTestimonialPhotoUrl(story.photo_url);
            const thumbBroken = !thumbUrl || Boolean(brokenPhotos[`thumb-${story.id}`]);
            return (
              <button
                key={story.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveIndex(idx)}
                className={`text-left rounded-xl p-3 border transition-colors flex items-center gap-3 cursor-pointer min-h-[60px] ${
                  selected
                    ? 'bg-slate-900 border-emerald-500/80 text-white'
                    : 'bg-slate-900/50 border-slate-800/90 text-slate-300 hover:bg-slate-900 hover:border-slate-700'
                }`}
              >
                <div className="w-11 h-11 rounded-full overflow-hidden bg-slate-800 border border-slate-700 shrink-0 flex items-center justify-center">
                  {!thumbBroken ? (
                    <img
                      src={thumbUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenPhotos((prev) => ({
                          ...prev,
                          [`thumb-${story.id}`]: true,
                        }))
                      }
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <span className="text-xs font-bold text-slate-200">
                      {getStudentInitials(story.student_name)}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1" data-no-countup="true">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold truncate no-justify">{story.student_name}</p>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 truncate mt-0.5">
                    {story.exam_cleared} · {story.state_ranking || story.rank_or_result}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
