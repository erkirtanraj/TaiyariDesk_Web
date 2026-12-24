import {
  ArrowDown,
  ArrowUp,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  GraduationCap,
  LogOut,
  Megaphone,
  MessageSquare,
  Plus,
  Trash2,
  Upload,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { AuthUser, CourseAnnouncementItem, CourseQuestionItem, CurriculumSubject, Locale } from '../types';
import { InstructorPayoutPanel } from './AdminInstructorPayouts';
import { downloadAuthenticatedBlob } from './CourseCatalog';

interface InstructorWorkspacePayload {
  isGlobalAdmin: boolean;
  assignedCourses: Array<{
    id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    category_name_en: string;
    course_type: string;
    status: string;
    enrolled_count: number;
    lesson_count: number;
  }>;
  curriculumByCourse: Record<number, CurriculumSubject[]>;
  submissions: Array<{
    id: number;
    assignment_id: number;
    assignment_title_en: string;
    max_marks: number;
    course_id: number;
    course_title_en: string;
    student_name: string;
    submission_text: string;
    file_name: string;
    status: string;
    submitted_at: string;
    marks_awarded: number | null;
    grade_label: string | null;
    feedback_text: string | null;
  }>;
  studentProgress: Array<{
    course_id: number;
    course_title_en: string;
    student_name: string;
    enrollment_status: string;
    completed_lessons: number;
    total_lessons: number;
    completion_percent: number;
    total_study_seconds: number;
    last_accessed_at: string | null;
  }>;
  liveClasses: Array<{
    id: number;
    course_id: number;
    course_title_en: string;
    title_en: string;
    title_hi: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    meeting_url: string;
    recording_url: string;
    status: string;
    reminder_sent: number;
  }>;
  materials: Array<{
    id: number;
    course_id: number;
    course_title_en: string;
    title_en: string;
    access_type: string;
    file_name: string;
    file_size_bytes: number;
    download_count: number;
  }>;
  assignments: Array<{
    id: number;
    course_id: number;
    course_title_en: string;
    title_en: string;
    max_marks: number;
    due_at: string | null;
    submission_count: number;
  }>;
  phase2Tests: Array<{ id: number; slug: string; title_en: string; title_hi: string }>;
  announcements?: CourseAnnouncementItem[];
  questions?: CourseQuestionItem[];
}

interface InstructorDashboardProps {
  user: AuthUser;
  locale: Locale;
  onChangeLocale: (loc: Locale) => void;
  onSignOut: () => void;
}

type InstTab = 'curriculum' | 'grading' | 'live' | 'materials' | 'announcements' | 'qa' | 'progress' | 'payouts';

export function InstructorDashboard({ user, locale, onChangeLocale, onSignOut }: InstructorDashboardProps) {
  const [tab, setTab] = useState<InstTab>('curriculum');
  const [ws, setWs] = useState<InstructorWorkspacePayload | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // New Lesson Form
  const [chapterId, setChapterId] = useState('');
  const [lessonTitleEn, setLessonTitleEn] = useState('');
  const [lessonTitleHi, setLessonTitleHi] = useState('');
  const [lessonType, setLessonType] = useState('youtube');
  const [lessonUrl, setLessonUrl] = useState('');
  const [lessonContentEn, setLessonContentEn] = useState('');
  const [lessonNotesEn, setLessonNotesEn] = useState('');
  const [lessonNotesHi, setLessonNotesHi] = useState('');
  const [lessonDripAt, setLessonDripAt] = useState('');
  const [lessonAllowDownload, setLessonAllowDownload] = useState(false);
  const [lessonPracticeTestId, setLessonPracticeTestId] = useState('');
  const [lessonPreview, setLessonPreview] = useState(false);

  // Grading state keyed by submission ID
  const [gradeDrafts, setGradeDrafts] = useState<
    Record<number, { marks: string; grade: string; feedback: string }>
  >({});

  // Live class form
  const [liveTitle, setLiveTitle] = useState('');
  const [liveDate, setLiveDate] = useState('2027-02-01');
  const [liveStart, setLiveStart] = useState('19:00');
  const [liveEnd, setLiveEnd] = useState('20:30');
  const [liveUrl, setLiveUrl] = useState('https://meet.google.com/tdk-live-class');

  // Protected PDF material upload form
  const [matTitle, setMatTitle] = useState('');
  const [matAccess, setMatAccess] = useState('enrolled');
  const [matFile, setMatFile] = useState<{ name: string; mime: string; base64: string } | null>(null);

  // Announcements & Q&A state
  const [annTitleEn, setAnnTitleEn] = useState('');
  const [annTitleHi, setAnnTitleHi] = useState('');
  const [annBodyEn, setAnnBodyEn] = useState('');
  const [annBodyHi, setAnnBodyHi] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<InstructorWorkspacePayload>('/api/instructor/workspace');
      setWs(data);
      setSelectedCourseId((prev) => prev ?? data.assignedCourses[0]?.id ?? null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load Instructor Workspace.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const activeCurriculum = selectedCourseId && ws ? ws.curriculumByCourse[selectedCourseId] || [] : [];
  const flatChapters = activeCurriculum.flatMap((s) =>
    s.modules.flatMap((m) =>
      m.chapters.map((ch) => ({
        id: ch.id,
        label: `${s.title_en} › ${m.title_en} › ${ch.title_en}`,
      }))
    )
  );

  useEffect(() => {
    if (!chapterId && flatChapters[0]) {
      setChapterId(String(flatChapters[0].id));
    }
  }, [chapterId, flatChapters]);

  const handleAddLesson = async (e: FormEvent) => {
    e.preventDefault();
    if (!chapterId) {
      setFeedback({ type: 'err', text: 'Select a target chapter first.' });
      return;
    }
    setFeedback(null);
    try {
      await apiRequest(`/api/lms/chapters/${chapterId}/lessons`, {
        method: 'POST',
        body: {
          title_en: lessonTitleEn,
          title_hi: lessonTitleHi || lessonTitleEn,
          lesson_type: lessonType,
          external_url: lessonUrl,
          content_en: lessonContentEn,
          notes_en: lessonNotesEn,
          notes_hi: lessonNotesHi,
          drip_release_at: lessonDripAt || null,
          allow_download: lessonAllowDownload ? 1 : 0,
          practice_test_id: lessonPracticeTestId ? Number(lessonPracticeTestId) : null,
          is_preview: lessonPreview,
        },
      });
      setLessonTitleEn('');
      setLessonTitleHi('');
      setLessonUrl('');
      setLessonContentEn('');
      setLessonNotesEn('');
      setLessonNotesHi('');
      setLessonDripAt('');
      setLessonAllowDownload(false);
      setFeedback({ type: 'ok', text: 'Lesson published and enrolled students notified.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to add lesson.' });
    }
  };

  const handleDeleteLesson = async (lessonId: number) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/lms/lessons/${lessonId}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Lesson deleted.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete lesson.' });
    }
  };

  const handlePostAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setFeedback(null);
    try {
      await apiRequest(`/api/lms/courses/${selectedCourseId}/announcements`, {
        method: 'POST',
        body: {
          title_en: annTitleEn,
          title_hi: annTitleHi || annTitleEn,
          body_en: annBodyEn,
          body_hi: annBodyHi || annBodyEn,
          is_pinned: annPinned ? 1 : 0,
        },
      });
      setAnnTitleEn('');
      setAnnTitleHi('');
      setAnnBodyEn('');
      setAnnBodyHi('');
      setAnnPinned(false);
      setFeedback({ type: 'ok', text: 'Announcement published to enrolled students.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to post announcement.' });
    }
  };

  const handleDeleteAnnouncement = async (annId: number) => {
    try {
      await apiRequest(`/api/lms/announcements/${annId}`, { method: 'DELETE' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete announcement.' });
    }
  };

  const handleReplyQuestion = async (qId: number) => {
    const reply = (replyDrafts[qId] || '').trim();
    if (!reply) return;
    try {
      await apiRequest(`/api/lms/questions/${qId}/reply`, {
        method: 'POST',
        body: { reply_text: reply },
      });
      setReplyDrafts((prev) => ({ ...prev, [qId]: '' }));
      setFeedback({ type: 'ok', text: 'Reply sent to student.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to send reply.' });
    }
  };

  const handleReorderLessons = async (courseId: number, lessonIds: number[], idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= lessonIds.length) return;
    const next = [...lessonIds];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    try {
      await apiRequest('/api/lms/reorder', {
        method: 'POST',
        body: { entity: 'lesson', course_id: courseId, ordered_ids: next },
      });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Reorder failed.' });
    }
  };

  const handleGradeSubmission = async (subId: number) => {
    const draft = gradeDrafts[subId];
    if (!draft || draft.marks === '') {
      setFeedback({ type: 'err', text: 'Enter numeric marks before saving evaluation.' });
      return;
    }
    setFeedback(null);
    try {
      await apiRequest(`/api/instructor/submissions/${subId}/grade`, {
        method: 'POST',
        body: {
          marks_awarded: Number(draft.marks),
          grade_label: draft.grade || 'A',
          feedback_text: draft.feedback || 'Well structured solution.',
        },
      });
      setFeedback({ type: 'ok', text: 'Submission evaluated and student notified.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save grade.' });
    }
  };

  const handleScheduleLive = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setFeedback(null);
    try {
      await apiRequest('/api/lms/live-classes', {
        method: 'POST',
        body: {
          course_id: selectedCourseId,
          title_en: liveTitle,
          scheduled_date: liveDate,
          start_time: liveStart,
          end_time: liveEnd,
          meeting_url: liveUrl,
        },
      });
      setLiveTitle('');
      setFeedback({ type: 'ok', text: 'Live class scheduled for your assigned course.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to schedule live class.' });
    }
  };

  const handleUploadMaterial = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId || !matFile) {
      setFeedback({ type: 'err', text: 'Select an assigned course and a valid PDF file.' });
      return;
    }
    setFeedback(null);
    try {
      await apiRequest('/api/lms/materials', {
        method: 'POST',
        body: {
          course_id: selectedCourseId,
          title_en: matTitle,
          access_type: matAccess,
          file_name: matFile.name,
          mime_type: matFile.mime,
          file_base64: matFile.base64,
        },
      });
      setMatTitle('');
      setMatFile(null);
      setFeedback({ type: 'ok', text: 'Protected PDF uploaded outside public web root.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed.' });
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            {locale === 'hi' ? 'शिक्षक एवं संकाय पोर्टल (सीमित कोर्स प्रवेश)' : 'Scoped Instructor & Faculty Portal'}
          </p>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-sky-400" />
            {user.name}
          </h1>
          <p className="text-xs text-slate-300">
            {locale === 'hi'
              ? 'आप केवल अपने आवंटित कोर्स, पाठ, लाइव कक्षाएं और असाइनमेंट प्रबंधित कर सकते हैं।'
              : 'You can manage lessons, protected study PDFs, live classes, student progress, and assignment grading strictly for your assigned courses.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onChangeLocale(locale === 'en' ? 'hi' : 'en')}
            className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            {locale === 'en' ? 'हिंदी' : 'English'}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-red-600/90 hover:bg-red-700 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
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

      {loading ? (
        <p className="text-sm text-slate-500">Loading Instructor Workspace...</p>
      ) : !ws || ws.assignedCourses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="font-display text-lg font-bold text-slate-900">No Courses Assigned Yet</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Your instructor account is active, and access to unassigned courses and platform settings is restricted by policy. Ask a TaiyariDesk Administrator to assign courses to your faculty account.
          </p>
        </div>
      ) : (
        <>
          {/* Course Selector & Scoped Sub-Nav */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-2.5">
              <label htmlFor="inst-course-select" className="text-xs font-semibold uppercase text-slate-500">
                Assigned Course:
              </label>
              <select
                id="inst-course-select"
                value={selectedCourseId || ''}
                onChange={(e) => {
                  setSelectedCourseId(Number(e.target.value));
                  setChapterId('');
                }}
                className="px-3 py-1.5 text-sm font-semibold border border-slate-300 rounded-lg bg-white"
              >
                {ws.assignedCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title_en} ({c.enrolled_count} enrolled)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['curriculum', 'Curriculum & Lessons', BookOpen],
                  ['grading', `Grading Queue (${ws.submissions.filter((s) => s.status === 'submitted').length})`, ClipboardList],
                  ['live', 'Live Classes', Video],
                  ['materials', 'Protected PDFs', FileText],
                  ['announcements', 'Announcements', Megaphone],
                  ['qa', `Q&A (${(ws.questions || []).filter((q) => !q.reply_text).length})`, MessageSquare],
                  ['progress', 'Student Progress', Users],
                  ['payouts', 'Earnings & Payouts', Wallet],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    tab === key ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* TAB 1: CURRICULUM & LESSON REORDER */}
          {tab === 'curriculum' && selectedCourseId && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Course Hierarchy & Lesson Reordering
                </h2>
                {activeCurriculum.map((subj) => (
                  <div key={subj.id} className="border border-slate-200 rounded-lg p-3.5 space-y-3">
                    <p className="font-semibold text-sm text-slate-900">{subj.title_en}</p>
                    {subj.modules.map((mod) => (
                      <div key={mod.id} className="pl-3 space-y-2">
                        <p className="text-xs font-bold uppercase text-blue-700">{mod.title_en}</p>
                        {mod.chapters.map((ch) => {
                          const ids = ch.lessons.map((l) => l.id);
                          return (
                            <div key={ch.id} className="pl-3 border-l border-slate-200 space-y-1.5">
                              <p className="text-xs font-semibold text-slate-700">{ch.title_en}</p>
                              {ch.lessons.map((l, idx) => (
                                <div
                                  key={l.id}
                                  className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 rounded-lg text-xs"
                                >
                                  <span className="font-medium text-slate-800 truncate">
                                    {idx + 1}. {l.title_en}{' '}
                                    <span className="text-slate-400 font-mono">({l.lesson_type})</span>
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      aria-label={`Move ${l.title_en} up`}
                                      disabled={idx === 0}
                                      onClick={() => handleReorderLessons(selectedCourseId, ids, idx, -1)}
                                      className="p-1 border border-slate-300 rounded bg-white disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Move ${l.title_en} down`}
                                      disabled={idx === ids.length - 1}
                                      onClick={() => handleReorderLessons(selectedCourseId, ids, idx, 1)}
                                      className="p-1 border border-slate-300 rounded bg-white disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Delete ${l.title_en}`}
                                      onClick={() => handleDeleteLesson(l.id)}
                                      className="p-1 border border-red-200 rounded bg-white text-red-600 hover:bg-red-50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddLesson} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
                <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-blue-700" /> Add Lesson to Assigned Course
                </h2>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600">Target Chapter</span>
                  <select
                    value={chapterId}
                    onChange={(e) => setChapterId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {flatChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <input
                  type="text"
                  required
                  value={lessonTitleEn}
                  onChange={(e) => setLessonTitleEn(e.target.value)}
                  placeholder="Lesson Title (English)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={lessonTitleHi}
                  onChange={(e) => setLessonTitleHi(e.target.value)}
                  placeholder="Lesson Title (Hindi — optional)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={lessonType}
                  onChange={(e) => setLessonType(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="video">Protected / Direct Video (MP4/HLS)</option>
                  <option value="youtube">YouTube / Unlisted Video</option>
                  <option value="pdf">PDF Study Notes</option>
                  <option value="audio">Audio Lesson</option>
                  <option value="text">Text Lesson</option>
                  <option value="live">Live Class Session</option>
                  <option value="assignment">Assignment</option>
                  <option value="practice_test">Practice Test (Phase 2 CBT Engine)</option>
                  <option value="external">External Learning Resource</option>
                  <option value="downloadable">Downloadable Study Material</option>
                </select>
                {lessonType === 'practice_test' ? (
                  <select
                    value={lessonPracticeTestId}
                    onChange={(e) => setLessonPracticeTestId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Phase 2 Published Test...</option>
                    {ws.phase2Tests.map((tItem) => (
                      <option key={tItem.id} value={tItem.id}>
                        {tItem.title_en}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="url"
                    value={lessonUrl}
                    onChange={(e) => setLessonUrl(e.target.value)}
                    placeholder="Video / YouTube / Audio / Live / External URL (https://...)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                )}
                <textarea
                  rows={2}
                  value={lessonContentEn}
                  onChange={(e) => setLessonContentEn(e.target.value)}
                  placeholder="Lesson description / body..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={lessonNotesEn}
                    onChange={(e) => setLessonNotesEn(e.target.value)}
                    placeholder="Lesson notes (EN)"
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={lessonNotesHi}
                    onChange={(e) => setLessonNotesHi(e.target.value)}
                    placeholder="Lesson notes (HI)"
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Drip Release Date (optional)</span>
                  <input
                    type="datetime-local"
                    value={lessonDripAt}
                    onChange={(e) => setLessonDripAt(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </label>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={lessonPreview}
                      onChange={(e) => setLessonPreview(e.target.checked)}
                    />
                    Free Preview
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={lessonAllowDownload}
                      onChange={(e) => setLessonAllowDownload(e.target.checked)}
                    />
                    Allow Download
                  </label>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Publish Lesson
                </button>
              </form>
            </div>
          )}

          {/* TAB 2: ASSIGNMENT SUBMISSIONS & GRADING */}
          {tab === 'grading' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-base font-bold text-slate-900">
                Student Assignment Submissions (Assigned Courses Only)
              </h2>
              {ws.submissions.length === 0 ? (
                <p className="text-sm text-slate-500">No student submissions in your assigned courses yet.</p>
              ) : (
                <div className="space-y-4">
                  {ws.submissions.map((sub) => {
                    const draft = gradeDrafts[sub.id] || {
                      marks: sub.marks_awarded !== null ? String(sub.marks_awarded) : '',
                      grade: sub.grade_label || 'A',
                      feedback: sub.feedback_text || '',
                    };
                    return (
                      <div key={sub.id} className="border border-slate-200 rounded-xl p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-bold text-slate-900">{sub.student_name}</span> ·{' '}
                            <span className="text-blue-700 font-semibold">{sub.assignment_title_en}</span>
                          </div>
                          <span className="font-mono uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {sub.status} · Max {sub.max_marks}
                          </span>
                        </div>
                        {sub.submission_text && (
                          <p className="text-sm bg-slate-50 p-3 rounded-lg whitespace-pre-line text-slate-800">
                            {sub.submission_text}
                          </p>
                        )}
                        {sub.file_name && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedBlob(`/api/assignments/submissions/${sub.id}/file`, sub.file_name)
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> Download Student File: {sub.file_name}
                          </button>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                          <input
                            type="number"
                            min={0}
                            max={sub.max_marks}
                            step="0.5"
                            placeholder={`Marks / ${sub.max_marks}`}
                            value={draft.marks}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({
                                ...prev,
                                [sub.id]: { ...draft, marks: e.target.value },
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                          />
                          <input
                            type="text"
                            placeholder="Grade (e.g. A+)"
                            value={draft.grade}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({
                                ...prev,
                                [sub.id]: { ...draft, grade: e.target.value },
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                          />
                          <input
                            type="text"
                            placeholder="Constructive faculty feedback..."
                            value={draft.feedback}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({
                                ...prev,
                                [sub.id]: { ...draft, feedback: e.target.value },
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => handleGradeSubmission(sub.id)}
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Save Grade
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: LIVE CLASSES */}
          {tab === 'live' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">Scheduled Live Classes</h2>
                {ws.liveClasses.map((lc) => (
                  <div key={lc.id} className="border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">{lc.title_en}</p>
                      <p className="text-xs text-slate-500 font-mono flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        {lc.scheduled_date} · {lc.start_time}–{lc.end_time} · {lc.status.toUpperCase()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await apiRequest<{ notifiedCount: number }>(
                            `/api/lms/live-classes/${lc.id}/remind`,
                            { method: 'POST' }
                          );
                          setFeedback({ type: 'ok', text: `Reminder sent to ${r.notifiedCount} enrolled student(s).` });
                        } catch (e) {
                          setFeedback({ type: 'err', text: e instanceof Error ? e.message : 'Failed to send reminder.' });
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg cursor-pointer"
                    >
                      <Bell className="w-3.5 h-3.5" /> Send Reminder
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleScheduleLive} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">Schedule Live Session</h2>
                <input
                  type="text"
                  required
                  value={liveTitle}
                  onChange={(e) => setLiveTitle(e.target.value)}
                  placeholder="Session Title"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="date"
                    required
                    value={liveDate}
                    onChange={(e) => setLiveDate(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="time"
                    required
                    value={liveStart}
                    onChange={(e) => setLiveStart(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="time"
                    required
                    value={liveEnd}
                    onChange={(e) => setLiveEnd(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <input
                  type="url"
                  required
                  value={liveUrl}
                  onChange={(e) => setLiveUrl(e.target.value)}
                  placeholder="Meeting URL (Google Meet / Zoom / YouTube Live)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Schedule Live Class
                </button>
              </form>
            </div>
          )}

          {/* TAB 4: PROTECTED PDF MATERIALS */}
          {tab === 'materials' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">Private Vault Study PDFs</h2>
                {ws.materials.map((m) => (
                  <div key={m.id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">{m.title_en}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        {m.access_type.toUpperCase()} · {Math.max(1, Math.round(m.file_size_bytes / 1024))} KB ·{' '}
                        {m.download_count} downloads
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadAuthenticatedBlob(`/api/materials/${m.id}/download`, m.file_name)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Download
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleUploadMaterial} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">Upload Protected PDF Note</h2>
                <input
                  type="text"
                  required
                  value={matTitle}
                  onChange={(e) => setMatTitle(e.target.value)}
                  placeholder="Material Title"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={matAccess}
                  onChange={(e) => setMatAccess(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="enrolled">Enrolled Students Only (Protected)</option>
                  <option value="free">Free Public Download</option>
                </select>
                <label className="flex items-center gap-2 p-3 border border-dashed border-slate-300 rounded-lg text-xs text-slate-700 cursor-pointer">
                  <Upload className="w-4 h-4 text-blue-700" />
                  <span>{matFile ? matFile.name : 'Choose PDF file (max 5 MB, validated magic bytes)'}</span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    onChange={(ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () =>
                        setMatFile({ name: f.name, mime: f.type || 'application/pdf', base64: String(reader.result || '') });
                      reader.readAsDataURL(f);
                    }}
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Store in Private Vault
                </button>
              </form>
            </div>
          )}

          {/* TAB: ANNOUNCEMENTS */}
          {tab === 'announcements' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">Published Course Announcements</h2>
                {(ws.announcements || []).filter((a) => !selectedCourseId || a.course_id === selectedCourseId).length === 0 ? (
                  <p className="text-sm text-slate-500">No announcements posted for this course yet.</p>
                ) : (
                  (ws.announcements || [])
                    .filter((a) => !selectedCourseId || a.course_id === selectedCourseId)
                    .map((a) => (
                      <div key={a.id} className="border border-slate-200 rounded-lg p-3.5 flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-slate-900">
                            {a.is_pinned ? '📌 ' : ''}
                            {a.title_en}
                          </p>
                          <p className="text-xs text-slate-600">{a.body_en}</p>
                          <p className="text-[11px] font-mono text-slate-400">{a.created_at.slice(0, 10)}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteAnnouncement(a.id)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          aria-label="Delete announcement"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                )}
              </div>
              <form onSubmit={handlePostAnnouncement} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">Post Announcement</h2>
                <input
                  required
                  value={annTitleEn}
                  onChange={(e) => setAnnTitleEn(e.target.value)}
                  placeholder="Title (English)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  value={annTitleHi}
                  onChange={(e) => setAnnTitleHi(e.target.value)}
                  placeholder="Title (Hindi — optional)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <textarea
                  required
                  rows={3}
                  value={annBodyEn}
                  onChange={(e) => setAnnBodyEn(e.target.value)}
                  placeholder="Message (English)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <textarea
                  rows={2}
                  value={annBodyHi}
                  onChange={(e) => setAnnBodyHi(e.target.value)}
                  placeholder="Message (Hindi — optional)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
                  Pin to top of course page
                </label>
                <button
                  type="submit"
                  className="w-full py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Publish Announcement
                </button>
              </form>
            </div>
          )}

          {/* TAB: STUDENT Q&A REPLIES */}
          {tab === 'qa' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-base font-bold text-slate-900">Student Questions & Faculty Replies</h2>
              {(ws.questions || []).filter((q) => !selectedCourseId || q.course_id === selectedCourseId).length === 0 ? (
                <p className="text-sm text-slate-500">No student questions submitted for this course yet.</p>
              ) : (
                <div className="space-y-3">
                  {(ws.questions || [])
                    .filter((q) => !selectedCourseId || q.course_id === selectedCourseId)
                    .map((q) => (
                      <div key={q.id} className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900">{q.user_name || 'Student'}</span>
                          <span className="font-mono text-slate-400">{q.created_at.slice(0, 10)}</span>
                        </div>
                        <p className="text-sm text-slate-800">{q.question_text}</p>
                        {q.reply_text && (
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                            <span className="font-bold">Replied:</span> {q.reply_text}
                          </div>
                        )}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={replyDrafts[q.id] || ''}
                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                            placeholder={q.reply_text ? 'Update faculty reply...' : 'Write a helpful answer...'}
                            className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => handleReplyQuestion(q.id)}
                            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            Reply
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: STUDENT PROGRESS */}
          {tab === 'progress' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 overflow-x-auto">
              <h2 className="font-display text-base font-bold text-slate-900">
                Enrolled Student Progress (Assigned Courses Only)
              </h2>
              {ws.studentProgress.length === 0 ? (
                <p className="text-sm text-slate-500">No enrolled students yet for your assigned courses.</p>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase">
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Course</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Completion</th>
                      <th className="py-2">Study Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ws.studentProgress.map((sp, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900">{sp.student_name}</td>
                        <td className="py-2.5 pr-3 text-slate-600">{sp.course_title_en}</td>
                        <td className="py-2.5 pr-3 font-mono uppercase">{sp.enrollment_status}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-emerald-700">
                          {sp.completion_percent}% ({sp.completed_lessons}/{sp.total_lessons})
                        </td>
                        <td className="py-2.5 font-mono tabular-nums text-slate-600">
                          {Math.round(sp.total_study_seconds / 60)} min
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'payouts' && <InstructorPayoutPanel />}
        </>
      )}
    </main>
  );
}
