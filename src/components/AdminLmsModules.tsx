import {
  ArrowDown,
  ArrowUp,
  Award,
  Bell,
  BookOpen,
  Calendar,
  Copy,
  Download,
  FileText,
  GraduationCap,
  Layers,
  Megaphone,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Star,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { CourseAnnouncementItem, CourseReviewItem, CurriculumSubject, Locale } from '../types';
import { downloadAuthenticatedBlob } from './CourseCatalog';

interface AdminLmsPayload {
  categories: Array<{ id: number; slug: string; name_en: string; name_hi: string }>;
  courses: Array<{
    id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    category_name_en: string;
    course_type: string;
    price_inr: number;
    discount_price_inr: number;
    status: string;
    is_featured: number;
    lesson_count: number;
    enrolled_count: number;
  }>;
  curriculumByCourse: Record<number, CurriculumSubject[]>;
  instructorUsers: Array<{ id: number; name: string; email: string }>;
  instructorAssignments: Array<{
    id: number;
    course_id: number;
    user_id: number;
    instructor_name: string;
    instructor_email: string;
    course_title_en: string;
    role_label: string;
  }>;
  enrollments: Array<{
    id: number;
    user_id: number;
    course_id: number;
    student_name: string;
    student_email: string;
    course_title_en: string;
    enrollment_type: string;
    status: string;
    refund_status: string;
    completion_percent: number;
    expires_at: string | null;
    enrolled_at: string;
  }>;
  students: Array<{ id: number; name: string; email: string }>;
  materials: Array<{
    id: number;
    course_title_en: string | null;
    title_en: string;
    access_type: string;
    file_name: string;
    file_size_bytes: number;
    download_count: number;
    is_active: number;
  }>;
  liveClasses: Array<{
    id: number;
    course_id: number;
    course_title_en: string;
    title_en: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    status: string;
    meeting_url: string;
  }>;
  certificateTemplates: Array<{ id: number; name: string; signature_name: string; is_default: number }>;
  certificates: Array<{
    id: number;
    certificate_number: string;
    student_name_snapshot: string;
    student_email: string;
    course_title_snapshot: string;
    completion_percent: number;
    issued_at: string;
    revoked_at: string | null;
  }>;
  phase2Tests: Array<{ id: number; slug: string; title_en: string; title_hi: string }>;
  lmsSettings: Record<string, string>;
  reviews?: CourseReviewItem[];
  announcements?: CourseAnnouncementItem[];
  canonicalSubjects?: Array<{ id: number; slug: string; subject_code: string; name_en: string; name_hi: string; exam_name_en: string }>;
  courseSubjectLinks?: Array<{ course_id: number; subject_id: number }>;
  summaryKpis?: {
    totalCourses: number;
    publishedCourses: number;
    draftCourses: number;
    totalModules: number;
    totalChapters: number;
    totalLessons: number;
    activeEnrollments: number;
    expiredEnrollments: number;
    totalTestSeries: number;
    totalTests: number;
    totalAttempts: number;
    courseRevenueInr: number;
    testSeriesRevenueInr: number;
  };
}

type AdminLmsSubTab =
  | 'courses'
  | 'curriculum'
  | 'enrollments'
  | 'materials'
  | 'live'
  | 'reviews'
  | 'certificates';

interface AdminLmsModulesProps {
  locale: Locale;
  onFlash: (type: 'ok' | 'err', text: string) => void;
}

export function AdminLmsModules({ onFlash }: AdminLmsModulesProps) {
  const [subTab, setSubTab] = useState<AdminLmsSubTab>('courses');
  const [data, setData] = useState<AdminLmsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Course creation form
  const [courseCatId, setCourseCatId] = useState('');
  const [courseTitleEn, setCourseTitleEn] = useState('');
  const [courseTitleHi, setCourseTitleHi] = useState('');
  const [courseShortEn, setCourseShortEn] = useState('');
  const [courseType, setCourseType] = useState<'free' | 'paid' | 'subscription'>('free');
  const [coursePrice, setCoursePrice] = useState('0');
  const [courseDiscount, setCourseDiscount] = useState('0');
  const [courseLevel, setCourseLevel] = useState('Beginner');
  const [courseFormat, setCourseFormat] = useState('recorded');
  const [courseValidityDays, setCourseValidityDays] = useState('365');
  const [courseCapacity, setCourseCapacity] = useState('0');
  const [courseCode, setCourseCode] = useState('');
  const [courseBannerUrl, setCourseBannerUrl] = useState('');
  const [courseThumbUrl, setCourseThumbUrl] = useState('');
  const [courseScheduledPublish, setCourseScheduledPublish] = useState('');
  const [courseSubjectIds, setCourseSubjectIds] = useState<number[]>([]);
  const [courseSearch, setCourseSearch] = useState('');
  const [selectedCourseIds, setSelectedCourseIds] = useState<number[]>([]);
  const [dragLesson, setDragLesson] = useState<{ chapterId: number; index: number } | null>(null);
  const [annCourseId, setAnnCourseId] = useState('');
  const [annTitleEn, setAnnTitleEn] = useState('');
  const [annBodyEn, setAnnBodyEn] = useState('');

  // Instructor assignment form
  const [assignCourseId, setAssignCourseId] = useState('');
  const [assignInstId, setAssignInstId] = useState('');

  // Curriculum Builder state
  const [builderCourseId, setBuilderCourseId] = useState<number | null>(null);
  const [newSubjTitle, setNewSubjTitle] = useState('');
  const [targetSubjId, setTargetSubjId] = useState('');
  const [newModTitle, setNewModTitle] = useState('');
  const [targetModId, setTargetModId] = useState('');
  const [newChapTitle, setNewChapTitle] = useState('');
  const [targetChapId, setTargetChapId] = useState('');
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [newLessonType, setNewLessonType] = useState('youtube');
  const [newLessonUrl, setNewLessonUrl] = useState('');
  const [newLessonTestId, setNewLessonTestId] = useState('');

  // Manual Enrollment grant form
  const [enrollUserId, setEnrollUserId] = useState('');
  const [enrollCourseId, setEnrollCourseId] = useState('');
  const [enrollType, setEnrollType] = useState<'admin_grant' | 'free' | 'paid' | 'subscription'>('admin_grant');
  const [enrollExpires, setEnrollExpires] = useState('');

  // Material upload form
  const [matCourseId, setMatCourseId] = useState('');
  const [matTitle, setMatTitle] = useState('');
  const [matAccess, setMatAccess] = useState('enrolled');
  const [matFile, setMatFile] = useState<{ name: string; mime: string; base64: string } | null>(null);

  // Live class form
  const [liveCourseId, setLiveCourseId] = useState('');
  const [liveTitle, setLiveTitle] = useState('');
  const [liveDate, setLiveDate] = useState('2027-02-10');
  const [liveStart, setLiveStart] = useState('19:00');
  const [liveEnd, setLiveEnd] = useState('20:30');
  const [liveUrl, setLiveUrl] = useState('https://meet.google.com/tdk-admin-live');

  // Settings draft
  const [settingsDraft, setSettingsDraft] = useState<Record<string, string>>({});

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminLmsPayload>('/api/admin/lms/overview');
      setData(res);
      setSettingsDraft(res.lmsSettings || {});
      if (!courseCatId && res.categories[0]) setCourseCatId(String(res.categories[0].id));
      if (!assignCourseId && res.courses[0]) setAssignCourseId(String(res.courses[0].id));
      if (!assignInstId && res.instructorUsers[0]) setAssignInstId(String(res.instructorUsers[0].id));
      if (!builderCourseId && res.courses[0]) setBuilderCourseId(res.courses[0].id);
      if (!enrollUserId && res.students[0]) setEnrollUserId(String(res.students[0].id));
      if (!enrollCourseId && res.courses[0]) setEnrollCourseId(String(res.courses[0].id));
      if (!matCourseId && res.courses[0]) setMatCourseId(String(res.courses[0].id));
      if (!liveCourseId && res.courses[0]) setLiveCourseId(String(res.courses[0].id));
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Unable to load Admin LMS module.');
    } finally {
      setLoading(false);
    }
  }, [
    onFlash,
    courseCatId,
    assignCourseId,
    assignInstId,
    builderCourseId,
    enrollUserId,
    enrollCourseId,
    matCourseId,
    liveCourseId,
  ]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleCreateCourse = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/lms/courses', {
        method: 'POST',
        body: {
          category_id: Number(courseCatId),
          title_en: courseTitleEn,
          title_hi: courseTitleHi || courseTitleEn,
          short_description_en: courseShortEn,
          description_en: courseShortEn,
          course_type: courseType,
          course_format: courseFormat,
          course_code: courseCode.trim() || undefined,
          validity_days: Number(courseValidityDays || 365),
          enrollment_capacity: Number(courseCapacity || 0),
          scheduled_publish_at: courseScheduledPublish || null,
          price_inr: Number(coursePrice || 0),
          discount_price_inr: Number(courseDiscount || 0),
          level: courseLevel,
          thumbnail_url: courseThumbUrl.trim() || null,
          banner_url: courseBannerUrl.trim() || null,
          subject_ids: courseSubjectIds,
          status: 'published',
        },
      });
      setCourseTitleEn('');
      setCourseTitleHi('');
      setCourseShortEn('');
      setCourseThumbUrl('');
      setCourseBannerUrl('');
      setCourseCode('');
      setCourseScheduledPublish('');
      setCourseSubjectIds([]);
      onFlash('ok', 'Course created and published to the LMS catalog.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to create course.');
    }
  };

  const handleDuplicateCourse = async (courseId: number) => {
    try {
      await apiRequest(`/api/admin/lms/courses/${courseId}/duplicate`, { method: 'POST' });
      onFlash('ok', 'Course duplicated as draft.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Duplicate failed.');
    }
  };

  const handleDeleteCourse = async (courseId: number) => {
    try {
      await apiRequest(`/api/admin/lms/courses/${courseId}`, { method: 'DELETE' });
      onFlash('ok', 'Course deleted.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Cannot delete course with active enrollments.');
    }
  };

  const handleBulkCourseAction = async (action: 'publish' | 'unpublish' | 'draft' | 'archive') => {
    if (selectedCourseIds.length === 0) return;
    try {
      await apiRequest('/api/admin/lms/courses/bulk', {
        method: 'POST',
        body: { ids: selectedCourseIds, action },
      });
      setSelectedCourseIds([]);
      onFlash('ok', `Updated ${selectedCourseIds.length} course(s) to ${action}.`);
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Bulk action failed.');
    }
  };

  const handleExportEnrollmentsCsv = () => {
    if (!data) return;
    const rows = [
      ['Student Name', 'Email', 'Course', 'Type', 'Status', 'Completion %', 'Enrolled At', 'Expires At'],
      ...data.enrollments.map((e) => [
        e.student_name,
        e.student_email,
        e.course_title_en,
        e.enrollment_type,
        e.status,
        String(e.completion_percent),
        e.enrolled_at,
        e.expires_at || '',
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'taiyaridesk-enrollments.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAssignInstructor = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignCourseId || !assignInstId) return;
    try {
      await apiRequest(`/api/admin/lms/courses/${assignCourseId}/instructors`, {
        method: 'POST',
        body: { user_id: Number(assignInstId), role_label: 'Lead Faculty' },
      });
      onFlash('ok', 'Instructor assigned to course.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Unable to assign instructor.');
    }
  };

  const handleGrantEnrollment = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/lms/enrollments', {
        method: 'POST',
        body: {
          user_id: Number(enrollUserId),
          course_id: Number(enrollCourseId),
          enrollment_type: enrollType,
          expires_at: enrollExpires || null,
        },
      });
      onFlash('ok', 'Enrollment granted and student notified.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to grant enrollment.');
    }
  };

  const handleUpdateEnrollmentStatus = async (id: number, status: string) => {
    try {
      await apiRequest(`/api/admin/lms/enrollments/${id}`, {
        method: 'PUT',
        body: { status },
      });
      onFlash('ok', `Enrollment #${id} updated to ${status}.`);
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to update enrollment.');
    }
  };

  const handleUploadMaterial = async (e: FormEvent) => {
    e.preventDefault();
    if (!matFile) {
      onFlash('err', 'Select a PDF file first.');
      return;
    }
    try {
      await apiRequest('/api/lms/materials', {
        method: 'POST',
        body: {
          course_id: matCourseId ? Number(matCourseId) : null,
          title_en: matTitle,
          access_type: matAccess,
          file_name: matFile.name,
          mime_type: matFile.mime,
          file_base64: matFile.base64,
        },
      });
      setMatTitle('');
      setMatFile(null);
      onFlash('ok', 'Protected PDF stored in private vault.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'PDF upload failed.');
    }
  };

  const handleScheduleLive = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/lms/live-classes', {
        method: 'POST',
        body: {
          course_id: Number(liveCourseId),
          title_en: liveTitle,
          scheduled_date: liveDate,
          start_time: liveStart,
          end_time: liveEnd,
          meeting_url: liveUrl,
        },
      });
      setLiveTitle('');
      onFlash('ok', 'Live class scheduled.');
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to schedule live class.');
    }
  };

  const handleReorder = async (entity: 'subject' | 'module' | 'chapter' | 'lesson', ids: number[], idx: number, dir: -1 | 1) => {
    if (!builderCourseId) return;
    const swap = idx + dir;
    if (swap < 0 || swap >= ids.length) return;
    const ordered = [...ids];
    [ordered[idx], ordered[swap]] = [ordered[swap], ordered[idx]];
    try {
      await apiRequest('/api/lms/reorder', {
        method: 'POST',
        body: { entity, course_id: builderCourseId, ordered_ids: ordered },
      });
      await loadOverview();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Reorder failed.');
    }
  };

  if (loading || !data) {
    return <p className="text-sm text-slate-500">Loading LMS Management Console...</p>;
  }

  const builderCurriculum = builderCourseId ? data.curriculumByCourse[builderCourseId] || [] : [];
  const allSubjects = builderCurriculum;
  const allModules = builderCurriculum.flatMap((s) => s.modules.map((m) => ({ ...m, subjTitle: s.title_en })));
  const allChapters = allModules.flatMap((m) =>
    m.chapters.map((c) => ({ ...c, label: `${m.subjTitle} › ${m.title_en} › ${c.title_en}` }))
  );

  return (
    <div className="space-y-6">
      {/* KPI Overview Strip */}
      {data.summaryKpis && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            ['Courses', `${data.summaryKpis.publishedCourses}/${data.summaryKpis.totalCourses}`],
            ['Modules / Ch', `${data.summaryKpis.totalModules}/${data.summaryKpis.totalChapters}`],
            ['Lessons', String(data.summaryKpis.totalLessons)],
            ['Enrollments', String(data.summaryKpis.activeEnrollments)],
            ['Test Series', `${data.summaryKpis.totalTestSeries} (${data.summaryKpis.totalTests} tests)`],
            ['Course Rev', `₹${data.summaryKpis.courseRevenueInr.toLocaleString('en-IN')}`],
          ].map(([label, val]) => (
            <div key={label} className="bg-white border border-slate-200 rounded-xl p-3.5">
              <p className="text-[11px] font-medium text-slate-500">{label}</p>
              <p className="font-mono-num text-lg font-bold text-slate-900 mt-0.5">{val}</p>
            </div>
          ))}
        </div>
      )}

      {/* Sub-tab bar */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ['courses', 'Courses & Faculty', BookOpen],
            ['curriculum', 'Curriculum Builder', Layers],
            ['enrollments', `Enrollments (${data.enrollments.length})`, Users],
            ['materials', 'Protected PDFs', FileText],
            ['live', 'Live Classes', Calendar],
            ['reviews', `Reviews & Announcements (${(data.reviews || []).length})`, Star],
            ['certificates', 'Certificates & LMS Settings', Award],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
              subTab === key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* 1. COURSES & FACULTY ASSIGNMENT */}
      {subTab === 'courses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900">
                  All LMS Courses ({data.courses.length})
                </h3>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    placeholder="Filter courses..."
                    className="pl-8 pr-3 py-1 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {selectedCourseIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs">
                  <span className="font-semibold text-blue-900">{selectedCourseIds.length} selected:</span>
                  {(['publish', 'unpublish', 'draft', 'archive'] as const).map((act) => (
                    <button
                      key={act}
                      type="button"
                      onClick={() => handleBulkCourseAction(act)}
                      className="px-2.5 py-1 bg-white border border-blue-300 rounded font-semibold text-blue-800 capitalize cursor-pointer hover:bg-blue-100"
                    >
                      {act}
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2.5">
                {data.courses
                  .filter((c) => !courseSearch.trim() || c.title_en.toLowerCase().includes(courseSearch.trim().toLowerCase()))
                  .map((c) => (
                  <div
                    key={c.id}
                    className="border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedCourseIds.includes(c.id)}
                        onChange={(e) =>
                          setSelectedCourseIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                          )
                        }
                        className="mt-1"
                        aria-label={`Select ${c.title_en}`}
                      />
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{c.title_en}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {c.category_name_en} · {c.course_type.toUpperCase()} · ₹{c.discount_price_inr || c.price_inr} ·{' '}
                          {c.lesson_count} lessons · {c.enrolled_count} enrolled
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        aria-label={`Status for ${c.title_en}`}
                        value={c.status}
                        onChange={async (e) => {
                          await apiRequest(`/api/admin/lms/courses/${c.id}`, {
                            method: 'PUT',
                            body: { status: e.target.value },
                          });
                          onFlash('ok', `Course status updated to ${e.target.value}.`);
                          loadOverview();
                        }}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="published">Published</option>
                        <option value="draft">Draft</option>
                        <option value="unpublished">Unpublished</option>
                        <option value="archived">Archived</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleDuplicateCourse(c.id)}
                        title="Duplicate Course"
                        className="p-1.5 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCourse(c.id)}
                        title="Delete Course (safe)"
                        className="p-1.5 border border-red-200 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-blue-700" /> Instructor Course Assignments (Scoped Isolation)
              </h3>
              <form onSubmit={handleAssignInstructor} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={assignCourseId}
                  onChange={(e) => setAssignCourseId(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {data.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title_en}
                    </option>
                  ))}
                </select>
                <select
                  value={assignInstId}
                  onChange={(e) => setAssignInstId(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {data.instructorUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Assign Instructor
                </button>
              </form>
              {data.instructorAssignments.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  {data.instructorAssignments.map((ia) => (
                    <div key={ia.id} className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-lg">
                      <span>
                        <strong>{ia.instructor_name}</strong> → {ia.course_title_en}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/lms/courses/${ia.course_id}/instructors/${ia.user_id}`, {
                            method: 'DELETE',
                          });
                          onFlash('ok', 'Instructor unassigned.');
                          loadOverview();
                        }}
                        className="text-red-600 font-semibold hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleCreateCourse} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-blue-700" /> Create New Course
            </h3>
            <select
              value={courseCatId}
              onChange={(e) => setCourseCatId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {data.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name_en}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={courseTitleEn}
              onChange={(e) => setCourseTitleEn(e.target.value)}
              placeholder="Course Title (English)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={courseTitleHi}
              onChange={(e) => setCourseTitleHi(e.target.value)}
              placeholder="Course Title (Hindi)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <textarea
              rows={2}
              value={courseShortEn}
              onChange={(e) => setCourseShortEn(e.target.value)}
              placeholder="Short description..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="url"
              aria-label="Course Thumbnail Image URL"
              value={courseThumbUrl}
              onChange={(e) => setCourseThumbUrl(e.target.value)}
              placeholder="Course Cover Image URL (optional)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="Course Code (e.g. TD-SSC-101)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="url"
                value={courseBannerUrl}
                onChange={(e) => setCourseBannerUrl(e.target.value)}
                placeholder="Banner URL (optional)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={courseType}
                onChange={(e) => setCourseType(e.target.value as 'free' | 'paid' | 'subscription')}
                className="px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="free">Free</option>
                <option value="paid">Paid</option>
                <option value="subscription">Subscription</option>
              </select>
              <select
                value={courseFormat}
                onChange={(e) => setCourseFormat(e.target.value)}
                className="px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="recorded">Recorded</option>
                <option value="live">Live</option>
                <option value="hybrid">Hybrid</option>
                <option value="foundation">Foundation</option>
                <option value="crash">Crash Course</option>
                <option value="exam_specific">Exam-Specific</option>
                <option value="practice">Practice-Based</option>
                <option value="premium">Premium</option>
              </select>
              <select
                value={courseLevel}
                onChange={(e) => setCourseLevel(e.target.value)}
                className="px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={courseValidityDays}
                onChange={(e) => setCourseValidityDays(e.target.value)}
                placeholder="Validity (days)"
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                value={courseCapacity}
                onChange={(e) => setCourseCapacity(e.target.value)}
                placeholder="Capacity (0 = unlimited)"
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">Scheduled Publish (optional)</span>
              <input
                type="datetime-local"
                value={courseScheduledPublish}
                onChange={(e) => setCourseScheduledPublish(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </label>
            {data.canonicalSubjects && data.canonicalSubjects.length > 0 && (
              <div className="border border-slate-200 rounded-lg p-2.5 max-h-28 overflow-y-auto space-y-1">
                <p className="text-[11px] font-semibold text-slate-600">Link Canonical Subjects:</p>
                {data.canonicalSubjects.map((cs) => (
                  <label key={cs.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={courseSubjectIds.includes(cs.id)}
                      onChange={(e) =>
                        setCourseSubjectIds((prev) =>
                          e.target.checked ? [...prev, cs.id] : prev.filter((id) => id !== cs.id)
                        )
                      }
                    />
                    <span>{cs.name_en} ({cs.exam_name_en})</span>
                  </label>
                ))}
              </div>
            )}
            {courseType !== 'free' && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={coursePrice}
                  onChange={(e) => setCoursePrice(e.target.value)}
                  placeholder="MRP (INR)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  min={0}
                  value={courseDiscount}
                  onChange={(e) => setCourseDiscount(e.target.value)}
                  placeholder="Discounted (INR)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Publish Course
            </button>
          </form>
        </div>
      )}

      {/* 2. 5-LEVEL CURRICULUM HIERARCHY BUILDER */}
      {subTab === 'curriculum' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">
                5-Level Hierarchy (Course → Subjects → Modules → Chapters → Lessons)
              </h3>
              <select
                value={builderCourseId || ''}
                onChange={(e) => setBuilderCourseId(Number(e.target.value))}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title_en}
                  </option>
                ))}
              </select>
            </div>

            {builderCurriculum.map((subj, sIdx) => (
              <div key={subj.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-slate-900">Subject: {subj.title_en}</p>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => handleReorder('subject', builderCurriculum.map((x) => x.id), sIdx, -1)}
                      className="p-1 border border-slate-200 rounded bg-slate-50 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReorder('subject', builderCurriculum.map((x) => x.id), sIdx, 1)}
                      className="p-1 border border-slate-200 rounded bg-slate-50 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {subj.modules.map((mod) => (
                  <div key={mod.id} className="pl-3 space-y-2">
                    <p className="text-xs font-bold uppercase text-blue-700">Module: {mod.title_en}</p>
                    {mod.chapters.map((ch) => (
                      <div key={ch.id} className="pl-3 border-l border-slate-200 space-y-1">
                        <p className="text-xs font-semibold text-slate-700">Chapter: {ch.title_en}</p>
                        {ch.lessons.map((l, lIdx) => (
                          <div
                            key={l.id}
                            draggable
                            onDragStart={() => setDragLesson({ chapterId: ch.id, index: lIdx })}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={async () => {
                              if (!dragLesson || dragLesson.chapterId !== ch.id || dragLesson.index === lIdx || !builderCourseId) {
                                setDragLesson(null);
                                return;
                              }
                              const ordered = ch.lessons.map((x) => x.id);
                              const [moved] = ordered.splice(dragLesson.index, 1);
                              ordered.splice(lIdx, 0, moved);
                              setDragLesson(null);
                              await apiRequest('/api/lms/reorder', {
                                method: 'POST',
                                body: { entity: 'lesson', course_id: builderCourseId, ordered_ids: ordered },
                              });
                              loadOverview();
                            }}
                            className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded text-xs cursor-grab active:cursor-grabbing"
                          >
                            <span>
                              {lIdx + 1}. {l.title_en} <span className="font-mono text-slate-400">[{l.lesson_type}]</span>
                            </span>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => handleReorder('lesson', ch.lessons.map((x) => x.id), lIdx, -1)}
                                className="p-1 border border-slate-200 rounded bg-white cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReorder('lesson', ch.lessons.map((x) => x.id), lIdx, 1)}
                                className="p-1 border border-slate-200 rounded bg-white cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/lms/lessons/${l.id}`, { method: 'DELETE' });
                                  onFlash('ok', 'Lesson deleted.');
                                  loadOverview();
                                }}
                                className="p-1 border border-red-200 rounded bg-white text-red-600 cursor-pointer"
                                aria-label={`Delete ${l.title_en}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <p className="text-xs font-bold uppercase text-slate-600">Add Subject / Module / Chapter</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSubjTitle}
                  onChange={(e) => setNewSubjTitle(e.target.value)}
                  placeholder="New Subject Title"
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!builderCourseId || !newSubjTitle.trim()) return;
                    await apiRequest(`/api/lms/courses/${builderCourseId}/subjects`, {
                      method: 'POST',
                      body: { title_en: newSubjTitle },
                    });
                    setNewSubjTitle('');
                    onFlash('ok', 'Subject added.');
                    loadOverview();
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                >
                  + Subject
                </button>
              </div>

              {allSubjects.length > 0 && (
                <div className="flex gap-2">
                  <select
                    value={targetSubjId || String(allSubjects[0].id)}
                    onChange={(e) => setTargetSubjId(e.target.value)}
                    className="w-1/3 px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {allSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title_en}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newModTitle}
                    onChange={(e) => setNewModTitle(e.target.value)}
                    placeholder="New Module Title"
                    className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const sid = targetSubjId || String(allSubjects[0]?.id || '');
                      if (!sid || !newModTitle.trim()) return;
                      await apiRequest(`/api/lms/subjects/${sid}/modules`, {
                        method: 'POST',
                        body: { title_en: newModTitle },
                      });
                      setNewModTitle('');
                      onFlash('ok', 'Module added.');
                      loadOverview();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                  >
                    + Mod
                  </button>
                </div>
              )}

              {allModules.length > 0 && (
                <div className="flex gap-2">
                  <select
                    value={targetModId || String(allModules[0].id)}
                    onChange={(e) => setTargetModId(e.target.value)}
                    className="w-1/3 px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {allModules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title_en}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newChapTitle}
                    onChange={(e) => setNewChapTitle(e.target.value)}
                    placeholder="New Chapter Title"
                    className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const mid = targetModId || String(allModules[0]?.id || '');
                      if (!mid || !newChapTitle.trim()) return;
                      await apiRequest(`/api/lms/modules/${mid}/chapters`, {
                        method: 'POST',
                        body: { title_en: newChapTitle },
                      });
                      setNewChapTitle('');
                      onFlash('ok', 'Chapter added.');
                      loadOverview();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                  >
                    + Chap
                  </button>
                </div>
              )}
            </div>

            {allChapters.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <p className="text-xs font-bold uppercase text-slate-600">Add Lesson to Chapter</p>
                <select
                  value={targetChapId || String(allChapters[0].id)}
                  onChange={(e) => setTargetChapId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {allChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newLessonTitle}
                  onChange={(e) => setNewLessonTitle(e.target.value)}
                  placeholder="Lesson Title"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <select
                  value={newLessonType}
                  onChange={(e) => setNewLessonType(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="video">Protected / Direct Video</option>
                  <option value="youtube">YouTube Video</option>
                  <option value="pdf">PDF Notes</option>
                  <option value="audio">Audio Lesson</option>
                  <option value="text">Text Lesson</option>
                  <option value="live">Live Class Lesson</option>
                  <option value="assignment">Assignment Lesson</option>
                  <option value="practice_test">Practice Test (Phase 2 CBT)</option>
                  <option value="external">External Resource</option>
                  <option value="downloadable">Downloadable Material</option>
                </select>
                {newLessonType === 'practice_test' ? (
                  <select
                    value={newLessonTestId}
                    onChange={(e) => setNewLessonTestId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Link Phase 2 Published Test...</option>
                    {data.phase2Tests.map((tItem) => (
                      <option key={tItem.id} value={tItem.id}>
                        {tItem.title_en}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="url"
                    value={newLessonUrl}
                    onChange={(e) => setNewLessonUrl(e.target.value)}
                    placeholder="Video / Resource URL"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const cid = targetChapId || String(allChapters[0]?.id || '');
                    if (!cid || !newLessonTitle.trim()) return;
                    await apiRequest(`/api/lms/chapters/${cid}/lessons`, {
                      method: 'POST',
                      body: {
                        title_en: newLessonTitle,
                        lesson_type: newLessonType,
                        external_url: newLessonUrl,
                        practice_test_id: newLessonTestId ? Number(newLessonTestId) : null,
                      },
                    });
                    setNewLessonTitle('');
                    setNewLessonUrl('');
                    onFlash('ok', 'Lesson added to curriculum.');
                    loadOverview();
                  }}
                  className="w-full py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Publish Lesson
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. ENROLLMENT MANAGEMENT */}
      {subTab === 'enrollments' && (
        <div className="space-y-5">
          <form onSubmit={handleGrantEnrollment} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Student</span>
              <select
                value={enrollUserId}
                onChange={(e) => setEnrollUserId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.email})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Course</span>
              <select
                value={enrollCourseId}
                onChange={(e) => setEnrollCourseId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title_en}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Type</span>
              <select
                value={enrollType}
                onChange={(e) => setEnrollType(e.target.value as typeof enrollType)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="admin_grant">Admin Grant</option>
                <option value="free">Free</option>
                <option value="paid">Paid (Verified)</option>
                <option value="subscription">Subscription</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Expiry (Optional)</span>
              <input
                type="date"
                value={enrollExpires}
                onChange={(e) => setEnrollExpires(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </label>
            <button
              type="submit"
              className="py-2 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Grant Enrollment
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">Enrollment Records</h3>
              <button
                type="button"
                onClick={handleExportEnrollmentsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Course</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Progress</th>
                  <th className="py-2">Status Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.enrollments.map((en) => (
                  <tr key={en.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-900">{en.student_name}</p>
                      <p className="text-slate-500">{en.student_email}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">{en.course_title_en}</td>
                    <td className="py-2.5 pr-3 font-mono uppercase">{en.enrollment_type}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">{en.completion_percent}%</td>
                    <td className="py-2.5">
                      <select
                        value={en.status}
                        onChange={(e) => handleUpdateEnrollmentStatus(en.id, e.target.value)}
                        className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                      >
                        <option value="active">Active</option>
                        <option value="completed">Completed</option>
                        <option value="suspended">Suspended</option>
                        <option value="expired">Expired</option>
                        <option value="cancelled">Cancelled</option>
                        <option value="refunded">Refunded</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. PROTECTED PDF STUDY MATERIALS */}
      {subTab === 'materials' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Private Vault Study Materials</h3>
            {data.materials.map((m) => (
              <div key={m.id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{m.title_en}</p>
                  <p className="text-slate-500 font-mono">
                    {m.course_title_en || 'Global'} · {m.access_type.toUpperCase()} · {m.download_count} downloads
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadAuthenticatedBlob(`/api/materials/${m.id}/download`, m.file_name)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleUploadMaterial} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Upload Protected PDF</h3>
            <select
              value={matCourseId}
              onChange={(e) => setMatCourseId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {data.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title_en}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={matTitle}
              onChange={(e) => setMatTitle(e.target.value)}
              placeholder="PDF Handbook Title"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={matAccess}
              onChange={(e) => setMatAccess(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="enrolled">Enrolled Students Only</option>
              <option value="free">Free Public PDF</option>
            </select>
            <label className="flex items-center gap-2 p-3 border border-dashed border-slate-300 rounded-lg text-xs text-slate-700 cursor-pointer">
              <Upload className="w-4 h-4 text-blue-700" />
              <span>{matFile ? matFile.name : 'Select PDF (stored outside public root)'}</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(ev) => {
                  const f = ev.target.files?.[0];
                  if (!f) return;
                  const r = new FileReader();
                  r.onload = () => setMatFile({ name: f.name, mime: f.type || 'application/pdf', base64: String(r.result || '') });
                  r.readAsDataURL(f);
                }}
              />
            </label>
            <button
              type="submit"
              className="w-full py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Upload to Private Vault
            </button>
          </form>
        </div>
      )}

      {/* 5. LIVE CLASSES */}
      {subTab === 'live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">All Scheduled Live Classes</h3>
            {data.liveClasses.map((lc) => (
              <div key={lc.id} className="border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{lc.title_en}</p>
                  <p className="text-slate-500 font-mono">
                    {lc.course_title_en} · {lc.scheduled_date} {lc.start_time}–{lc.end_time}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiRequest<{ notifiedCount: number }>(`/api/lms/live-classes/${lc.id}/remind`, {
                      method: 'POST',
                    });
                    onFlash('ok', `Sent reminders to ${r.notifiedCount} enrolled student(s).`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-blue-700 bg-blue-50 border border-blue-200 rounded-lg font-semibold cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" /> Remind
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleScheduleLive} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Schedule Live Class</h3>
            <select
              value={liveCourseId}
              onChange={(e) => setLiveCourseId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {data.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title_en}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={liveTitle}
              onChange={(e) => setLiveTitle(e.target.value)}
              placeholder="Live Session Title"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-3 gap-2">
              <input type="date" value={liveDate} onChange={(e) => setLiveDate(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="time" value={liveStart} onChange={(e) => setLiveStart(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="time" value={liveEnd} onChange={(e) => setLiveEnd(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <input
              type="url"
              required
              value={liveUrl}
              onChange={(e) => setLiveUrl(e.target.value)}
              placeholder="Meeting URL"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer">
              Schedule Session
            </button>
          </form>
        </div>
      )}

      {/* 5B. REVIEWS & ANNOUNCEMENTS MODERATION */}
      {subTab === 'reviews' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Star className="w-4 h-4 text-amber-500" /> Student Course Reviews ({(data.reviews || []).length})
            </h3>
            {(data.reviews || []).length === 0 ? (
              <p className="text-xs text-slate-500">No student reviews submitted yet.</p>
            ) : (
              (data.reviews || []).map((rv) => (
                <div key={rv.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {rv.user_name || 'Student'} · {rv.rating}/5 ★
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={rv.status || 'approved'}
                        onChange={async (e) => {
                          await apiRequest(`/api/admin/lms/reviews/${rv.id}`, {
                            method: 'PUT',
                            body: { status: e.target.value },
                          });
                          onFlash('ok', 'Review status updated.');
                          loadOverview();
                        }}
                        className="px-2 py-1 border border-slate-300 rounded bg-white"
                      >
                        <option value="approved">Approved</option>
                        <option value="pending">Pending</option>
                        <option value="hidden">Hidden</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/lms/reviews/${rv.id}`, { method: 'DELETE' });
                          onFlash('ok', 'Review deleted.');
                          loadOverview();
                        }}
                        className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                        aria-label="Delete review"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {rv.title && <p className="font-bold text-slate-800">{rv.title}</p>}
                  {rv.comment && <p className="text-slate-600">{rv.comment}</p>}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Megaphone className="w-4 h-4 text-blue-700" /> Course Announcements
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cid = annCourseId || String(data.courses[0]?.id || '');
                if (!cid || !annTitleEn.trim()) return;
                await apiRequest(`/api/lms/courses/${cid}/announcements`, {
                  method: 'POST',
                  body: { title_en: annTitleEn, body_en: annBodyEn, is_pinned: 1 },
                });
                setAnnTitleEn('');
                setAnnBodyEn('');
                onFlash('ok', 'Announcement published.');
                loadOverview();
              }}
              className="space-y-2.5"
            >
              <select
                value={annCourseId || String(data.courses[0]?.id || '')}
                onChange={(e) => setAnnCourseId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title_en}
                  </option>
                ))}
              </select>
              <input
                required
                value={annTitleEn}
                onChange={(e) => setAnnTitleEn(e.target.value)}
                placeholder="Announcement Title"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <textarea
                required
                rows={2}
                value={annBodyEn}
                onChange={(e) => setAnnBodyEn(e.target.value)}
                placeholder="Announcement Message"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer">
                Publish Announcement
              </button>
            </form>
            <div className="space-y-2 pt-2 border-t border-slate-100">
              {(data.announcements || []).map((a) => (
                <div key={a.id} className="flex items-start justify-between gap-2 text-xs bg-slate-50 p-2.5 rounded-lg">
                  <div>
                    <p className="font-bold text-slate-900">{a.title_en}</p>
                    <p className="text-slate-600">{a.body_en}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/lms/announcements/${a.id}`, { method: 'DELETE' });
                      loadOverview();
                    }}
                    className="p-1 text-red-600 cursor-pointer"
                    aria-label="Delete announcement"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. CERTIFICATES & LMS SETTINGS */}
      {subTab === 'certificates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Issued Certificates ({data.certificates.length})</h3>
            {data.certificates.length === 0 ? (
              <p className="text-xs text-slate-500">No certificates issued yet.</p>
            ) : (
              data.certificates.map((cert) => (
                <div key={cert.id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-mono font-bold text-slate-900">{cert.certificate_number}</p>
                    <p className="text-slate-600">
                      {cert.student_name_snapshot} · {cert.course_title_snapshot}
                    </p>
                  </div>
                  {cert.revoked_at ? (
                    <span className="text-red-600 font-semibold">Revoked</span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/lms/certificates/${cert.id}/revoke`, {
                          method: 'PUT',
                          body: { reason: 'Revoked via Admin Console' },
                        });
                        onFlash('ok', 'Certificate revoked.');
                        loadOverview();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-red-700 border border-red-200 rounded-lg cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" /> Revoke
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Settings className="w-4 h-4 text-slate-700" /> LMS Policy Settings
            </h3>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Default Certificate Min Completion %</span>
              <input
                type="number"
                min={10}
                max={100}
                value={settingsDraft.lms_default_cert_min_percent || '100'}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, lms_default_cert_min_percent: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Live Class Reminder Lead Time (Hours)</span>
              <input
                type="number"
                min={1}
                max={72}
                value={settingsDraft.lms_cron_reminder_hours || '24'}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, lms_cron_reminder_hours: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Video Security Disclosure Notice</span>
              <textarea
                rows={3}
                value={settingsDraft.lms_video_security_notice || ''}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, lms_video_security_notice: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </label>
            <button
              type="button"
              onClick={async () => {
                await apiRequest('/api/admin/lms/settings', { method: 'PUT', body: settingsDraft });
                onFlash('ok', 'LMS settings saved.');
              }}
              className="w-full py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Save LMS Settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
