import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  Lock,
  MessageSquare,
  Play,
  Radio,
  ShieldAlert,
  Upload,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type {
  AuthUser,
  CourseDetailPayload,
  CourseQuestionItem,
  CurriculumLesson,
  LessonDetailPayload,
  Locale,
} from '../types';
import { downloadAuthenticatedBlob } from './CourseCatalog';
import type { AppView } from './Navbar';

interface LessonPlayerProps {
  slug: string;
  initialLessonId?: number;
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}

export function LessonPlayer({ slug, initialLessonId, locale, user, onNavigate }: LessonPlayerProps) {
  const [courseData, setCourseData] = useState<CourseDetailPayload | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<number | null>(initialLessonId ?? null);
  const [lessonData, setLessonData] = useState<LessonDetailPayload | null>(null);
  const [loadingCourse, setLoadingCourse] = useState(true);
  const [loadingLesson, setLoadingLesson] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [startingTest, setStartingTest] = useState(false);
  const [markingComplete, setMarkingComplete] = useState(false);
  const [issuingCert, setIssuingCert] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  // Assignment submission state
  const [submissionText, setSubmissionText] = useState('');
  const [submissionFile, setSubmissionFile] = useState<{ name: string; mime: string; base64: string } | null>(null);
  const [submittingAssign, setSubmittingAssign] = useState(false);

  // Notes, speed & Q&A state
  const [notesLang, setNotesLang] = useState<'en' | 'hi'>(locale);
  const [audioSpeed, setAudioSpeed] = useState(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [lessonQuestions, setLessonQuestions] = useState<CourseQuestionItem[]>([]);
  const [qText, setQText] = useState('');
  const [postingQ, setPostingQ] = useState(false);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = audioSpeed;
    }
  }, [audioSpeed]);

  const loadCourse = useCallback(async () => {
    setLoadingCourse(true);
    try {
      const res = await apiRequest<CourseDetailPayload>(`/api/public/courses/${encodeURIComponent(slug)}`);
      setCourseData(res);
      setActiveLessonId((prev) => {
        if (prev) return prev;
        if (res.progress?.last_lesson_id) return res.progress.last_lesson_id;
        for (const s of res.curriculum) {
          for (const m of s.modules) {
            for (const c of m.chapters) {
              if (c.lessons[0]) return c.lessons[0].id;
            }
          }
        }
        return null;
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load course workspace.' });
    } finally {
      setLoadingCourse(false);
    }
  }, [slug]);

  useEffect(() => {
    loadCourse();
  }, [loadCourse]);

  const flatLessons = useMemo<CurriculumLesson[]>(() => {
    if (!courseData) return [];
    const list: CurriculumLesson[] = [];
    for (const s of courseData.curriculum) {
      for (const m of s.modules) {
        for (const c of m.chapters) {
          for (const l of c.lessons) list.push(l);
        }
      }
    }
    return list;
  }, [courseData]);

  const loadLesson = useCallback(async (lessonId: number) => {
    setLoadingLesson(true);
    setFeedback(null);
    try {
      const res = await apiRequest<LessonDetailPayload>(`/api/student/lessons/${lessonId}`);
      setLessonData(res);
      setLessonQuestions(res.questions || []);
    } catch (err) {
      setLessonData(null);
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load this lesson.' });
    } finally {
      setLoadingLesson(false);
    }
  }, []);

  useEffect(() => {
    if (activeLessonId) {
      loadLesson(activeLessonId);
    }
  }, [activeLessonId, loadLesson]);

  // Gentle anti-inflation playback heartbeat every 30s for enrolled signed-in learners
  useEffect(() => {
    if (!user || !courseData?.enrollmentAccessible || !activeLessonId) return;
    const timer = window.setInterval(() => {
      apiRequest(`/api/student/lessons/${activeLessonId}/progress`, {
        method: 'POST',
        body: { delta_seconds: 30, watch_position_seconds: 60 },
      }).catch(() => {
        // silent background sync
      });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [user, courseData?.enrollmentAccessible, activeLessonId]);

  const activeIdx = flatLessons.findIndex((l) => l.id === activeLessonId);
  const prevLesson = activeIdx > 0 ? flatLessons[activeIdx - 1] : null;
  const nextLesson = activeIdx >= 0 && activeIdx < flatLessons.length - 1 ? flatLessons[activeIdx + 1] : null;

  const handleMarkComplete = async () => {
    if (!activeLessonId || !user) return;
    setMarkingComplete(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/student/lessons/${activeLessonId}/progress`, {
        method: 'POST',
        body: {
          mark_completed: true,
          watch_position_seconds: lessonData?.lesson.duration_seconds || 600,
          delta_seconds: 15,
        },
      });
      setFeedback({
        type: 'ok',
        text: locale === 'hi' ? 'पाठ पूर्ण के रूप में सहेजा गया!' : 'Lesson marked as completed!',
      });
      await Promise.all([loadCourse(), loadLesson(activeLessonId)]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save progress.' });
    } finally {
      setMarkingComplete(false);
    }
  };

  const handleLaunchPracticeTest = async (testId: number) => {
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    setStartingTest(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ attemptId: number }>(`/api/cbt/tests/${testId}/start`, {
        method: 'POST',
      });
      onNavigate({ type: 'cbt', attemptId: res.attemptId });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to start practice test.' });
    } finally {
      setStartingTest(false);
    }
  };

  const handleAssignmentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!lessonData?.assignment) return;
    setSubmittingAssign(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/student/assignments/${lessonData.assignment.id}/submit`, {
        method: 'POST',
        body: {
          submission_text: submissionText,
          file_name: submissionFile?.name || '',
          mime_type: submissionFile?.mime || '',
          file_base64: submissionFile?.base64 || '',
        },
      });
      setSubmissionText('');
      setSubmissionFile(null);
      setFeedback({
        type: 'ok',
        text:
          locale === 'hi'
            ? 'असाइनमेंट सफलतापूर्वक जमा हो गया! शिक्षक मूल्यांकन के बाद आपको सूचित किया जाएगा।'
            : 'Assignment submitted successfully! Your instructor will review and post marks shortly.',
      });
      await Promise.all([loadCourse(), loadLesson(lessonData.lesson.id)]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Submission failed.' });
    } finally {
      setSubmittingAssign(false);
    }
  };

  const handleIssueCertificate = async () => {
    if (!courseData) return;
    setIssuingCert(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ certificate: { certificate_number: string } }>(
        `/api/student/courses/${courseData.course.id}/certificate`,
        { method: 'POST' }
      );
      setFeedback({
        type: 'ok',
        text: `Certificate ${res.certificate.certificate_number} issued! Downloading your official PDF.`,
      });
      await loadCourse();
      await downloadAuthenticatedBlob(
        `/api/student/certificates/${encodeURIComponent(res.certificate.certificate_number)}/pdf`,
        `${res.certificate.certificate_number}.pdf`
      );
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Certificate not unlocked yet.' });
    } finally {
      setIssuingCert(false);
    }
  };

  if (loadingCourse || !courseData) {
    return (
      <main className="max-w-7xl mx-auto px-4 py-12">
        <p className="text-sm text-slate-500">Loading course classroom...</p>
      </main>
    );
  }

  const pct = courseData.progress?.completion_percent ?? 0;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Top Bar inside Classroom */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => onNavigate({ type: 'course-detail', slug: courseData.course.slug })}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {locale === 'hi' ? 'कोर्स विवरण' : 'Course Overview'}
          </button>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            {pickLocale(locale, courseData.course.title_en, courseData.course.title_hi)}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {courseData.enrollmentAccessible && (
            <div className="flex items-center gap-3 bg-white border border-slate-200 rounded-lg px-3.5 py-2">
              <div className="w-28 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
              </div>
              <span className="text-xs font-mono font-bold tabular-nums text-slate-800">{pct}%</span>
            </div>
          )}

          {courseData.enrollmentAccessible && lessonData && (
            <button
              type="button"
              disabled={markingComplete || lessonData.progress?.status === 'completed'}
              onClick={handleMarkComplete}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                lessonData.progress?.status === 'completed'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-emerald-700 text-white hover:bg-emerald-800'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {lessonData.progress?.status === 'completed'
                ? locale === 'hi'
                  ? 'पूर्ण'
                  : 'Completed'
                : markingComplete
                ? '...'
                : locale === 'hi'
                ? 'पूर्ण चिह्नित करें'
                : 'Mark Complete'}
            </button>
          )}

          {courseData.enrollmentAccessible && pct >= (courseData.course.min_completion_percent || 100) && (
            <button
              type="button"
              disabled={issuingCert}
              onClick={handleIssueCertificate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Award className="w-4 h-4" />
              {courseData.certificate
                ? locale === 'hi'
                  ? 'प्रमाणपत्र PDF डाउनलोड'
                  : 'Download Certificate PDF'
                : locale === 'hi'
                ? 'सत्यापित प्रमाणपत्र प्राप्त करें'
                : 'Claim Verified Certificate'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileRailOpen((p) => !p)}
            className="lg:hidden px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-lg"
          >
            {mobileRailOpen ? 'Hide Curriculum' : 'Show Curriculum'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-sm border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Two-Zone Classroom Layout: 68% Stage + 32% Curriculum Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Interactive Learning Stage */}
        <section className="lg:col-span-8 space-y-6">
          {loadingLesson ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Loading lesson content...
            </div>
          ) : !lessonData ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <Lock className="w-8 h-8 text-slate-400 mx-auto" />
              <h2 className="font-display text-lg font-bold text-slate-900">
                {locale === 'hi' ? 'यह पाठ नामांकित छात्रों के लिए सुरक्षित है' : 'Enrollment Required for This Lesson'}
              </h2>
              <p className="text-sm text-slate-600">
                {locale === 'hi'
                  ? 'कृपया कोर्स विवरण पृष्ठ पर जाकर नामांकन पूरा करें।'
                  : 'Return to the course overview to enroll and unlock all lessons, protected PDFs, and practice tests.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'course-detail', slug: courseData.course.slug })}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
              >
                {locale === 'hi' ? 'कोर्स विवरण देखें' : 'View Enrollment Options'}
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {/* Lesson Header */}
              <div className="p-6 border-b border-slate-200 space-y-2">
                <p className="text-xs text-slate-500">
                  {pickLocale(locale, lessonData.lesson.subject_title_en, lessonData.lesson.subject_title_hi)} ›{' '}
                  {pickLocale(locale, lessonData.lesson.module_title_en, lessonData.lesson.module_title_hi)} ›{' '}
                  {pickLocale(locale, lessonData.lesson.chapter_title_en, lessonData.lesson.chapter_title_hi)}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {pickLocale(locale, lessonData.lesson.title_en, lessonData.lesson.title_hi)}
                  </h2>
                  {lessonData.progress?.status === 'completed' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      {locale === 'hi' ? 'पूर्ण' : 'Completed'}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600">
                  {pickLocale(locale, lessonData.lesson.summary_en, lessonData.lesson.summary_hi)}
                </p>
              </div>

              {/* Adaptive Stage Content */}
              <div className="p-6 space-y-6">
                {/* Video / YouTube Lecture */}
                {lessonData.video && (
                  <div className="space-y-2.5">
                    {lessonData.video.embed_url ? (
                      <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
                        <iframe
                          src={lessonData.video.embed_url}
                          title={lessonData.lesson.title_en}
                          className="w-full h-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    ) : (
                      <div className="p-5 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Video className="w-5 h-5 text-sky-400" />
                          <span className="text-sm font-medium">External Video Stream</span>
                        </div>
                        <a
                          href={lessonData.video.video_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:underline"
                        >
                          Open Video <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    )}
                    <p className="text-xs text-slate-500 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {lessonData.video.security_note}
                    </p>
                  </div>
                )}

                {/* Audio Lesson with playback speed */}
                {lessonData.lesson.lesson_type === 'audio' && lessonData.lesson.external_url && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <audio ref={audioRef} controls className="w-full" src={lessonData.lesson.external_url}>
                      Audio playback not supported by your browser.
                    </audio>
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <span>{locale === 'hi' ? 'गति:' : 'Playback Speed:'}</span>
                      {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setAudioSpeed(spd)}
                          className={`px-2 py-0.5 rounded font-mono cursor-pointer ${
                            audioSpeed === spd ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Live Class Lesson Card */}
                {lessonData.lesson.lesson_type === 'live' && (
                  <div className="p-5 bg-red-50/70 border border-red-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Radio className="w-5 h-5 text-red-600 shrink-0" />
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {locale === 'hi' ? 'लाइव कक्षा सत्र' : 'Live Interactive Class'}
                        </p>
                        <p className="text-xs text-slate-600">
                          {pickLocale(locale, lessonData.lesson.summary_en, lessonData.lesson.summary_hi)}
                        </p>
                      </div>
                    </div>
                    {lessonData.lesson.external_url && (
                      <a
                        href={lessonData.lesson.external_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                      >
                        {locale === 'hi' ? 'लाइव जुड़ें' : 'Join Live Session'} <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                )}

                {/* Bilingual Text Content */}
                {(lessonData.lesson.content_en || lessonData.lesson.content_hi) && (
                  <div className="prose prose-slate max-w-none text-sm leading-relaxed whitespace-pre-line text-slate-800 bg-slate-50 border border-slate-200 rounded-xl p-5">
                    {pickLocale(locale, lessonData.lesson.content_en, lessonData.lesson.content_hi)}
                  </div>
                )}

                {/* Bilingual Lesson Notes Tabs */}
                {(lessonData.lesson.notes_en || lessonData.lesson.notes_hi) && (
                  <div className="border border-slate-200 rounded-xl p-5 space-y-3 bg-white">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                        {locale === 'hi' ? 'पाठ नोट्स (EN/HI)' : 'Lesson Study Notes'}
                      </h3>
                      <div className="flex gap-1">
                        {(['en', 'hi'] as const).map((ln) => (
                          <button
                            key={ln}
                            type="button"
                            onClick={() => setNotesLang(ln)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded cursor-pointer ${
                              notesLang === ln ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {ln === 'en' ? 'English' : 'हिंदी'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {notesLang === 'hi'
                        ? lessonData.lesson.notes_hi || lessonData.lesson.notes_en
                        : lessonData.lesson.notes_en || lessonData.lesson.notes_hi}
                    </p>
                  </div>
                )}

                {/* External / Downloadable Resource Link */}
                {(lessonData.lesson.lesson_type === 'external' || lessonData.lesson.lesson_type === 'downloadable') &&
                  lessonData.lesson.external_url && (
                    <a
                      href={lessonData.lesson.external_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                    >
                      {lessonData.lesson.lesson_type === 'downloadable'
                        ? locale === 'hi'
                          ? 'अध्ययन सामग्री डाउनलोड करें'
                          : 'Download Study Resource'
                        : locale === 'hi'
                        ? 'बाहरी संसाधन खोलें'
                        : 'Open External Study Resource'}
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}

                {/* Integrated Phase 2 CBT Practice Test Bridge */}
                {lessonData.practiceTest && (
                  <div className="border border-blue-200 bg-blue-50/60 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                        {locale === 'hi' ? 'एकीकृत फेज 2 सीबीटी इंजन' : 'Integrated Phase 2 CBT Engine'}
                      </p>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {pickLocale(locale, lessonData.practiceTest.title_en, lessonData.practiceTest.title_hi)}
                      </h3>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        {lessonData.practiceTest.question_count} Questions ·{' '}
                        {Math.round(lessonData.practiceTest.duration_seconds / 60)} mins ·{' '}
                        {lessonData.practiceTest.total_marks} Marks
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={startingTest}
                      onClick={() => handleLaunchPracticeTest(lessonData.practiceTest!.id)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer shrink-0"
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      {startingTest
                        ? locale === 'hi'
                          ? 'टेस्ट शुरू हो रहा...'
                          : 'Starting CBT...'
                        : locale === 'hi'
                        ? 'सीबीटी अभ्यास टेस्ट दें'
                        : 'Launch CBT Practice Test'}
                    </button>
                  </div>
                )}

                {/* Protected PDF Attachments */}
                {lessonData.attachments.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {locale === 'hi' ? 'सुरक्षित पीडीएफ नोट्स एवं संसाधन' : 'Protected PDF Notes & Downloads'}
                    </h3>
                    <div className="space-y-2">
                      {lessonData.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between gap-3 p-3.5 border border-slate-200 rounded-lg bg-white"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-blue-700 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 truncate">
                                {pickLocale(locale, att.title_en, att.title_hi)}
                              </p>
                              {att.file_size_bytes && (
                                <p className="text-xs text-slate-500 font-mono">
                                  Protected PDF · {Math.max(1, Math.round(att.file_size_bytes / 1024))} KB
                                </p>
                              )}
                            </div>
                          </div>
                          {att.material_id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await downloadAuthenticatedBlob(
                                    `/api/materials/${att.material_id}/download`,
                                    att.file_name || 'study-material.pdf'
                                  );
                                } catch (e) {
                                  setFeedback({
                                    type: 'err',
                                    text: e instanceof Error ? e.message : 'Unable to download PDF.',
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              {locale === 'hi' ? 'डाउनलोड PDF' : 'Download PDF'}
                            </button>
                          ) : att.external_url ? (
                            <a
                              href={att.external_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-semibold text-blue-700 hover:underline"
                            >
                              Open
                            </a>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Graded Assignment Submission Box */}
                {lessonData.assignment && (
                  <div className="border border-slate-200 rounded-xl p-5 space-y-4 bg-slate-50/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                          {locale === 'hi' ? 'ग्रेडेड असाइनमेंट' : 'Graded Assignment'} · Max{' '}
                          {lessonData.assignment.max_marks} Marks
                        </p>
                        <h3 className="font-display text-base font-bold text-slate-900">
                          {pickLocale(locale, lessonData.assignment.title_en, lessonData.assignment.title_hi)}
                        </h3>
                      </div>
                      <span className="text-xs font-mono font-bold uppercase px-2.5 py-1 rounded bg-white border border-slate-200">
                        {lessonData.assignment.computed_status}
                      </span>
                    </div>

                    <p className="text-sm text-slate-700 whitespace-pre-line">
                      {pickLocale(
                        locale,
                        lessonData.assignment.instructions_en,
                        lessonData.assignment.instructions_hi
                      )}
                    </p>

                    {courseData.enrollmentAccessible && (
                      <form onSubmit={handleAssignmentSubmit} className="space-y-3 bg-white p-4 rounded-lg border border-slate-200">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700">
                            {locale === 'hi' ? 'अपने उत्तर लिखें' : 'Your Solution Steps / Response'}
                          </span>
                          <textarea
                            rows={4}
                            value={submissionText}
                            onChange={(e) => setSubmissionText(e.target.value)}
                            placeholder={
                              locale === 'hi'
                                ? 'चरण-दर-चरण उत्तर लिखें या नीचे पीडीएफ संलग्न करें...'
                                : 'Type your step-by-step solutions here or attach a PDF worksheet below...'
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </label>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                            <Upload className="w-4 h-4 text-slate-500" />
                            <span>{submissionFile ? submissionFile.name : 'Attach PDF / Image (Optional)'}</span>
                            <input
                              type="file"
                              accept=".pdf,.txt,.png,.jpg,.jpeg"
                              className="sr-only"
                              onChange={(ev) => {
                                const file = ev.target.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  setSubmissionFile({
                                    name: file.name,
                                    mime: file.type || 'application/pdf',
                                    base64: String(reader.result || ''),
                                  });
                                };
                                reader.readAsDataURL(file);
                              }}
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={submittingAssign}
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                          >
                            {submittingAssign ? 'Submitting...' : 'Submit Assignment'}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Submission History & Faculty Feedback */}
                    {lessonData.assignment.submissions.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-slate-200">
                        <p className="text-xs font-semibold text-slate-600">Submission History</p>
                        {lessonData.assignment.submissions.map((sub) => (
                          <div key={sub.id} className="p-3 bg-white border border-slate-200 rounded-lg text-xs space-y-1.5">
                            <div className="flex items-center justify-between text-slate-500 font-mono">
                              <span>Submitted: {sub.submitted_at.slice(0, 16)}</span>
                              <span className="uppercase font-bold text-slate-800">{sub.status}</span>
                            </div>
                            {sub.submission_text && <p className="text-slate-700 whitespace-pre-line">{sub.submission_text}</p>}
                            {sub.marks_awarded !== null && sub.marks_awarded !== undefined && (
                              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-900">
                                <p className="font-semibold font-mono">
                                  Faculty Grade: {sub.marks_awarded} / {lessonData.assignment?.max_marks}{' '}
                                  {sub.grade_label ? `(${sub.grade_label})` : ''}
                                </p>
                                {sub.feedback_text && <p className="mt-0.5">{sub.feedback_text}</p>}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Lesson Q&A Discussion */}
                <div className="border-t border-slate-200 pt-5 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-emerald-700" />
                    {locale === 'hi' ? 'इस पाठ पर प्रश्न पूछें (Q&A)' : 'Lesson Q&A Discussion'}
                  </h3>
                  {user && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!courseData || !lessonData || qText.trim().length < 5) return;
                        setPostingQ(true);
                        try {
                          await apiRequest(`/api/courses/${courseData.course.id}/questions`, {
                            method: 'POST',
                            body: { lesson_id: lessonData.lesson.id, question_text: qText.trim() },
                          });
                          setQText('');
                          await loadLesson(lessonData.lesson.id);
                        } catch (err) {
                          setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to post question.' });
                        } finally {
                          setPostingQ(false);
                        }
                      }}
                      className="flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="text"
                        value={qText}
                        onChange={(e) => setQText(e.target.value)}
                        placeholder={
                          locale === 'hi'
                            ? 'इस पाठ से जुड़ा कोई संदेह लिखें...'
                            : 'Ask a doubt about this lesson...'
                        }
                        className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={postingQ}
                        className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer shrink-0"
                      >
                        {postingQ ? '...' : locale === 'hi' ? 'भेजें' : 'Post'}
                      </button>
                    </form>
                  )}
                  {lessonQuestions.length > 0 && (
                    <div className="divide-y divide-slate-100">
                      {lessonQuestions.map((lq) => (
                        <div key={lq.id} className="py-2.5 text-sm space-y-1">
                          <p className="font-medium text-slate-900">{lq.question_text}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {lq.user_name || 'Student'} · {lq.created_at.slice(0, 10)}
                          </p>
                          {lq.reply_text && (
                            <p className="pl-3 border-l-2 border-emerald-500 text-xs text-slate-700 bg-emerald-50/60 py-1.5 pr-3 rounded-r">
                              <span className="font-semibold text-emerald-900">{lq.replied_by_name || 'Faculty'}: </span>
                              {lq.reply_text}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Lesson Footer Navigation & Complete Action */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={!prevLesson}
                  onClick={() => prevLesson && setActiveLessonId(prevLesson.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {locale === 'hi' ? 'पिछला पाठ' : 'Previous'}
                </button>

                {courseData.enrollmentAccessible && (
                  <button
                    type="button"
                    disabled={markingComplete || lessonData.progress?.status === 'completed'}
                    onClick={handleMarkComplete}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                      lessonData.progress?.status === 'completed'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-emerald-700 text-white hover:bg-emerald-800'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {lessonData.progress?.status === 'completed'
                      ? locale === 'hi'
                        ? 'पाठ पूर्ण हो चुका है'
                        : 'Lesson Completed'
                      : markingComplete
                      ? 'Saving...'
                      : locale === 'hi'
                      ? 'पूर्ण चिह्नित करें'
                      : 'Mark Lesson Complete'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!nextLesson}
                  onClick={() => nextLesson && setActiveLessonId(nextLesson.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  {locale === 'hi' ? 'अगला पाठ' : 'Next'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right Curriculum Tree Sidebar */}
        <aside
          className={`lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-4 ${
            mobileRailOpen ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="font-display text-sm font-bold text-slate-900">
              {locale === 'hi' ? 'कोर्स पाठ्यक्रम' : 'Course Curriculum'}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {courseData.progress?.completed_lessons ?? 0}/{flatLessons.length}
            </span>
          </div>

          <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
            {courseData.curriculum.map((subj) => (
              <div key={subj.id} className="space-y-2">
                <p className="text-xs font-bold text-slate-900">
                  {pickLocale(locale, subj.title_en, subj.title_hi)}
                </p>
                {subj.modules.map((mod) => (
                  <div key={mod.id} className="space-y-1.5 pl-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">
                      {pickLocale(locale, mod.title_en, mod.title_hi)}
                    </p>
                    {mod.chapters.map((ch) => (
                      <div key={ch.id} className="space-y-1">
                        <p className="text-xs font-medium text-slate-600">
                          {pickLocale(locale, ch.title_en, ch.title_hi)}
                        </p>
                        {ch.lessons.map((l) => {
                          const isActive = l.id === activeLessonId;
                          const done = l.progress_status === 'completed';
                          return (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => {
                                setActiveLessonId(l.id);
                                setMobileRailOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-blue-700 text-white font-semibold'
                                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                {done ? (
                                  <CheckCircle2
                                    className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-emerald-300' : 'text-emerald-600'}`}
                                  />
                                ) : l.can_access ? (
                                  <Play className="w-3 h-3 shrink-0" />
                                ) : (
                                  <Lock className="w-3 h-3 shrink-0 opacity-60" />
                                )}
                                <span className="truncate">{pickLocale(locale, l.title_en, l.title_hi)}</span>
                              </span>
                              <span className="font-mono opacity-75 shrink-0">{Math.round(l.duration_seconds / 60)}m</span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
