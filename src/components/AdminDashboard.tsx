import {
  Activity,
  Award,
  BookOpen,
  ClipboardList,
  CreditCard,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Layers,
  LogOut,
  Palette,
  Search,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest, getAuthToken } from '../lib/api';
import { t } from '../lib/i18n';
import type {
  AuthUser,
  CmsPage,
  ExamCategory,
  ExamItem,
  HomepageSection,
  Locale,
  SubjectItem,
  TestimonialItem,
  TopicItem,
} from '../types';
import { AdminDailyPrepAndAi } from './AdminDailyPrepAndAi';
import { AdminFinanceModules } from './AdminFinanceModules';
import { AdminLmsModules } from './AdminLmsModules';
import { AdminPhase2Modules, type AdminPhase2Tab } from './AdminPhase2Modules';
import { AdminSettingsPanel } from './AdminSettingsPanel';
import { MediaUploadField } from './MediaUploadField';

interface AdminDashboardProps {
  user: AuthUser;
  locale: Locale;
  onChangeLocale: (loc: Locale) => void;
  onSettingsUpdated: () => void;
  onLivePreviewSettings?: (draft: Record<string, string> | null) => void;
  onSignOut: () => void;
}

type AdminTab =
  | 'overview'
  | 'daily-prep'
  | 'finance'
  | 'lms'
  | 'questions'
  | 'bulk-import'
  | 'test-series'
  | 'attempts'
  | 'users'
  | 'roles'
  | 'academics'
  | 'cms'
  | 'settings'
  | 'audit'
  | 'deliverables';

export function AdminDashboard({
  user,
  locale,
  onChangeLocale,
  onSettingsUpdated,
  onLivePreviewSettings,
  onSignOut,
}: AdminDashboardProps) {
  const can = useCallback(
    (perm: string) => user.roles.includes('super_admin') || user.permissions.includes(perm),
    [user]
  );

  const [tab, setTab] = useState<AdminTab>('overview');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Overview state
  const [overview, setOverview] = useState<{
    metrics: Record<string, number>;
    roleBreakdown: Array<{ slug: string; name_en: string; name_hi: string; user_count: number }>;
    recentAuditLogs: Array<{
      id: number;
      actor_email: string;
      action: string;
      entity_type: string;
      details: string;
      created_at: string;
    }>;
  } | null>(null);

  // Users state
  const [usersData, setUsersData] = useState<
    Array<{
      id: number;
      name: string;
      email: string;
      phone: string;
      status: string;
      email_verified_at: string | null;
      roles: Array<{ slug: string; name_en: string }>;
    }>
  >([]);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserRole, setNewUserRole] = useState('content_manager');

  // Roles state
  const [rolesList, setRolesList] = useState<
    Array<{
      id: number;
      slug: string;
      name_en: string;
      name_hi: string;
      description: string;
      permissions: string[];
      user_count: number;
    }>
  >([]);
  const [permissionsList, setPermissionsList] = useState<
    Array<{ id: number; slug: string; module: string; label_en: string }>
  >([]);
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');

  // Academics state
  const [academicSubTab, setAcademicSubTab] = useState<'categories' | 'exams' | 'subjects' | 'topics'>('categories');
  const [academics, setAcademics] = useState<{
    categories: ExamCategory[];
    exams: ExamItem[];
    subjects: SubjectItem[];
    topics: TopicItem[];
  }>({ categories: [], exams: [], subjects: [], topics: [] });
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameHi, setCatNameHi] = useState('');
  const [catDescEn, setCatDescEn] = useState('');
  const [examCatId, setExamCatId] = useState('');
  const [examNameEn, setExamNameEn] = useState('');
  const [examNameHi, setExamNameHi] = useState('');
  const [examBody, setExamBody] = useState('');
  const [examDate, setExamDate] = useState('');
  const [examThumbUrl, setExamThumbUrl] = useState('');
  const [subjExamId, setSubjExamId] = useState('');
  const [subjNameEn, setSubjNameEn] = useState('');
  const [subjNameHi, setSubjNameHi] = useState('');
  const [subjCode, setSubjCode] = useState('');
  const [subjIconName, setSubjIconName] = useState('');
  const [subjImageUrl, setSubjImageUrl] = useState('');
  const [topicSubjId, setTopicSubjId] = useState('');
  const [topicNameEn, setTopicNameEn] = useState('');
  const [topicNameHi, setTopicNameHi] = useState('');
  const [topicWeight, setTopicWeight] = useState('');
  const [topicDiff, setTopicDiff] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');

  // CMS state
  const [cmsSections, setCmsSections] = useState<HomepageSection[]>([]);
  const [cmsPages, setCmsPages] = useState<CmsPage[]>([]);
  const [newPageTitleEn, setNewPageTitleEn] = useState('');
  const [newPageTitleHi, setNewPageTitleHi] = useState('');
  const [newPageBodyEn, setNewPageBodyEn] = useState('');
  const [testimonialsList, setTestimonialsList] = useState<TestimonialItem[]>([]);
  const [testimonialCourses, setTestimonialCourses] = useState<
    Array<{ slug: string; title_en: string; title_hi: string; thumbnail_url: string }>
  >([]);
  const [storyName, setStoryName] = useState('');
  const [storyExam, setStoryExam] = useState('');
  const [storyResult, setStoryResult] = useState('');
  const [storyScore, setStoryScore] = useState('');
  const [storyStateRank, setStoryStateRank] = useState('');
  const [storyLocation, setStoryLocation] = useState('');
  const [storyPhotoUrl, setStoryPhotoUrl] = useState('');
  const [storyCourseSlug, setStoryCourseSlug] = useState('');
  const [storyCourseImgUrl, setStoryCourseImgUrl] = useState('');
  const [storyQuoteEn, setStoryQuoteEn] = useState('');
  const [storyQuoteHi, setStoryQuoteHi] = useState('');

  // Settings state
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      actor_email: string;
      action: string;
      entity_type: string;
      entity_id: string;
      details: string;
      ip_address: string;
      created_at: string;
    }>
  >([]);
  const [auditSearch, setAuditSearch] = useState('');

  const flash = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  const loadOverview = useCallback(async () => {
    const res = await apiRequest<typeof overview>('/api/admin/overview');
    setOverview(res);
  }, []);

  const loadUsers = useCallback(async () => {
    const params = new URLSearchParams({ q: userSearch, role: userRoleFilter, limit: '25' });
    const res = await apiRequest<{ items: typeof usersData }>(`/api/admin/users?${params.toString()}`);
    setUsersData(res.items);
  }, [userSearch, userRoleFilter]);

  const loadRoles = useCallback(async () => {
    const res = await apiRequest<{ roles: typeof rolesList; permissions: typeof permissionsList }>('/api/admin/roles');
    setRolesList(res.roles);
    setPermissionsList(res.permissions);
    setSelectedRoleId((prev) => prev ?? res.roles[1]?.id ?? res.roles[0]?.id ?? null);
  }, []);

  const loadAcademics = useCallback(async () => {
    const res = await apiRequest<typeof academics>('/api/admin/academics');
    setAcademics(res);
    if (!examCatId && res.categories[0]) setExamCatId(String(res.categories[0].id));
    if (!subjExamId && res.exams[0]) setSubjExamId(String(res.exams[0].id));
    if (!topicSubjId && res.subjects[0]) setTopicSubjId(String(res.subjects[0].id));
  }, [examCatId, subjExamId, topicSubjId]);

  const loadCms = useCallback(async () => {
    const [cmsRes, storyRes] = await Promise.all([
      apiRequest<{ sections: HomepageSection[]; pages: CmsPage[] }>('/api/admin/cms'),
      apiRequest<{
        items: TestimonialItem[];
        courses: Array<{ slug: string; title_en: string; title_hi: string; thumbnail_url: string }>;
      }>('/api/admin/testimonials'),
    ]);
    setCmsSections(cmsRes.sections);
    setCmsPages(cmsRes.pages);
    setTestimonialsList(storyRes.items);
    setTestimonialCourses(storyRes.courses);
  }, []);

  const loadSettings = useCallback(async () => {
    const res = await apiRequest<{ settings: Record<string, string> }>('/api/admin/settings');
    setSettingsForm(res.settings);
  }, []);

  const loadAuditLogs = useCallback(async () => {
    const params = new URLSearchParams({ q: auditSearch, limit: '30' });
    const res = await apiRequest<{ items: typeof auditLogs }>(`/api/admin/audit-logs?${params.toString()}`);
    setAuditLogs(res.items);
  }, [auditSearch]);

  useEffect(() => {
    setFeedback(null);
    if (tab === 'overview') loadOverview().catch((e) => flash('err', e.message));
    if (tab === 'users') {
      loadUsers().catch((e) => flash('err', e.message));
      if (can('roles.view') || can('roles.manage')) loadRoles().catch(() => {});
    }
    if (tab === 'roles') loadRoles().catch((e) => flash('err', e.message));
    if (tab === 'academics') loadAcademics().catch((e) => flash('err', e.message));
    if (tab === 'cms') loadCms().catch((e) => flash('err', e.message));
    if (tab === 'settings') loadSettings().catch((e) => flash('err', e.message));
    if (tab === 'audit') loadAuditLogs().catch((e) => flash('err', e.message));
  }, [tab, loadOverview, loadUsers, loadRoles, loadAcademics, loadCms, loadSettings, loadAuditLogs, can]);

  // Handlers
  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: {
          name: newUserName,
          email: newUserEmail,
          password: newUserPass,
          roleSlugs: [newUserRole],
        },
      });
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPass('');
      flash('ok', 'User account created and role assigned.');
      await loadUsers();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create user.');
    }
  };

  const handleToggleUserStatus = async (uId: number, currentStatus: string) => {
    try {
      await apiRequest(`/api/admin/users/${uId}`, {
        method: 'PUT',
        body: { status: currentStatus === 'active' ? 'suspended' : 'active' },
      });
      flash('ok', 'User status updated.');
      await loadUsers();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to update user.');
    }
  };

  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/roles', {
        method: 'POST',
        body: { name_en: newRoleName, description: newRoleDesc, permissions: ['dashboard.view'] },
      });
      setNewRoleName('');
      setNewRoleDesc('');
      flash('ok', 'Custom role created.');
      await loadRoles();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create role.');
    }
  };

  const handleToggleRolePerm = async (roleId: number, currentPerms: string[], slug: string) => {
    const next = currentPerms.includes(slug)
      ? currentPerms.filter((p) => p !== slug)
      : [...currentPerms, slug];
    try {
      await apiRequest(`/api/admin/roles/${roleId}/permissions`, {
        method: 'PUT',
        body: { permissions: next },
      });
      flash('ok', 'Role permissions updated.');
      await loadRoles();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to update permissions.');
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        body: { name_en: catNameEn, name_hi: catNameHi || catNameEn, description_en: catDescEn },
      });
      setCatNameEn('');
      setCatNameHi('');
      setCatDescEn('');
      flash('ok', 'Exam category added to database.');
      await loadAcademics();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to add category.');
    }
  };

  const handleCreateExam = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/exams', {
        method: 'POST',
        body: {
          category_id: Number(examCatId),
          name_en: examNameEn,
          name_hi: examNameHi || examNameEn,
          conducting_body: examBody,
          upcoming_date: examDate || null,
          thumbnail_url: examThumbUrl.trim() || null,
          is_popular: true,
        },
      });
      setExamNameEn('');
      setExamNameHi('');
      setExamBody('');
      setExamDate('');
      setExamThumbUrl('');
      flash('ok', 'Examination created.');
      await loadAcademics();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create exam.');
    }
  };

  const handleCreateSubject = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/subjects', {
        method: 'POST',
        body: {
          exam_id: Number(subjExamId),
          name_en: subjNameEn,
          name_hi: subjNameHi || subjNameEn,
          subject_code: subjCode.trim() || undefined,
          icon_name: subjIconName.trim() || undefined,
          image_url: subjImageUrl.trim() || undefined,
        },
      });
      setSubjNameEn('');
      setSubjNameHi('');
      setSubjCode('');
      setSubjIconName('');
      setSubjImageUrl('');
      flash('ok', 'Subject added.');
      await loadAcademics();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to add subject.');
    }
  };

  const handleCreateTopic = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/topics', {
        method: 'POST',
        body: {
          subject_id: Number(topicSubjId),
          name_en: topicNameEn,
          name_hi: topicNameHi || topicNameEn,
          weightage_note: topicWeight,
          difficulty: topicDiff,
        },
      });
      setTopicNameEn('');
      setTopicNameHi('');
      setTopicWeight('');
      flash('ok', 'Topic added.');
      await loadAcademics();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to add topic.');
    }
  };

  const handleDeleteAcademic = async (kind: 'categories' | 'exams' | 'subjects' | 'topics', id: number) => {
    try {
      await apiRequest(`/api/admin/${kind}/${id}`, { method: 'DELETE' });
      flash('ok', 'Record removed.');
      await loadAcademics();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleToggleSection = async (sec: HomepageSection) => {
    try {
      await apiRequest(`/api/admin/homepage-sections/${sec.id}`, {
        method: 'PUT',
        body: { is_active: sec.is_active ? 0 : 1 },
      });
      flash('ok', `Section "${sec.section_key}" updated.`);
      await loadCms();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleCreatePage = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/pages', {
        method: 'POST',
        body: {
          title_en: newPageTitleEn,
          title_hi: newPageTitleHi || newPageTitleEn,
          body_en: newPageBodyEn,
          body_hi: newPageBodyEn,
          page_type: 'article',
        },
      });
      setNewPageTitleEn('');
      setNewPageTitleHi('');
      setNewPageBodyEn('');
      flash('ok', 'CMS page published.');
      await loadCms();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to publish page.');
    }
  };

  const handleCreateStory = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/testimonials', {
        method: 'POST',
        body: {
          student_name: storyName,
          exam_cleared: storyExam,
          rank_or_result: storyResult,
          exam_score: storyScore,
          state_ranking: storyStateRank,
          location: storyLocation,
          photo_url: storyPhotoUrl,
          course_slug: storyCourseSlug,
          course_image_url: storyCourseImgUrl,
          quote_en: storyQuoteEn,
          quote_hi: storyQuoteHi || storyQuoteEn,
          sort_order: testimonialsList.length + 1,
        },
      });
      setStoryName('');
      setStoryExam('');
      setStoryResult('');
      setStoryScore('');
      setStoryStateRank('');
      setStoryLocation('');
      setStoryPhotoUrl('');
      setStoryCourseSlug('');
      setStoryCourseImgUrl('');
      setStoryQuoteEn('');
      setStoryQuoteHi('');
      flash('ok', 'Student success story added to homepage slider.');
      await loadCms();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to add student story.');
    }
  };

  const handleToggleStory = async (item: TestimonialItem) => {
    try {
      await apiRequest(`/api/admin/testimonials/${item.id}`, {
        method: 'PUT',
        body: { is_active: item.is_active === 0 ? 1 : 0 },
      });
      flash('ok', `Updated visibility for ${item.student_name}.`);
      await loadCms();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update story.');
    }
  };

  const handleDeleteStory = async (item: TestimonialItem) => {
    try {
      await apiRequest(`/api/admin/testimonials/${item.id}`, { method: 'DELETE' });
      flash('ok', `Removed story for ${item.student_name}.`);
      await loadCms();
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to delete story.');
    }
  };

  const handleDownloadSql = async () => {
    try {
      const token = getAuthToken();
      const res = await fetch('/api/admin/deliverables/database-sql', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Unable to download database.sql');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'taiyaridesk_phase1_mysql.sql';
      a.click();
      URL.revokeObjectURL(url);
      flash('ok', 'Downloaded MySQL 8.0 database.sql schema.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; visible: boolean }> = [
    { id: 'overview', label: locale === 'hi' ? 'डैशबोर्ड अवलोकन' : 'Overview', icon: LayoutDashboard, visible: can('dashboard.view') },
    { id: 'daily-prep', label: locale === 'hi' ? 'करेंट अफेयर्स व AI' : 'Current Affairs & AI', icon: Sparkles, visible: can('cms.manage') || can('questions.manage') || can('dashboard.view') },
    { id: 'finance', label: locale === 'hi' ? 'भुगतान व राजस्व (फेज 4)' : 'Payments & Revenue', icon: CreditCard, visible: can('payments.manage') || can('dashboard.view') },
    { id: 'lms', label: locale === 'hi' ? 'एलएमएस एवं कोर्स (फेज 3)' : 'LMS & Courses', icon: GraduationCap, visible: can('courses.manage') || can('dashboard.view') },
    { id: 'questions', label: locale === 'hi' ? 'प्रश्न बैंक' : 'Question Bank', icon: Database, visible: can('questions.manage') || can('dashboard.view') },
    { id: 'bulk-import', label: locale === 'hi' ? 'CSV बल्क इम्पोर्ट' : 'Bulk CSV Import', icon: FileSpreadsheet, visible: can('questions.manage') || can('dashboard.view') },
    { id: 'test-series', label: locale === 'hi' ? 'टेस्ट सीरीज़ व परीक्षा' : 'Test Series & Tests', icon: Layers, visible: can('tests.manage') || can('dashboard.view') },
    { id: 'attempts', label: locale === 'hi' ? 'प्रयास मॉनिटर' : 'Attempt Monitor', icon: ClipboardList, visible: can('tests.manage') || can('dashboard.view') },
    { id: 'users', label: locale === 'hi' ? 'उपयोगकर्ता प्रबंधन' : 'Users', icon: Users, visible: can('users.view') || can('users.manage') },
    { id: 'roles', label: locale === 'hi' ? 'भूमिकाएं और आरबीएसी' : 'Roles & RBAC', icon: Shield, visible: can('roles.view') || can('roles.manage') },
    { id: 'academics', label: locale === 'hi' ? 'परीक्षा पाठ्यक्रम' : 'Exam Taxonomy', icon: BookOpen, visible: can('academics.view') || can('academics.manage') },
    { id: 'cms', label: locale === 'hi' ? 'सीएमएस व होमपेज' : 'CMS & Homepage', icon: FileText, visible: can('cms.view') || can('cms.manage') },
    { id: 'settings', label: locale === 'hi' ? 'सेटिंग्स और थीम' : 'Settings & Theme', icon: Settings, visible: can('settings.view') || can('settings.manage') },
    { id: 'audit', label: locale === 'hi' ? 'ऑडिट लॉग' : 'Audit Logs', icon: Activity, visible: can('audit.view') },
    { id: 'deliverables', label: locale === 'hi' ? 'लारावेल व सीपैनल' : 'Laravel & cPanel', icon: FileCode2, visible: can('dashboard.view') },
  ];

  const selectedRole = rolesList.find((r) => r.id === selectedRoleId) || null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Admin Sidebar */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="admin-sidebar-surface rounded-xl overflow-hidden shadow-xs transition-colors duration-200">
            <div className="rgb-accent-bar" aria-hidden="true" />
            <div className="p-5">
              <p className="text-xs admin-sidebar-muted no-justify">
                Admin Console · {user.roles.join(', ')}
              </p>
              <h1 className="font-display text-lg font-bold mt-1 truncate">{user.name}</h1>
              <p className="text-xs admin-sidebar-muted truncate no-justify">{user.email}</p>
              {(can('settings.view') || can('settings.manage')) && (
                <button
                  type="button"
                  onClick={() => setTab('settings')}
                  className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg admin-sidebar-link-active hover:opacity-95 transition-opacity cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>{locale === 'hi' ? 'नेव बार, आइकन व रंग' : 'Nav Bar, Icons & Colors'}</span>
                </button>
              )}
              <div className="mt-3 pt-3 border-t admin-sidebar-divider flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeLocale('en')}
                  className={`flex-1 py-1.5 text-xs rounded-md font-semibold transition-colors cursor-pointer ${
                    locale === 'en' ? 'admin-sidebar-link-active' : 'admin-sidebar-link opacity-80'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLocale('hi')}
                  className={`flex-1 py-1.5 text-xs rounded-md font-semibold transition-colors cursor-pointer ${
                    locale === 'hi' ? 'admin-sidebar-link-active' : 'admin-sidebar-link opacity-80'
                  }`}
                >
                  हिन्दी
                </button>
              </div>
            </div>
          </div>

          <nav
            aria-label="Admin navigation"
            className="admin-sidebar-surface rounded-xl p-2 space-y-1 shadow-xs transition-colors duration-200"
          >
            {navItems
              .filter((i) => i.visible)
              .map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                      tab === item.id ? 'admin-sidebar-link-active' : 'admin-sidebar-link'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            <div className="pt-1 mt-1 border-t admin-sidebar-divider">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg admin-sidebar-danger transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{t(locale, 'signOut')}</span>
              </button>
            </div>
          </nav>
        </aside>

        {/* Admin Main Area */}
        <main className="lg:col-span-9 space-y-6">
          {feedback && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-sm ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* 1. OVERVIEW */}
          {tab === 'overview' && overview && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {(
                  [
                    { label: 'Total Users', val: overview.metrics.totalUsers, tone: 'rgb-kpi-red', icon: Users },
                    { label: 'Registered Students', val: overview.metrics.totalStudents, tone: 'rgb-kpi-green', icon: GraduationCap },
                    { label: 'Exam Categories', val: overview.metrics.totalCategories, tone: 'rgb-kpi-blue', icon: Layers },
                    { label: 'Examinations', val: overview.metrics.totalExams, tone: 'rgb-kpi-red', icon: ClipboardList },
                    { label: 'Subjects', val: overview.metrics.totalSubjects, tone: 'rgb-kpi-blue', icon: BookOpen },
                    { label: 'Topics', val: overview.metrics.totalTopics, tone: 'rgb-kpi-red', icon: Database },
                    { label: 'CMS Pages', val: overview.metrics.totalPages, tone: 'rgb-kpi-green', icon: FileText },
                    { label: 'Audit Events', val: overview.metrics.auditLogsCount, tone: 'rgb-kpi-blue', icon: Activity },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className={`${item.tone} rounded-xl p-5 shadow-xs transition-transform duration-150 hover:-translate-y-0.5`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-600 no-justify leading-snug">
                          {item.label}
                        </p>
                        <span className="rgb-kpi-icon inline-flex items-center justify-center w-8 h-8 rounded-lg shrink-0 shadow-xs">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                      </div>
                      <p className="rgb-kpi-value font-mono-num text-3xl font-bold mt-2 tracking-tight">
                        {item.val}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-white border border-slate-200 rgb-top-blue rounded-xl p-6">
                  <h2 className="font-display text-lg font-bold text-slate-900 mb-4">7-Role RBAC Distribution</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2">Role</th>
                          <th className="py-2 text-right">Assigned Users</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.roleBreakdown.map((r) => (
                          <tr key={r.slug}>
                            <td className="py-2.5 font-medium text-slate-800">{r.name_en}</td>
                            <td className="py-2.5 text-right font-mono-num text-slate-900">{r.user_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="bg-white border border-slate-200 rgb-top-green rounded-xl p-6">
                  <h2 className="font-display text-lg font-bold text-slate-900 mb-4">Recent Security Audit Trail</h2>
                  <div className="divide-y divide-slate-100 text-xs">
                    {overview.recentAuditLogs.map((log) => (
                      <div key={log.id} className="py-2.5">
                        <p className="font-semibold text-slate-900">
                          {log.action} <span className="font-normal text-slate-500">by {log.actor_email}</span>
                        </p>
                        <p className="text-slate-600 mt-0.5">{log.details || log.entity_type}</p>
                        <p className="text-slate-400 font-mono-num mt-0.5">{log.created_at}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {/* 2. USERS MANAGEMENT */}
          {tab === 'users' && (
            <div className="space-y-6">
              {can('users.manage') && (
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h2 className="font-display text-lg font-bold text-slate-900 mb-4">Create Staff or Student User</h2>
                  <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <input
                      required
                      aria-label="New user full name"
                      placeholder="Full Name"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="email"
                      required
                      aria-label="New user email"
                      placeholder="Email"
                      value={newUserEmail}
                      onChange={(e) => setNewUserEmail(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      aria-label="New user password"
                      placeholder="Temp Password"
                      value={newUserPass}
                      onChange={(e) => setNewUserPass(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <select
                      aria-label="Assign role"
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {(rolesList.length > 0
                        ? rolesList
                        : [
                            { slug: 'admin', name_en: 'Admin' },
                            { slug: 'content_manager', name_en: 'Content Manager' },
                            { slug: 'instructor', name_en: 'Instructor / Faculty' },
                            { slug: 'question_manager', name_en: 'Question Manager' },
                            { slug: 'support_executive', name_en: 'Support Executive' },
                            { slug: 'student', name_en: 'Student' },
                          ]
                      ).map((r) => (
                        <option key={r.slug} value={r.slug}>
                          {r.name_en}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                      className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Add User
                    </button>
                  </form>
                </section>
              )}

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-bold text-slate-900">Registered Users</h2>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        aria-label="Search users"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search name or email..."
                        className="pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <select
                      aria-label="Filter users by role"
                      value={userRoleFilter}
                      onChange={(e) => setUserRoleFilter(e.target.value)}
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="all">All Roles</option>
                      <option value="super_admin">Super Admin</option>
                      <option value="admin">Admin</option>
                      <option value="content_manager">Content Manager</option>
                      <option value="instructor">Instructor</option>
                      <option value="question_manager">Question Manager</option>
                      <option value="student">Student</option>
                      <option value="support_executive">Support Executive</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                        <th className="py-2.5 px-3">User</th>
                        <th className="py-2.5 px-3">Roles</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {usersData.map((u) => (
                        <tr key={u.id}>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-slate-900">{u.name}</p>
                            <p className="text-xs text-slate-500">{u.email}</p>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-700">
                            {u.roles.map((r) => r.name_en).join(', ') || 'None'}
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <span className={u.status === 'active' ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                              {u.status === 'active' ? 'Active' : 'Suspended'}
                            </span>
                            <span className="text-slate-400"> · {u.email_verified_at ? 'Verified' : 'Unverified'}</span>
                          </td>
                          <td className="py-3 px-3 text-right">
                            {can('users.manage') && u.id !== user.id && (
                              <button
                                type="button"
                                onClick={() => handleToggleUserStatus(u.id, u.status)}
                                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                              >
                                {u.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* 3. ROLES & PERMISSIONS */}
          {tab === 'roles' && (
            <div className="space-y-6">
              {can('roles.manage') && (
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h2 className="font-display text-lg font-bold text-slate-900 mb-3">Create Custom Role</h2>
                  <form onSubmit={handleCreateRole} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      aria-label="Role name"
                      placeholder="Role Name (e.g. Regional Editor)"
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      aria-label="Role description"
                      placeholder="Description"
                      value={newRoleDesc}
                      onChange={(e) => setNewRoleDesc(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                      className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                    >
                      Create Role
                    </button>
                  </form>
                </section>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                  <h3 className="font-display text-sm font-bold text-slate-900 px-2 pb-2">System & Custom Roles</h3>
                  {rolesList.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedRoleId(r.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                        selectedRoleId === r.id ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-sm font-semibold">
                        <span>{r.name_en}</span>
                        <span className="font-mono-num text-xs text-slate-500">{r.permissions.length} perms</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{r.description}</p>
                    </button>
                  ))}
                </div>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                  {selectedRole ? (
                    <>
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        Permissions for {selectedRole.name_en}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 mb-4">
                        Enforced server-side on every Express route and Laravel Policy/Middleware.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {permissionsList.map((p) => {
                          const checked = selectedRole.permissions.includes(p.slug);
                          const disabled = !can('roles.manage') || selectedRole.slug === 'super_admin';
                          return (
                            <label
                              key={p.id}
                              className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 text-xs cursor-pointer hover:bg-slate-50"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() => handleToggleRolePerm(selectedRole.id, selectedRole.permissions, p.slug)}
                                className="mt-0.5"
                              />
                              <span>
                                <span className="font-semibold text-slate-900 block">{p.label_en}</span>
                                <span className="font-mono text-slate-500">{p.slug}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">Select a role to view permissions.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. ACADEMICS CRUD */}
          {tab === 'academics' && (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    ['categories', `Categories (${academics.categories.length})`],
                    ['exams', `Examinations (${academics.exams.length})`],
                    ['subjects', `Subjects (${academics.subjects.length})`],
                    ['topics', `Topics (${academics.topics.length})`],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setAcademicSubTab(k)}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
                      academicSubTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {academicSubTab === 'categories' && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  {can('academics.manage') && (
                    <form onSubmit={handleCreateCategory} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <input
                        required
                        aria-label="Category English Name"
                        placeholder="Category Name (EN)"
                        value={catNameEn}
                        onChange={(e) => setCatNameEn(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Category Hindi Name"
                        placeholder="Category Name (HI)"
                        value={catNameHi}
                        onChange={(e) => setCatNameHi(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Category Description"
                        placeholder="Short Description"
                        value={catDescEn}
                        onChange={(e) => setCatDescEn(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="submit"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                      >
                        Add Category
                      </button>
                    </form>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <th className="py-2.5 px-3">Category (EN / HI)</th>
                          <th className="py-2.5 px-3">Slug</th>
                          <th className="py-2.5 px-3 text-right">Exams</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {academics.categories.map((c) => (
                          <tr key={c.id}>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-slate-900 no-justify">{c.name_en}</p>
                              <p className="text-xs text-slate-500">{c.name_hi}</p>
                            </td>
                            <td className="py-3 px-3 font-mono text-xs text-slate-600">{c.slug}</td>
                            <td className="py-3 px-3 text-right font-mono-num">{c.exam_count ?? 0}</td>
                            <td className="py-3 px-3 text-right">
                              {can('academics.manage') && (
                                <button
                                  type="button"
                                  aria-label={`Delete category ${c.name_en}`}
                                  onClick={() => handleDeleteAcademic('categories', c.id)}
                                  className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {academicSubTab === 'exams' && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  {can('academics.manage') && (
                    <form onSubmit={handleCreateExam} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <select
                        aria-label="Exam Category"
                        value={examCatId}
                        onChange={(e) => setExamCatId(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {academics.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name_en}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        aria-label="Exam Name English"
                        placeholder="Exam Name (EN)"
                        value={examNameEn}
                        onChange={(e) => setExamNameEn(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Exam Name Hindi"
                        placeholder="Exam Name (HI)"
                        value={examNameHi}
                        onChange={(e) => setExamNameHi(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Conducting Body"
                        placeholder="Conducting Body"
                        value={examBody}
                        onChange={(e) => setExamBody(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        type="date"
                        aria-label="Upcoming Exam Date"
                        value={examDate}
                        onChange={(e) => setExamDate(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <div className="sm:col-span-2 lg:col-span-5">
                        <MediaUploadField
                          kind="image"
                          label="Exam Cover Image (Upload PNG/JPG/WebP or paste URL)"
                          value={examThumbUrl}
                          onChange={setExamThumbUrl}
                          placeholder="/uploads/images/... or https://..."
                        />
                      </div>
                      <button
                        type="submit"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer self-end"
                      >
                        Add Exam
                      </button>
                    </form>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <th className="py-2.5 px-3">Examination</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3 text-right">Subjects</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {academics.exams.map((ex) => (
                          <tr key={ex.id}>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-slate-900">{ex.name_en}</p>
                              <p className="text-xs text-slate-500">{ex.name_hi}</p>
                            </td>
                            <td className="py-3 px-3 text-slate-600">{ex.category_name_en}</td>
                            <td className="py-3 px-3 text-right font-mono-num">{ex.subject_count ?? 0}</td>
                            <td className="py-3 px-3 text-right">
                              {can('academics.manage') && (
                                <button
                                  type="button"
                                  aria-label={`Delete exam ${ex.name_en}`}
                                  onClick={() => handleDeleteAcademic('exams', ex.id)}
                                  className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {academicSubTab === 'subjects' && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  {can('academics.manage') && (
                    <form onSubmit={handleCreateSubject} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <select
                        aria-label="Subject Examination"
                        value={subjExamId}
                        onChange={(e) => setSubjExamId(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {academics.exams.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.name_en}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        aria-label="Subject English Name"
                        placeholder="Subject Name (EN)"
                        value={subjNameEn}
                        onChange={(e) => setSubjNameEn(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Subject Hindi Name"
                        placeholder="Subject Name (HI)"
                        value={subjNameHi}
                        onChange={(e) => setSubjNameHi(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Subject Code"
                        placeholder="Code (e.g. MATH)"
                        value={subjCode}
                        onChange={(e) => setSubjCode(e.target.value.toUpperCase())}
                        className="px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Subject Icon Name"
                        placeholder="Icon (e.g. Calculator)"
                        value={subjIconName}
                        onChange={(e) => setSubjIconName(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <div className="sm:col-span-2 lg:col-span-5">
                        <MediaUploadField
                          kind="image"
                          label="Subject Image (Upload PNG/JPG/WebP or paste URL)"
                          value={subjImageUrl}
                          onChange={setSubjImageUrl}
                          placeholder="/uploads/images/... or https://..."
                        />
                      </div>
                      <button
                        type="submit"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-sm font-semibold text-white rounded-lg shrink-0 cursor-pointer self-end"
                      >
                        Add Subject
                      </button>
                    </form>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <th className="py-2.5 px-3">Subject</th>
                          <th className="py-2.5 px-3">Code</th>
                          <th className="py-2.5 px-3">Examination</th>
                          <th className="py-2.5 px-3 text-right">Topics</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {academics.subjects.map((s) => (
                          <tr key={s.id}>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2.5">
                                {s.image_url && (
                                  <img
                                    src={s.image_url}
                                    alt={s.name_en}
                                    className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0"
                                  />
                                )}
                                <div>
                                  <p className="font-semibold text-slate-900 no-justify">{s.name_en}</p>
                                  <p className="text-xs text-slate-500">{s.name_hi}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono text-xs font-semibold text-slate-700">
                              {s.subject_code || '—'}
                            </td>
                            <td className="py-3 px-3 text-slate-600">{s.exam_name_en}</td>
                            <td className="py-3 px-3 text-right font-mono-num">{s.topic_count ?? 0}</td>
                            <td className="py-3 px-3 text-right">
                              {can('academics.manage') && (
                                <button
                                  type="button"
                                  aria-label={`Delete subject ${s.name_en}`}
                                  onClick={() => handleDeleteAcademic('subjects', s.id)}
                                  className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {academicSubTab === 'topics' && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  {can('academics.manage') && (
                    <form onSubmit={handleCreateTopic} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <select
                        aria-label="Topic Subject"
                        value={topicSubjId}
                        onChange={(e) => setTopicSubjId(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {academics.subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.exam_name_en} — {s.name_en}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        aria-label="Topic English Name"
                        placeholder="Topic Name (EN)"
                        value={topicNameEn}
                        onChange={(e) => setTopicNameEn(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Topic Hindi Name"
                        placeholder="Topic Name (HI)"
                        value={topicNameHi}
                        onChange={(e) => setTopicNameHi(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Topic Weightage"
                        placeholder="Weightage (e.g. 3-4 Qs)"
                        value={topicWeight}
                        onChange={(e) => setTopicWeight(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <select
                        aria-label="Topic Difficulty"
                        value={topicDiff}
                        onChange={(e) => setTopicDiff(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="Easy">Easy</option>
                        <option value="Medium">Medium</option>
                        <option value="Hard">Hard</option>
                      </select>
                      <button
                        type="submit"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                      >
                        Add Topic
                      </button>
                    </form>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <th className="py-2.5 px-3">Topic</th>
                          <th className="py-2.5 px-3">Subject / Exam</th>
                          <th className="py-2.5 px-3">Difficulty</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {academics.topics.map((tp) => (
                          <tr key={tp.id}>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-slate-900">{tp.name_en}</p>
                              <p className="text-xs text-slate-500">{tp.name_hi}</p>
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600">
                              {tp.subject_name_en} · {tp.exam_name_en}
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-700">{tp.difficulty}</td>
                            <td className="py-3 px-3 text-right">
                              {can('academics.manage') && (
                                <button
                                  type="button"
                                  aria-label={`Delete topic ${tp.name_en}`}
                                  onClick={() => handleDeleteAcademic('topics', tp.id)}
                                  className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* 5. CMS & HOMEPAGE BUILDER */}
          {tab === 'cms' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-slate-900">Homepage Section Builder</h2>
                <div className="divide-y divide-slate-100">
                  {cmsSections.map((sec) => (
                    <div key={sec.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {String(sec.sort_order).padStart(2, '0')}. {sec.title_en}
                        </p>
                        <p className="text-xs text-slate-500">
                          Key: <span className="font-mono">{sec.section_key}</span> · {sec.title_hi}
                        </p>
                      </div>
                      {can('cms.manage') && (
                        <button
                          type="button"
                          onClick={() => handleToggleSection(sec)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                            sec.is_active
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-slate-100 border-slate-300 text-slate-600'
                          }`}
                        >
                          {sec.is_active ? 'Visible on Homepage' : 'Hidden'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <h2 className="font-display text-lg font-bold text-slate-900">CMS Pages & Articles</h2>
                {can('cms.manage') && (
                  <form onSubmit={handleCreatePage} className="space-y-3 border-b border-slate-100 pb-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        required
                        aria-label="New CMS page title English"
                        placeholder="New Article / Page Title (EN)"
                        value={newPageTitleEn}
                        onChange={(e) => setNewPageTitleEn(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="New CMS page title Hindi"
                        placeholder="Title (HI)"
                        value={newPageTitleHi}
                        onChange={(e) => setNewPageTitleHi(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <textarea
                      required
                      rows={3}
                      aria-label="New CMS page content"
                      placeholder="Plain-text article content (sanitized, no raw HTML scripts)..."
                      value={newPageBodyEn}
                      onChange={(e) => setNewPageBodyEn(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                      className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                    >
                      Publish CMS Page
                    </button>
                  </form>
                )}

                <div className="divide-y divide-slate-100 text-sm">
                  {cmsPages.map((p) => (
                    <div key={p.slug} className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-semibold text-slate-900">{p.title_en}</p>
                        <p className="text-xs text-slate-500">
                          /{p.slug} · {p.page_type} · {p.title_hi}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-emerald-700">
                        {p.is_published ? 'Published' : 'Draft'}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                      <Award className="w-5 h-5 text-emerald-700" aria-hidden="true" />
                      <span>Student Success Stories (Homepage Slider)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Manage student photos, verified exam scores, state rankings, and linked course cards.
                    </p>
                  </div>
                  <span className="text-xs font-mono-num text-slate-600">
                    {testimonialsList.filter((i) => i.is_active !== 0).length} Active Stories
                  </span>
                </div>

                {can('cms.manage') && (
                  <form onSubmit={handleCreateStory} className="space-y-3 border-b border-slate-100 pb-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <input
                        required
                        aria-label="Student name"
                        placeholder="Student Name (e.g. Rohit Verma)"
                        value={storyName}
                        onChange={(e) => setStoryName(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        required
                        aria-label="Exam cleared"
                        placeholder="Exam Cleared (e.g. SSC CGL)"
                        value={storyExam}
                        onChange={(e) => setStoryExam(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Post or final result"
                        placeholder="Result (e.g. Selected — ASO)"
                        value={storyResult}
                        onChange={(e) => setStoryResult(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Verified exam score"
                        placeholder="Exam Score (e.g. 184.5 / 200 Marks)"
                        value={storyScore}
                        onChange={(e) => setStoryScore(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="State ranking"
                        placeholder="State Ranking (e.g. Jharkhand Rank #02)"
                        value={storyStateRank}
                        onChange={(e) => setStoryStateRank(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        aria-label="Student city and state"
                        placeholder="Location (e.g. Bokaro, Jharkhand)"
                        value={storyLocation}
                        onChange={(e) => setStoryLocation(e.target.value)}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <MediaUploadField
                        kind="image"
                        label="Student Photo"
                        value={storyPhotoUrl}
                        onChange={setStoryPhotoUrl}
                        placeholder="/uploads/images/... or https://..."
                      />
                      <select
                        aria-label="Linked specific course"
                        value={storyCourseSlug}
                        onChange={(e) => {
                          const slug = e.target.value;
                          setStoryCourseSlug(slug);
                          const matched = testimonialCourses.find((c) => c.slug === slug);
                          if (matched?.thumbnail_url && !storyCourseImgUrl) {
                            setStoryCourseImgUrl(matched.thumbnail_url);
                          }
                        }}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white self-end"
                      >
                        <option value="">-- Optional Linked Course --</option>
                        {testimonialCourses.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {c.title_en}
                          </option>
                        ))}
                      </select>
                      <MediaUploadField
                        kind="image"
                        label="Course Image Override"
                        value={storyCourseImgUrl}
                        onChange={setStoryCourseImgUrl}
                        placeholder="/uploads/images/... or https://..."
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <textarea
                        required
                        rows={2}
                        aria-label="Student testimonial quote English"
                        placeholder="Student testimonial quote (English)..."
                        value={storyQuoteEn}
                        onChange={(e) => setStoryQuoteEn(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <textarea
                        rows={2}
                        aria-label="Student testimonial quote Hindi"
                        placeholder="प्रशंसापत्र संदेश (Hindi — optional)..."
                        value={storyQuoteHi}
                        onChange={(e) => setStoryQuoteHi(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                      className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                    >
                      Add Student Success Story
                    </button>
                  </form>
                )}

                <div className="divide-y divide-slate-100 text-sm">
                  {testimonialsList.map((story) => (
                    <div key={story.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <p className="font-semibold text-slate-900">
                          {story.student_name}{' '}
                          <span className="text-xs font-medium text-blue-700">· {story.exam_cleared}</span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {story.exam_score || story.rank_or_result}
                          {story.state_ranking ? ` · ${story.state_ranking}` : ''}
                          {story.course_title_en || story.course_slug
                            ? ` · Course: ${story.course_title_en || story.course_slug}`
                            : ''}
                        </p>
                      </div>
                      {can('cms.manage') && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleStory(story)}
                            className={`px-3 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                              story.is_active !== 0
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-slate-100 border-slate-300 text-slate-600'
                            }`}
                          >
                            {story.is_active !== 0 ? 'Visible' : 'Hidden'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete story for ${story.student_name}`}
                            onClick={() => handleDeleteStory(story)}
                            className="p-1.5 text-red-600 hover:text-red-800 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* 6. SETTINGS, HEADER MENU COLORS & THEME STUDIO */}
          {tab === 'settings' && (
            <AdminSettingsPanel
              initialSettings={settingsForm}
              canManage={can('settings.manage')}
              isSuperAdmin={user.roles.includes('super_admin')}
              locale={locale}
              onSaved={(savedSettings) => {
                setSettingsForm(savedSettings);
                onSettingsUpdated();
              }}
              onLivePreview={(draft) => {
                if (onLivePreviewSettings) onLivePreviewSettings(draft);
              }}
              onFlash={flash}
            />
          )}

          {/* 7. AUDIT LOGS */}
          {tab === 'audit' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl font-bold text-slate-900">Security & Activity Audit Logs</h2>
                <input
                  aria-label="Search audit logs"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter by actor or action..."
                  className="px-3.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-3">Timestamp</th>
                      <th className="py-2.5 px-3">Actor</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Entity / Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 px-3 font-mono-num text-slate-500 whitespace-nowrap">
                          {log.created_at}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{log.actor_email}</td>
                        <td className="py-2.5 px-3 font-mono text-blue-800">{log.action}</td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {log.entity_type} {log.entity_id ? `#${log.entity_id}` : ''} — {log.details}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* PHASE 2 MODULES */}
          {(tab === 'questions' || tab === 'bulk-import' || tab === 'test-series' || tab === 'attempts') && (
            <AdminPhase2Modules activeTab={tab as AdminPhase2Tab} can={can} onFlash={flash} />
          )}

          {/* PHASE 3 LMS MODULES */}
          {tab === 'lms' && <AdminLmsModules locale={locale} onFlash={flash} />}

          {/* PHASE 5 CURRENT AFFAIRS & ADMIN AI DRAFTING */}
          {tab === 'daily-prep' && <AdminDailyPrepAndAi />}

          {/* PHASE 4 PAYMENT, SUBSCRIPTION & REVENUE MODULES */}
          {tab === 'finance' && <AdminFinanceModules locale={locale} />}

          {/* 8. LARAVEL & CPANEL DELIVERABLES */}
          {tab === 'deliverables' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    Phase 1–4 Laravel 11 + MySQL 8.0 + cPanel Packages
                  </h2>
                  <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                    Ready-to-deploy cPanel shared hosting artifacts generated alongside this live interactive preview inside{' '}
                    <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                      deliverables/taiyaridesk-laravel-phase1/
                    </code>{' '}
                    through{' '}
                    <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                      deliverables/taiyaridesk-laravel-phase4/
                    </code>
                    .
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="px-4 py-2.5 text-sm font-semibold text-white rounded-lg inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download database.sql
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                {[
                  ['database/database.sql', 'Complete MySQL 8.0 InnoDB utf8mb4 schema (Phase 1 foundation) with foreign keys, composite indexes, and bilingual seeds.'],
                  ['phase2/database/database_phase2.sql', 'Additive Phase 2 MySQL upgrade SQL for Question Bank, CSV Import Batches, CBT Attempts, Results, and Leaderboards.'],
                  ['phase3/database/database_phase3.sql', 'Additive Phase 3 LMS schema for 5-level Courses, Video Lessons, Private PDF Vault, Assignments, and Certificates.'],
                  ['phase4/database/database_phase4.sql', 'Additive Phase 4 Razorpay monetization schema (24 integer-paise financial tables: carts, orders, payments, webhooks, subscriptions, coupons, referrals, invoices, refunds, wallets).'],
                  ['phase4/app/Services/RazorpayService.php', 'Production Laravel Razorpay Standard Checkout, raw-body webhook HMAC-SHA256 verification, and gateway refund service.'],
                  ['phase4/docs/PHASE4_CPANEL_DEPLOYMENT_AND_RECONCILIATION_GUIDE.md', 'cPanel HTTPS/webhook setup, .env test vs. live checklist, GST configuration, payment reconciliation, and Git rollback runbook.'],
                ].map(([title, desc]) => (
                  <div key={title} className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                    <p className="font-mono text-xs font-semibold text-slate-900">{title}</p>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{desc}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
