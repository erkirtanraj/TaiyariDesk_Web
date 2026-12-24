import Chart from 'chart.js/auto';
import {
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  Flame,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Newspaper,
  NotebookPen,
  Play,
  Target,
  Trash2,
  Trophy,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { CARD_PALETTE, getCardPalette } from '../lib/catalogMedia';
import { formatExamDate, pickLocale, t } from '../lib/i18n';
import type {
  AuthUser,
  ExamItem,
  Locale,
  PublicTestSummary,
  StudentExamsHubPayload,
  StudentLmsHubPayload,
} from '../types';
import { downloadAuthenticatedBlob } from './CourseCatalog';
import { CurrentAffairsHub } from './CurrentAffairsHub';
import { ErrorNotebookPanel } from './ErrorNotebookPanel';
import { LiveCalendarPanel } from './LiveCalendarPanel';
import type { AppView } from './Navbar';
import { StudentFinanceModules } from './StudentFinanceModules';

interface StudentDashboardProps {
  user: AuthUser;
  locale: Locale;
  pendingVerificationToken?: string;
  onChangeLocale: (loc: Locale) => void;
  onUserUpdated: (user: AuthUser) => void;
  onSignOut: () => void;
  onNavigate: (view: AppView) => void;
}

interface StudentDashboardPayload {
  user: AuthUser;
  profile: {
    target_exam_id: number | null;
    city: string;
    state: string;
    qualification: string;
    bio: string;
  };
  targetExam: ExamItem | null;
  allExams: Array<{ id: number; slug: string; name_en: string; name_hi: string }>;
  upcomingExams: Array<{
    id: number;
    slug: string;
    name_en: string;
    name_hi: string;
    upcoming_date: string | null;
    conducting_body: string;
  }>;
  notifications: Array<{
    id: number;
    title_en: string;
    title_hi: string;
    body_en: string;
    body_hi: string;
    is_read: number;
    created_at: string;
  }>;
  tickets: Array<{
    id: number;
    subject: string;
    category: string;
    message: string;
    status: string;
    created_at: string;
  }>;
}

interface RetentionHubPayload {
  streak: {
    currentStreak: number;
    longestStreak: number;
    activeToday: boolean;
    totalActiveDays: number;
  };
  goal: {
    daily_minutes_goal: number;
    daily_questions_goal: number;
  };
  today: {
    minutes_studied: number;
    questions_practiced: number;
    quizzes_completed: number;
    lessons_completed: number;
  };
  last14Days: Array<{ date: string; minutes: number; questions: number; active: boolean }>;
  weakTopicPlan: Array<{
    subject_name_en: string;
    subject_name_hi: string;
    accuracy: number;
    priority: string;
    recommended_minutes: number;
    recommended_questions: number;
    action_en: string;
    action_hi: string;
  }>;
  errorNotebookCount: number;
  bookmarkedQuestionsCount: number;
  upcomingLiveClasses: Array<{
    id: number;
    course_id: number;
    title_en: string;
    title_hi: string;
    instructor_name: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    meeting_url: string;
    course_title_en: string;
    has_reminder: number;
  }>;
  todayCurrentAffairs: Array<{
    id: number;
    slug: string;
    publish_date: string;
    category: string;
    title_en: string;
    title_hi: string;
    summary_en: string;
    summary_hi: string;
    importance: string;
    exam_tags: string;
  }>;
}

type StudentTab =
  | 'overview'
  | 'current-affairs'
  | 'courses'
  | 'tests'
  | 'billing'
  | 'account';

type CoursesSubTab = 'list' | 'live' | 'materials';
type TestsSubTab = 'series' | 'notebook' | 'history' | 'analytics';
type AccountSubTab = 'profile' | 'notifications' | 'tickets' | 'security';

export function StudentDashboard({
  user,
  locale,
  pendingVerificationToken,
  onChangeLocale,
  onUserUpdated,
  onSignOut,
  onNavigate,
}: StudentDashboardProps) {
  const [tab, setTab] = useState<StudentTab>('overview');
  const [coursesSubTab, setCoursesSubTab] = useState<CoursesSubTab>('list');
  const [testsSubTab, setTestsSubTab] = useState<TestsSubTab>('series');
  const [accountSubTab, setAccountSubTab] = useState<AccountSubTab>('profile');
  const [data, setData] = useState<StudentDashboardPayload | null>(null);
  const [hub, setHub] = useState<StudentExamsHubPayload | null>(null);
  const [lmsHub, setLmsHub] = useState<StudentLmsHubPayload | null>(null);
  const [retention, setRetention] = useState<RetentionHubPayload | null>(null);
  const [freeMocks, setFreeMocks] = useState<PublicTestSummary[]>([]);
  const [startingTestId, setStartingTestId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifyToken, setVerifyToken] = useState(pendingVerificationToken || '');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalMinutesInput, setGoalMinutesInput] = useState('60');
  const [goalQuestionsInput, setGoalQuestionsInput] = useState('25');

  const trendCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const subjectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const distCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Profile fields
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone || '');
  const [city, setCity] = useState('');
  const [stateVal, setStateVal] = useState('');
  const [qualification, setQualification] = useState('');
  const [targetExamId, setTargetExamId] = useState('');

  // Ticket fields
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState('Syllabus');
  const [ticketMessage, setTicketMessage] = useState('');

  // Security fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [res, hubRes, pubTs, lmsRes, retRes] = await Promise.all([
        apiRequest<StudentDashboardPayload>('/api/student/dashboard'),
        apiRequest<StudentExamsHubPayload>('/api/student/exams-hub'),
        apiRequest<{ freeTests: PublicTestSummary[] }>('/api/public/test-series'),
        apiRequest<StudentLmsHubPayload>('/api/student/lms-hub'),
        apiRequest<RetentionHubPayload>('/api/student/retention-hub').catch(() => null),
      ]);
      setData(res);
      setHub(hubRes);
      setLmsHub(lmsRes);
      setRetention(retRes);
      if (retRes?.goal) {
        setGoalMinutesInput(String(retRes.goal.daily_minutes_goal));
        setGoalQuestionsInput(String(retRes.goal.daily_questions_goal));
      }
      setFreeMocks(pubTs.freeTests || []);
      setName(res.user.name);
      setPhone(res.user.phone || '');
      setCity(res.profile?.city || '');
      setStateVal(res.profile?.state || '');
      setQualification(res.profile?.qualification || '');
      setTargetExamId(res.profile?.target_exam_id ? String(res.profile.target_exam_id) : '');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load dashboard.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Chart.js Performance Analytics lifecycle
  useEffect(() => {
    if (tab !== 'tests' || testsSubTab !== 'analytics' || !hub || hub.analytics.totalAttempts === 0) return;

    let trendChart: Chart | null = null;
    let subjectChart: Chart | null = null;
    let distChart: Chart | null = null;

    if (trendCanvasRef.current && hub.analytics.attemptTrend.length > 0) {
      trendChart = new Chart(trendCanvasRef.current, {
        type: 'line',
        data: {
          labels: hub.analytics.attemptTrend.map((tItem) => tItem.label),
          datasets: [
            {
              label: 'Score %',
              data: hub.analytics.attemptTrend.map((tItem) => tItem.percentage),
              borderColor: '#1d4ed8',
              backgroundColor: 'rgba(29, 78, 216, 0.12)',
              tension: 0.25,
              fill: true,
            },
            {
              label: 'Accuracy %',
              data: hub.analytics.attemptTrend.map((tItem) => tItem.accuracy),
              borderColor: '#059669',
              tension: 0.25,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true, max: 100 } },
        },
      });
    }

    if (subjectCanvasRef.current && hub.analytics.subjectPerformance.length > 0) {
      subjectChart = new Chart(subjectCanvasRef.current, {
        type: 'bar',
        data: {
          labels: hub.analytics.subjectPerformance.map((s) => pickLocale(locale, s.name_en, s.name_hi)),
          datasets: [
            {
              label: 'Accuracy %',
              data: hub.analytics.subjectPerformance.map((s) => s.accuracy),
              backgroundColor: '#1e40af',
              borderRadius: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true, max: 100 } },
          plugins: { legend: { display: false } },
        },
      });
    }

    if (distCanvasRef.current) {
      distChart = new Chart(distCanvasRef.current, {
        type: 'doughnut',
        data: {
          labels: ['Correct', 'Incorrect', 'Unattempted'],
          datasets: [
            {
              data: [
                hub.analytics.totalCorrect,
                hub.analytics.totalIncorrect,
                hub.analytics.totalUnattempted,
              ],
              backgroundColor: ['#059669', '#dc2626', '#94a3b8'],
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom' } },
        },
      });
    }

    return () => {
      trendChart?.destroy();
      subjectChart?.destroy();
      distChart?.destroy();
    };
  }, [tab, testsSubTab, hub, locale]);

  const handleStartMockTest = async (testId: number) => {
    setFeedback(null);
    setStartingTestId(testId);
    try {
      const res = await apiRequest<{ attemptId: number }>(`/api/cbt/tests/${testId}/start`, {
        method: 'POST',
      });
      onNavigate({ type: 'cbt', attemptId: res.attemptId });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to start test.' });
    } finally {
      setStartingTestId(null);
    }
  };

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; user: AuthUser }>('/api/auth/verify-email', {
        method: 'POST',
        body: { token: verifyToken },
      });
      if (res.user) onUserUpdated(res.user);
      setFeedback({ type: 'ok', text: 'Email address verified successfully.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed.' });
    }
  };

  const handleResendVerification = async () => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ verificationToken?: string }>('/api/auth/resend-verification', {
        method: 'POST',
      });
      if (res.verificationToken) setVerifyToken(res.verificationToken);
      setFeedback({ type: 'ok', text: 'A fresh email verification code has been issued.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to issue code.' });
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/student/profile', {
        method: 'PUT',
        body: {
          name,
          phone,
          city,
          state: stateVal,
          qualification,
          preferred_locale: locale,
          target_exam_id: targetExamId ? Number(targetExamId) : null,
        },
      });
      onUserUpdated(res.user);
      setFeedback({ type: 'ok', text: 'Student profile saved.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update profile.' });
    }
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/student/tickets', {
        method: 'POST',
        body: { subject: ticketSubject, category: ticketCategory, message: ticketMessage },
      });
      setTicketSubject('');
      setTicketMessage('');
      setFeedback({ type: 'ok', text: 'Support ticket submitted.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not submit ticket.' });
    }
  };

  const handleMarkRead = async (id: number) => {
    await apiRequest(`/api/student/notifications/${id}/read`, { method: 'POST' });
    await loadDashboard();
  };

  const handleToggleBookmark = async (itemType: string, itemId: number) => {
    try {
      await apiRequest(`/api/student/bookmarks?item_type=${encodeURIComponent(itemType)}&item_id=${encodeURIComponent(String(itemId))}`, {
        method: 'DELETE',
      });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update bookmark.' });
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setFeedback({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Password change failed.' });
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/auth/account', {
        method: 'DELETE',
        body: { password: deletePassword },
      });
      onSignOut();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Account deletion failed.' });
    }
  };

  const handleSaveStudyGoal = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/student/study-goal', {
        method: 'PUT',
        body: {
          daily_minutes_goal: Number(goalMinutesInput) || 60,
          daily_questions_goal: Number(goalQuestionsInput) || 25,
        },
      });
      setEditingGoal(false);
      setFeedback({ type: 'ok', text: locale === 'hi' ? 'दैनिक लक्ष्य अपडेट किया गया।' : 'Daily study goal updated.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not save study goal.' });
    }
  };

  const navLinks: Array<{ id: StudentTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: locale === 'hi' ? 'आज का अध्ययन' : 'Today & Overview', icon: LayoutDashboard },
    { id: 'current-affairs', label: locale === 'hi' ? 'करेंट अफेयर्स' : 'Current Affairs', icon: Newspaper },
    { id: 'courses', label: locale === 'hi' ? 'मेरे कोर्स' : 'My Courses', icon: GraduationCap },
    { id: 'tests', label: locale === 'hi' ? 'टेस्ट व नोटबुक' : 'Tests & Notebook', icon: BookOpen },
    { id: 'billing', label: locale === 'hi' ? 'ऑर्डर व प्लान' : 'Orders & Plans', icon: CreditCard },
    { id: 'account', label: locale === 'hi' ? 'खाता व सूचनाएं' : 'Account & Alerts', icon: User },
  ];

  const unreadCount = data?.notifications.filter((n) => !n.is_read).length ?? 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Sidebar */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">
              {t(locale, 'studentPortal')} · {user.email_verified_at ? t(locale, 'emailVerified') : t(locale, 'emailUnverified')}
            </p>
            <h1 className="font-display text-lg font-bold text-slate-900 mt-1 truncate">{user.name}</h1>
            <p className="text-xs text-slate-500 truncate">{user.email}</p>

            <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeLocale('en')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                  locale === 'en' ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => onChangeLocale('hi')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                  locale === 'hi' ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'
                }`}
              >
                हिन्दी
              </button>
            </div>
          </div>

          <nav aria-label="Student portal navigation" className="bg-white border border-slate-200 rounded-xl p-2 space-y-1">
            {navLinks.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setTab(item.id);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    tab === item.id ? 'bg-blue-50 text-blue-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'account' && unreadCount > 0 && (
                    <span className="font-mono-num text-xs font-semibold text-blue-700">{unreadCount}</span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t(locale, 'signOut')}</span>
            </button>
          </nav>
        </aside>

        {/* Main Workspace */}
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

          {/* Email Verification Banner when unverified */}
          {!user.email_verified_at && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-amber-950">
                    {locale === 'hi' ? 'अपना ईमेल पता सत्यापित करें' : 'Verify Your Email Address'}
                  </h2>
                  <p className="text-xs text-amber-900 mt-0.5">
                    {locale === 'hi'
                      ? 'सत्यापन कोड दर्ज करके अपना छात्र खाता सक्रिय करें।'
                      : 'Complete email verification to unlock notifications and full account recovery.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  className="text-xs font-semibold text-amber-950 underline cursor-pointer"
                >
                  Generate New Code
                </button>
              </div>
              <form onSubmit={handleVerifyEmail} className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="verify-token-input" className="sr-only">
                  Verification code
                </label>
                <input
                  id="verify-token-input"
                  required
                  value={verifyToken}
                  onChange={(e) => setVerifyToken(e.target.value)}
                  placeholder="Enter verification code"
                  className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-amber-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-amber-900 text-white rounded-lg hover:bg-amber-800 whitespace-nowrap cursor-pointer"
                >
                  {t(locale, 'verifyNow')}
                </button>
              </form>
            </div>
          )}

          {loading || !data ? (
            <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />
          ) : tab === 'overview' ? (
            <>
              {/* Exam Arena Spotlight Banner */}
              <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-xl bg-amber-400/20 text-amber-300 inline-flex items-center justify-center shrink-0">
                    <Trophy className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-amber-300 font-semibold">
                      {locale === 'hi' ? 'लाइव कॉम्पिटिशन अरीना' : 'Live Competition Arena'}
                    </p>
                    <h2 className="font-display text-base sm:text-lg font-bold">
                      {locale === 'hi'
                        ? 'साप्ताहिक लाइव मॉक बैटल और राज्य लीडरबोर्ड'
                        : 'Weekly Live Mock Battles & State Leaderboards'}
                    </h2>
                    <p className="text-xs text-slate-200 mt-0.5">
                      {locale === 'hi'
                        ? 'अपना अनुमानित AIR जानें, XP बैज कमाएँ और साथियों से मुकाबला करें।'
                        : 'Forecast your AIR with the Rank Predictor curve, earn XP badges, and compare state rankings.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'arena' })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer shrink-0"
                >
                  {locale === 'hi' ? 'अरीना खोलें' : 'Enter Exam Arena'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* Real SQL Student KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="rgb-kpi-red rounded-xl p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-600 no-justify">
                      {locale === 'hi' ? 'अध्ययन स्ट्रीक' : 'Study Streak'}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl font-bold mt-1.5">
                      {retention?.streak.currentStreak ?? 0}d
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0">
                    <Flame className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="rgb-kpi-blue rounded-xl p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-600 no-justify">
                      {locale === 'hi' ? 'पूर्ण मॉक टेस्ट' : 'Completed Tests'}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl font-bold mt-1.5">
                      {hub?.analytics.totalAttempts ?? 0}
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0">
                    <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="rgb-kpi-green rounded-xl p-5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-600 no-justify">
                      {locale === 'hi' ? 'कुल सटीकता' : 'Overall Accuracy'}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl font-bold mt-1.5">
                      {hub?.analytics.overallAccuracy ?? 0}%
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0">
                    <Target className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTestsSubTab('notebook');
                    setTab('tests');
                  }}
                  className="rgb-kpi-blue rounded-xl p-5 flex items-start justify-between gap-3 text-left cursor-pointer hover:opacity-95 transition-opacity"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-600 no-justify">
                      {locale === 'hi' ? 'त्रुटि नोटबुक' : 'Error Notebook'}
                    </p>
                    <p className="rgb-kpi-value font-mono-num text-2xl font-bold mt-1.5">
                      {retention?.errorNotebookCount ?? 0}
                    </p>
                  </div>
                  <div className="rgb-kpi-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0">
                    <NotebookPen className="w-4 h-4" aria-hidden="true" />
                  </div>
                </button>
              </div>

              {/* Daily Goal Progress, 14-Day Streak Strip & Weak-Topic Revision Planner */}
              {retention && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                          <Flame className="w-4 h-4 text-orange-600" />
                          {locale === 'hi' ? 'दैनिक लक्ष्य और 14-दिन की निरंतरता' : 'Daily Goal & 14-Day Activity'}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
                          {locale === 'hi' ? 'सर्वश्रेष्ठ स्ट्रीक:' : 'Best streak:'} {retention.streak.longestStreak}d ·{' '}
                          {retention.streak.totalActiveDays} {locale === 'hi' ? 'सक्रिय दिन' : 'active days'} ·{' '}
                          {retention.bookmarkedQuestionsCount} {locale === 'hi' ? 'सहेजे गए प्रश्न' : 'saved Qs'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingGoal((v) => !v)}
                        className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {editingGoal ? (locale === 'hi' ? 'रद्द करें' : 'Cancel') : locale === 'hi' ? 'लक्ष्य बदलें' : 'Edit Goal'}
                      </button>
                    </div>

                    {editingGoal && (
                      <form onSubmit={handleSaveStudyGoal} className="flex flex-wrap items-end gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {locale === 'hi' ? 'मिनट/दिन' : 'Minutes / day'}
                          </label>
                          <input
                            type="number"
                            min={10}
                            max={480}
                            value={goalMinutesInput}
                            onChange={(e) => setGoalMinutesInput(e.target.value)}
                            className="w-24 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {locale === 'hi' ? 'प्रश्न/दिन' : 'Questions / day'}
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={300}
                            value={goalQuestionsInput}
                            onChange={(e) => setGoalQuestionsInput(e.target.value)}
                            className="w-24 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono-num"
                          />
                        </div>
                        <button
                          type="submit"
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-md cursor-pointer"
                        >
                          {locale === 'hi' ? 'सहेजें' : 'Save'}
                        </button>
                      </form>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-mono-num">
                          <span className="font-medium text-slate-700">
                            {locale === 'hi' ? 'अध्ययन समय' : 'Study Minutes'}
                          </span>
                          <span className="font-bold text-slate-900">
                            {retention.today.minutes_studied} / {retention.goal.daily_minutes_goal}m
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-blue-600 transition-all"
                            style={{
                              width: `${Math.min(100, Math.round((retention.today.minutes_studied / Math.max(1, retention.goal.daily_minutes_goal)) * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-mono-num">
                          <span className="font-medium text-slate-700">
                            {locale === 'hi' ? 'अभ्यास प्रश्न' : 'Questions Practiced'}
                          </span>
                          <span className="font-bold text-slate-900">
                            {retention.today.questions_practiced} / {retention.goal.daily_questions_goal}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 transition-all"
                            style={{
                              width: `${Math.min(100, Math.round((retention.today.questions_practiced / Math.max(1, retention.goal.daily_questions_goal)) * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="pt-1">
                      <div className="grid grid-cols-14 gap-1.5" aria-label="14-day study activity">
                        {retention.last14Days.map((day) => (
                          <div
                            key={day.date}
                            title={`${day.date}: ${day.minutes}m, ${day.questions} Qs`}
                            className={`h-6 rounded-sm border ${
                              day.active
                                ? day.minutes >= retention.goal.daily_minutes_goal
                                  ? 'bg-emerald-600 border-emerald-700'
                                  : 'bg-emerald-300 border-emerald-400'
                                : 'bg-slate-100 border-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex justify-between text-[10px] text-slate-400 font-mono-num mt-1">
                        <span>{retention.last14Days[0]?.date.slice(5)}</span>
                        <span>{locale === 'hi' ? 'आज' : 'Today'}</span>
                      </div>
                    </div>
                  </section>

                  <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-slate-900">
                        {locale === 'hi' ? 'कमज़ोर विषय योजना' : 'Weak-Topic Revision Plan'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setTestsSubTab('notebook');
                          setTab('tests');
                        }}
                        className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {locale === 'hi' ? 'नोटबुक →' : 'Notebook →'}
                      </button>
                    </div>
                    {retention.weakTopicPlan.length === 0 ? (
                      <p className="text-xs text-slate-500 leading-relaxed">
                        {locale === 'hi'
                          ? 'अपना व्यक्तिगत रिवीज़न प्लान बनाने के लिए एक मॉक टेस्ट पूरा करें।'
                          : 'Complete one CBT mock test to generate your daily weak-topic revision plan automatically.'}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {retention.weakTopicPlan.slice(0, 3).map((item) => (
                          <div key={item.subject_name_en} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-900">
                                {pickLocale(locale, item.subject_name_en, item.subject_name_hi)}
                              </span>
                              <span
                                className={`font-mono-num font-bold ${
                                  item.priority === 'critical'
                                    ? 'text-red-700'
                                    : item.priority === 'high'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {Math.round(item.accuracy)}% · {item.recommended_minutes}m
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 leading-snug">
                              {pickLocale(locale, item.action_en, item.action_hi)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* Today's Current Affairs Strip + Next Live Class */}
              {retention && (retention.todayCurrentAffairs.length > 0 || retention.upcomingLiveClasses.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {retention.todayCurrentAffairs.length > 0 && (
                    <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                          <Newspaper className="w-4 h-4 text-blue-700" />
                          {locale === 'hi' ? 'आज के करेंट अफेयर्स' : "Today's Current Affairs Briefs"}
                        </h2>
                        <button
                          type="button"
                          onClick={() => setTab('current-affairs')}
                          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {locale === 'hi' ? 'सभी पढ़ें व क्विज़ →' : 'Read & Quiz →'}
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {retention.todayCurrentAffairs.map((ca) => (
                          <button
                            key={ca.id}
                            type="button"
                            onClick={() => setTab('current-affairs')}
                            className="w-full py-2.5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer space-y-0.5"
                          >
                            <p className="text-[11px] font-mono text-slate-500 uppercase">
                              {ca.category} · {ca.publish_date}
                            </p>
                            <p className="text-sm font-semibold text-slate-900 line-clamp-1">
                              {pickLocale(locale, ca.title_en, ca.title_hi)}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {retention.upcomingLiveClasses.length > 0 && (
                    <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-emerald-700" />
                          {locale === 'hi' ? 'आगामी लाइव कक्षाएं' : 'Next Live Classes'}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setCoursesSubTab('live');
                            setTab('courses');
                          }}
                          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {locale === 'hi' ? 'कैलेंडर →' : 'Calendar →'}
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {retention.upcomingLiveClasses.slice(0, 3).map((lc) => (
                          <div key={lc.id} className="py-2.5 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {pickLocale(locale, lc.title_en, lc.title_hi)}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono-num">
                                {lc.scheduled_date} · {lc.start_time}
                              </p>
                            </div>
                            {lc.has_reminder ? (
                              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
                                {locale === 'hi' ? 'रिमाइंडर ऑन' : 'Reminded'}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* Ongoing In-Progress CBT Attempts (Resume Session) */}
              {hub && hub.ongoingAttempts.length > 0 && (
                <section className="bg-blue-50 border border-blue-200 rounded-xl p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-blue-950 flex items-center gap-2">
                    <Play className="w-4 h-4 text-blue-700 fill-current shrink-0" aria-hidden="true" />
                    Ongoing Examination Session — Resume Now
                  </h2>
                  {hub.ongoingAttempts.map((oa) => (
                    <div
                      key={oa.attempt_id}
                      className="bg-white border border-blue-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {pickLocale(locale, oa.title_en, oa.title_hi)}
                        </p>
                        <p className="text-xs text-slate-600 font-mono-num mt-0.5 inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {Math.ceil(oa.remaining_seconds / 60)} min remaining on server clock
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'cbt', attemptId: oa.attempt_id })}
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-xs font-semibold text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        Resume CBT Exam
                      </button>
                    </div>
                  ))}
                </section>
              )}

              {/* Target Exam Card */}
              <section className={`${CARD_PALETTE.green.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                <div className={`h-1 w-full ${CARD_PALETTE.green.topBar}`} aria-hidden="true" />
                <div className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Target className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-500">Primary Examination Goal</p>
                      {data.targetExam ? (
                        <>
                          <h2 className="font-display text-xl font-bold text-slate-900 mt-1">
                            {pickLocale(locale, data.targetExam.name_en, data.targetExam.name_hi)}
                          </h2>
                          <p className="text-sm text-slate-600 mt-1">
                            {data.targetExam.subject_count ?? 0} {t(locale, 'subjectsLabel')} ·{' '}
                            {data.targetExam.topic_count ?? 0} {t(locale, 'topicsLabel')} ·{' '}
                            {t(locale, 'upcomingDate')}: {formatExamDate(data.targetExam.upcoming_date, locale)}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-slate-600 mt-1">
                          No target examination selected yet. Pick your primary goal to track its syllabus here.
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {data.targetExam ? (
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'exam-detail', slug: data.targetExam!.slug })}
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-sm font-semibold text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {t(locale, 'exploreSyllabus')}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAccountSubTab('profile');
                          setTab('account');
                        }}
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                      >
                        Set Target Exam
                      </button>
                    )}
                  </div>
                </div>
                </div>
              </section>

              {/* Live Phase 2 Quick CBT Launcher + Phase 3 Courses */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <section className={`${CARD_PALETTE.blue.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                  <div className={`h-1 w-full ${CARD_PALETTE.blue.topBar}`} aria-hidden="true" />
                  <div className="p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                      <BookOpen className="w-4 h-4 text-blue-700" />
                      Live CBT Free Mock Tests ({freeMocks.length})
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('tests')}
                      className="text-xs font-semibold text-blue-800 hover:underline cursor-pointer"
                    >
                      View All →
                    </button>
                  </div>
                  <div className="divide-y divide-blue-200/60">
                    {freeMocks.slice(0, 3).map((m) => (
                      <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {pickLocale(locale, m.title_en, m.title_hi)}
                          </p>
                          <p className="text-xs text-slate-600 font-mono-num">
                            {m.question_count} Qs · {m.total_marks} Marks
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={startingTestId === m.id}
                          onClick={() => handleStartMockTest(m.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shrink-0 cursor-pointer"
                        >
                          {startingTestId === m.id ? '...' : 'Start'}
                        </button>
                      </div>
                    ))}
                  </div>
                  </div>
                </section>

                <section className={`${CARD_PALETTE.red.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                  <div className={`h-1 w-full ${CARD_PALETTE.red.topBar}`} aria-hidden="true" />
                  <div className="p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                      <GraduationCap className="w-4 h-4 text-blue-700" />
                      {locale === 'hi' ? 'अध्ययन जारी रखें (मेरे कोर्स)' : 'Continue Learning (My Courses)'} (
                      {lmsHub?.enrolledCourses.length ?? 0})
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('courses')}
                      className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      {locale === 'hi' ? 'सभी देखें →' : 'View All →'}
                    </button>
                  </div>
                  {lmsHub && lmsHub.enrolledCourses.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {lmsHub.enrolledCourses.slice(0, 3).map((c) => (
                        <div key={c.course_id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {pickLocale(locale, c.title_en, c.title_hi)}
                            </p>
                            <p className="text-xs text-slate-500 font-mono-num">
                              {c.completion_percent}% · {c.completed_lessons}/{c.total_lessons}{' '}
                              {locale === 'hi' ? 'पाठ' : 'lessons'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate({
                                type: 'learn',
                                slug: c.slug,
                                lessonId: c.last_lesson_id ?? undefined,
                              })
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shrink-0 cursor-pointer"
                          >
                            {locale === 'hi' ? 'जारी रखें' : 'Resume'}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {locale === 'hi'
                          ? 'अभी कोई कोर्स नामांकित नहीं है। निःशुल्क SSC CGL और CTET बैच से अपनी तैयारी शुरू करें।'
                          : 'No enrolled courses yet. Explore free SSC CGL and CTET bilingual batches with video lectures, PDFs, and verified certificates.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate({ type: 'courses' })}
                        className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {locale === 'hi' ? 'कोर्स कैटलॉग खोलें →' : 'Browse Live Courses →'}
                      </button>
                    </div>
                  )}
                  </div>
                </section>
              </div>
            </>
          ) : tab === 'current-affairs' ? (
            <CurrentAffairsHub
              locale={locale}
              user={user}
              embedded
              onNavigate={onNavigate}
              onQuizCompleted={() => loadDashboard()}
            />
          ) : tab === 'courses' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    ['list', locale === 'hi' ? 'मेरे कोर्स' : 'My Courses'],
                    ['live', locale === 'hi' ? 'लाइव कैलेंडर व असाइनमेंट' : 'Live Calendar & Assignments'],
                    ['materials', locale === 'hi' ? 'PDF व प्रमाणपत्र' : 'PDFs & Certificates'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setCoursesSubTab(k)}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
                      coursesSubTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {coursesSubTab === 'list' && (
              <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">{locale === 'hi' ? 'सक्रिय कोर्स' : 'Active Courses'}</p>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
                    {lmsHub?.learningStats.activeEnrollments ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">{locale === 'hi' ? 'पूर्ण पाठ' : 'Lessons Completed'}</p>
                  <p className="font-mono-num text-2xl font-bold text-blue-700 mt-1">
                    {lmsHub?.learningStats.totalLessonsCompleted ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">{locale === 'hi' ? 'पूर्ण कोर्स' : 'Completed Courses'}</p>
                  <p className="font-mono-num text-2xl font-bold text-emerald-700 mt-1">
                    {lmsHub?.learningStats.completedCoursesCount ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">{locale === 'hi' ? 'अध्ययन समय' : 'Study Time'}</p>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
                    {lmsHub?.learningStats.totalStudyMinutes ?? 0}m
                  </p>
                </div>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {locale === 'hi' ? 'मेरे नामांकित कोर्स' : 'My Enrolled Courses'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'courses' })}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    {locale === 'hi' ? 'नए कोर्स खोजें →' : 'Explore All Courses →'}
                  </button>
                </div>
                {!lmsHub || lmsHub.enrolledCourses.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    {locale === 'hi'
                      ? 'अभी तक आप किसी कोर्स में नामांकित नहीं हैं।'
                      : 'You have not enrolled in any course yet.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {lmsHub.enrolledCourses.map((c, idx) => {
                      const tone = getCardPalette(c.category_name_en || c.slug, idx);
                      return (
                        <div key={c.course_id} className={`${tone.cardSurface} border rounded-xl overflow-hidden shadow-xs`}>
                          <div className={`h-1 w-full ${tone.topBar}`} aria-hidden="true" />
                          <div className="p-5 space-y-3">
                            <div className={`flex items-center justify-between text-xs font-semibold ${tone.bodyLabel}`}>
                              <span>{pickLocale(locale, c.category_name_en, c.category_name_hi)}</span>
                              <span className="font-mono uppercase">{c.status}</span>
                            </div>
                            <h3 className="font-display text-base font-bold text-slate-900">
                              {pickLocale(locale, c.title_en, c.title_hi)}
                            </h3>
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs font-mono-num text-slate-700">
                                <span>
                                  {c.completed_lessons}/{c.total_lessons} {locale === 'hi' ? 'पाठ पूर्ण' : 'lessons completed'}
                                </span>
                                <span className="font-bold text-emerald-700">{c.completion_percent}%</span>
                              </div>
                              <div className="w-full h-2 bg-white/80 rounded-full overflow-hidden border border-slate-200/70">
                                <div className="h-full bg-emerald-600" style={{ width: `${c.completion_percent}%` }} />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate({ type: 'learn', slug: c.slug, lessonId: c.last_lesson_id ?? undefined })
                                }
                                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold ${tone.ctaButton} rounded-lg cursor-pointer`}
                              >
                                <Play className="w-3.5 h-3.5" />
                                {locale === 'hi' ? 'क्लासरूम खोलें' : 'Resume Learning'}
                              </button>
                              {c.certificate_number && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadAuthenticatedBlob(
                                      `/api/student/certificates/${encodeURIComponent(c.certificate_number!)}/pdf`,
                                      `${c.certificate_number}.pdf`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 rounded-lg cursor-pointer"
                                >
                                  <Award className="w-3.5 h-3.5" /> Certificate PDF
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {lmsHub && lmsHub.recentLessons.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {locale === 'hi' ? 'हाल ही में देखे गए पाठ' : 'Recently Viewed Lessons'}
                  </h2>
                  <div className="divide-y divide-slate-100">
                    {lmsHub.recentLessons.map((rl) => (
                      <div key={rl.lesson_id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            {pickLocale(locale, rl.title_en, rl.title_hi)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {pickLocale(locale, rl.course_title_en, rl.course_title_hi)} ·{' '}
                            {rl.status === 'completed'
                              ? locale === 'hi'
                                ? 'पूर्ण'
                                : 'Completed'
                              : locale === 'hi'
                              ? 'प्रगति पर'
                              : 'In Progress'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate({ type: 'learn', slug: rl.course_slug, lessonId: rl.lesson_id })
                          }
                          className="text-xs font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer"
                        >
                          {locale === 'hi' ? 'खोलें →' : 'Open →'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {lmsHub && lmsHub.incompleteChapters && lmsHub.incompleteChapters.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {locale === 'hi' ? 'अधूरे अध्याय (जारी रखें)' : 'Incomplete Chapters — Pick Up Next'}
                  </h2>
                  <div className="divide-y divide-slate-100">
                    {lmsHub.incompleteChapters.slice(0, 6).map((ch) => (
                      <div key={`${ch.course_id}-${ch.chapter_id}`} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            {pickLocale(locale, ch.chapter_title_en, ch.chapter_title_hi)}
                          </p>
                          <p className="text-xs text-slate-500 font-mono-num">
                            {pickLocale(locale, ch.course_title_en, ch.course_title_hi)} · {ch.completed_lessons}/{ch.total_lessons}{' '}
                            {locale === 'hi' ? 'पाठ' : 'lessons'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate({
                              type: 'learn',
                              slug: ch.course_slug,
                              lessonId: ch.next_lesson_id ?? undefined,
                            })
                          }
                          className="text-xs font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer"
                        >
                          {locale === 'hi' ? 'जारी रखें →' : 'Continue →'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {lmsHub && lmsHub.announcements && lmsHub.announcements.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                    <Bell className="w-4 h-4 text-blue-700" />
                    {locale === 'hi' ? 'कोर्स घोषणाएं' : 'Course Announcements'}
                  </h2>
                  <div className="space-y-3">
                    {lmsHub.announcements.map((a) => (
                      <div key={a.id} className="p-3.5 rounded-lg bg-blue-50/50 border border-blue-200/70 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-blue-800">
                            {pickLocale(locale, a.course_title_en || '', a.course_title_hi || '')}
                          </span>
                          <span className="font-mono text-slate-500">{a.created_at.slice(0, 10)}</span>
                        </div>
                        <p className="text-sm font-bold text-slate-900">{pickLocale(locale, a.title_en, a.title_hi)}</p>
                        <p className="text-xs text-slate-700">{pickLocale(locale, a.body_en, a.body_hi)}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {lmsHub && lmsHub.bookmarks && lmsHub.bookmarks.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                    <Bookmark className="w-4 h-4 text-amber-600" />
                    {locale === 'hi' ? 'मेरे बुकमार्क' : 'Saved Bookmarks'} ({lmsHub.bookmarks.length})
                  </h2>
                  <div className="divide-y divide-slate-100">
                    {lmsHub.bookmarks.map((bm) => (
                      <div key={bm.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (bm.entity_type === 'course' && bm.slug) {
                                onNavigate({ type: 'course-detail', slug: bm.slug });
                              } else if (bm.entity_type === 'test_series' && bm.slug) {
                                onNavigate({ type: 'test-series-detail', slug: bm.slug });
                              }
                            }}
                            className="font-medium text-blue-800 hover:underline truncate text-left cursor-pointer"
                          >
                            {pickLocale(locale, bm.title_en || `#${bm.entity_id}`, bm.title_hi || bm.title_en || `#${bm.entity_id}`)}
                          </button>
                          <p className="text-xs text-slate-500 uppercase font-mono">{bm.entity_type.replace('_', ' ')}</p>
                        </div>
                        <button
                          type="button"
                          aria-label="Remove bookmark"
                          onClick={() => handleToggleBookmark(bm.entity_type, bm.entity_id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
              )}

              {coursesSubTab === 'live' && (
            <div className="space-y-6">
              <LiveCalendarPanel locale={locale} />

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {locale === 'hi' ? 'मेरे असाइनमेंट और मूल्यांकन' : 'Course Assignments & Faculty Grades'}
                </h2>
                {!lmsHub || lmsHub.assignments.length === 0 ? (
                  <p className="text-sm text-slate-500">No assignments in your enrolled courses yet.</p>
                ) : (
                  <div className="space-y-3">
                    {lmsHub.assignments.map((a) => (
                      <div key={a.id} className="border border-slate-200 rounded-xl p-4 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs text-slate-500">
                              {pickLocale(locale, a.course_title_en, a.course_title_hi)}
                            </p>
                            <p className="text-sm font-bold text-slate-900">
                              {pickLocale(locale, a.title_en, a.title_hi)}
                            </p>
                          </div>
                          <span className="text-xs font-mono font-bold uppercase px-2.5 py-1 rounded bg-slate-100 text-slate-800">
                            {a.computed_status} · Max {a.max_marks}
                          </span>
                        </div>
                        {a.marks_awarded !== null && (
                          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                            <p className="font-mono font-bold">
                              Evaluated Score: {a.marks_awarded}/{a.max_marks}{' '}
                              {a.grade_label ? `(${a.grade_label})` : ''}
                            </p>
                            {a.feedback_text && <p className="mt-0.5">{a.feedback_text}</p>}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate({
                              type: 'learn',
                              slug: a.course_slug,
                              lessonId: a.lesson_id ?? undefined,
                            })
                          }
                          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          Open Assignment in Classroom →
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
              )}

              {coursesSubTab === 'materials' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {locale === 'hi' ? 'सुरक्षित अध्ययन सामग्री (PDF)' : 'Protected Study Materials Vault'}
                </h2>
                {!lmsHub || lmsHub.studyMaterials.length === 0 ? (
                  <p className="text-sm text-slate-500">No study materials available yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {lmsHub.studyMaterials.map((m) => (
                      <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {pickLocale(locale, m.title_en, m.title_hi)}
                          </p>
                          <p className="text-xs text-slate-500 font-mono">
                            {m.subject_name || 'General'} · {m.access_type.toUpperCase()} ·{' '}
                            {Math.max(1, Math.round(m.file_size_bytes / 1024))} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await downloadAuthenticatedBlob(`/api/materials/${m.id}/download`, m.file_name);
                            } catch (e) {
                              setFeedback({
                                type: 'err',
                                text: e instanceof Error ? e.message : 'Unable to download PDF.',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Download PDF
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {locale === 'hi' ? 'मेरे सत्यापित प्रमाणपत्र' : 'My Verified Certificates'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'verify-certificate' })}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Public Verification Page →
                  </button>
                </div>
                {!lmsHub || lmsHub.certificates.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Complete 100% of required lessons in a course to unlock and download your verified PDF certificate.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {lmsHub.certificates.map((cert) => (
                      <div key={cert.id} className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-4 space-y-2.5">
                        <p className="text-xs font-mono font-bold text-emerald-800">{cert.certificate_number}</p>
                        <p className="text-sm font-bold text-slate-900">{cert.course_title_snapshot}</p>
                        <p className="text-xs text-slate-600 font-mono">Issued: {cert.issued_at.slice(0, 10)}</p>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedBlob(
                                `/api/student/certificates/${encodeURIComponent(cert.certificate_number)}/pdf`,
                                `${cert.certificate_number}.pdf`
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> Download PDF
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate({ type: 'verify-certificate', code: cert.certificate_number })
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-200 rounded-lg cursor-pointer"
                          >
                            Verify Link
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
              )}
            </div>
          ) : tab === 'tests' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    ['series', locale === 'hi' ? 'टेस्ट सीरीज़ व मॉक' : 'Test Series & Mocks'],
                    ['notebook', locale === 'hi' ? 'त्रुटि नोटबुक व बुकमार्क' : 'Error Notebook & Bookmarks'],
                    ['history', locale === 'hi' ? 'प्रयास इतिहास' : 'Attempt History'],
                    ['analytics', locale === 'hi' ? 'प्रदर्शन विश्लेषण' : 'Analytics'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTestsSubTab(k)}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
                      testsSubTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lbl}
                    {k === 'notebook' && (retention?.errorNotebookCount ?? 0) > 0 && (
                      <span className="ml-1.5 font-mono-num text-[11px] text-red-700">
                        {retention!.errorNotebookCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {testsSubTab === 'series' && (
            <div className="space-y-6">
              {hub?.myTestSeries && hub.myTestSeries.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {locale === 'hi' ? 'मेरी टेस्ट सीरीज़' : 'My Test Series'}
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {hub.myTestSeries.map((ts) => (
                      <div key={ts.id} className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-blue-700">
                            {pickLocale(locale, ts.exam_name_en, ts.exam_name_hi)}
                          </span>
                          <span className="font-mono uppercase text-emerald-700 font-bold">
                            {ts.access_source}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold text-slate-900">
                          {pickLocale(locale, ts.title_en, ts.title_hi)}
                        </h3>
                        <p className="text-xs text-slate-600 font-mono-num">
                          {ts.completed_tests}/{ts.total_tests} completed · {ts.remaining_attempts_total} attempts left
                          {ts.expires_at ? ` · Valid till ${ts.expires_at.slice(0, 10)}` : ''}
                        </p>
                        <button
                          type="button"
                          onClick={() => onNavigate({ type: 'test-series-detail', slug: ts.slug })}
                          className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          {locale === 'hi' ? 'टेस्ट सीरीज़ खोलें' : 'Open Series'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      Available CBT Mock Tests
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Launch directly into the distraction-free bilingual CBT examination interface.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'test-series' })}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Open Full Test Series Directory →
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {freeMocks.map((test) => (
                  <div
                    key={test.id}
                    className="border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <p className="text-xs text-slate-500">
                        {test.exam_name_en} · <span className="text-emerald-700 font-semibold">Free CBT Mock</span>
                      </p>
                      <h3 className="font-display text-base font-bold text-slate-900 mt-1">
                        {pickLocale(locale, test.title_en, test.title_hi)}
                      </h3>
                      <p className="text-xs text-slate-600 font-mono-num mt-2">
                        {test.question_count} Questions · {test.total_marks} Marks ·{' '}
                        {Math.round(test.duration_seconds / 60)} mins
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={startingTestId === test.id}
                      onClick={() => handleStartMockTest(test.id)}
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                      className="px-4 py-2 text-xs font-semibold text-white rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {startingTestId === test.id ? 'Launching...' : 'Start CBT Test'}
                    </button>
                  </div>
                ))}
                </div>
              </section>
            </div>
              )}

              {testsSubTab === 'notebook' && <ErrorNotebookPanel locale={locale} />}

              {testsSubTab === 'history' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-xl font-bold text-slate-900">
                Completed Test History &amp; Solutions
              </h2>
              {!hub || hub.completedAttempts.length === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-sm text-slate-500">You have not completed any mock tests yet.</p>
                  <button
                    type="button"
                    onClick={() => setTestsSubTab('series')}
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                    className="px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Attempt Your First Free Mock Test
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                        <th className="py-2.5 px-3">Examination</th>
                        <th className="py-2.5 px-3 text-right">Score</th>
                        <th className="py-2.5 px-3 text-right">Accuracy</th>
                        <th className="py-2.5 px-3 text-right">Rank</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {hub.completedAttempts.map((att) => (
                        <tr key={att.attempt_id}>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-slate-900">
                              {pickLocale(locale, att.title_en, att.title_hi)}
                            </p>
                            <p className="text-xs text-slate-500">
                              {att.exam_name_en} · {att.passed ? 'Qualified' : 'Below Cut-off'}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-right font-mono-num font-semibold">
                            {att.final_score} / {att.max_marks}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-num text-emerald-700">{att.accuracy}%</td>
                          <td className="py-3 px-3 text-right font-mono-num text-blue-700">
                            {att.rank_position ? `#${att.rank_position}` : '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onNavigate({ type: 'result', attemptId: att.attempt_id })}
                              className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                            >
                              Result &amp; Solutions →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
              )}

              {testsSubTab === 'analytics' && (
            <div className="space-y-6">
              {!hub || hub.analytics.totalAttempts === 0 ? (
                <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                  <BarChart3 className="w-8 h-8 text-blue-700 mx-auto" />
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    No Analytics Data Yet
                  </h2>
                  <p className="text-sm text-slate-600 max-w-md mx-auto">
                    Complete at least one CBT mock test to unlock real-time Chart.js accuracy trends, subject breakdowns, and weak-area diagnostics.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTestsSubTab('series')}
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                    className="px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Browse Free Mock Tests
                  </button>
                </section>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Tests Completed</p>
                      <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
                        {hub.analytics.totalAttempts}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Overall Accuracy</p>
                      <p className="font-mono-num text-2xl font-bold text-emerald-700 mt-1">
                        {hub.analytics.overallAccuracy}%
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Avg. Time / Test</p>
                      <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
                        {Math.floor(hub.analytics.avgTimeSeconds / 60)}m {hub.analytics.avgTimeSeconds % 60}s
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Total Correct</p>
                      <p className="font-mono-num text-2xl font-bold text-blue-700 mt-1">
                        {hub.analytics.totalCorrect}
                      </p>
                    </div>
                  </div>

                  <section className="bg-white border border-slate-200 rounded-xl p-6">
                    <h2 className="font-display text-lg font-bold text-slate-900 mb-4">
                      Score &amp; Accuracy Trend Across Attempts
                    </h2>
                    <div className="h-64">
                      <canvas ref={trendCanvasRef} />
                    </div>
                  </section>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                      <h3 className="font-display text-base font-bold text-slate-900 mb-4">
                        Subject-Wise Accuracy (%)
                      </h3>
                      <div className="h-60">
                        <canvas ref={subjectCanvasRef} />
                      </div>
                    </section>
                    <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                      <h3 className="font-display text-base font-bold text-slate-900 mb-4">
                        Correct vs Incorrect vs Unattempted
                      </h3>
                      <div className="h-60">
                        <canvas ref={distCanvasRef} />
                      </div>
                    </section>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <p className="text-xs font-semibold text-emerald-700">Strong Subjects (&ge; 70% Accuracy)</p>
                      <p className="text-sm text-slate-800 mt-1.5 font-medium">
                        {hub.analytics.strongSubjects.length > 0
                          ? hub.analytics.strongSubjects.join(', ')
                          : 'Keep practicing to cross 70% accuracy.'}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <p className="text-xs font-semibold text-red-700">Weak Subjects (&lt; 60% Accuracy)</p>
                      <p className="text-sm text-slate-800 mt-1.5 font-medium">
                        {hub.analytics.weakSubjects.length > 0
                          ? hub.analytics.weakSubjects.join(', ')
                          : 'No weak areas flagged right now.'}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
              )}
            </div>
          ) : tab === 'billing' ? (
            <StudentFinanceModules locale={locale} onNavigate={onNavigate} />
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    ['profile', locale === 'hi' ? 'प्रोफ़ाइल व लक्ष्य' : 'Profile & Goal'],
                    ['notifications', locale === 'hi' ? 'सूचनाएं' : 'Notifications'],
                    ['tickets', locale === 'hi' ? 'सहायता टिकट' : 'Support Tickets'],
                    ['security', locale === 'hi' ? 'सुरक्षा' : 'Security'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setAccountSubTab(k)}
                    className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
                      accountSubTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lbl}
                    {k === 'notifications' && unreadCount > 0 && (
                      <span className="ml-1.5 font-mono-num text-[11px] text-blue-700">{unreadCount}</span>
                    )}
                  </button>
                ))}
              </div>

              {accountSubTab === 'profile' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="font-display text-xl font-bold text-slate-900 mb-5">Profile & Exam Preferences</h2>
              <form onSubmit={handleSaveProfile} className="space-y-4 max-w-2xl">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="st-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      id="st-name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="st-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      Phone Number
                    </label>
                    <input
                      id="st-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="st-city" className="block text-xs font-semibold text-slate-700 mb-1">
                      City
                    </label>
                    <input
                      id="st-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g. Ranchi"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="st-state" className="block text-xs font-semibold text-slate-700 mb-1">
                      State
                    </label>
                    <input
                      id="st-state"
                      value={stateVal}
                      onChange={(e) => setStateVal(e.target.value)}
                      placeholder="e.g. Jharkhand"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="st-qual" className="block text-xs font-semibold text-slate-700 mb-1">
                      Highest Qualification
                    </label>
                    <input
                      id="st-qual"
                      value={qualification}
                      onChange={(e) => setQualification(e.target.value)}
                      placeholder="e.g. B.Sc. / Graduate"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="st-target" className="block text-xs font-semibold text-slate-700 mb-1">
                      Target Examination
                    </label>
                    <select
                      id="st-target"
                      value={targetExamId}
                      onChange={(e) => setTargetExamId(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">None selected</option>
                      {data.allExams.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {pickLocale(locale, ex.name_en, ex.name_hi)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
                >
                  Save Profile
                </button>
              </form>
            </section>
              )}

              {accountSubTab === 'notifications' && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-xl font-bold text-slate-900">Notifications</h2>
              {data.notifications.length === 0 ? (
                <p className="text-sm text-slate-500">No notifications yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.notifications.map((n) => (
                    <div key={n.id} className="py-4 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {pickLocale(locale, n.title_en, n.title_hi)}
                        </p>
                        <p className="text-sm text-slate-600 mt-1">
                          {pickLocale(locale, n.body_en, n.body_hi)}
                        </p>
                        <p className="text-xs text-slate-400 font-mono-num mt-1">{n.created_at}</p>
                      </div>
                      {!n.is_read ? (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(n.id)}
                          className="text-xs font-semibold text-blue-700 whitespace-nowrap cursor-pointer"
                        >
                          Mark read
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 inline-flex items-center gap-1 whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Read
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
              )}

              {accountSubTab === 'tickets' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="font-display text-xl font-bold text-slate-900 mb-4">Submit Support Ticket</h2>
                <form onSubmit={handleCreateTicket} className="space-y-4 max-w-2xl">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label htmlFor="tk-subject" className="block text-xs font-semibold text-slate-700 mb-1">
                        Subject
                      </label>
                      <input
                        id="tk-subject"
                        required
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="tk-category" className="block text-xs font-semibold text-slate-700 mb-1">
                        Category
                      </label>
                      <select
                        id="tk-category"
                        value={ticketCategory}
                        onChange={(e) => setTicketCategory(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="Syllabus">Syllabus</option>
                        <option value="Account">Account</option>
                        <option value="Technical">Technical</option>
                        <option value="General">General</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="tk-msg" className="block text-xs font-semibold text-slate-700 mb-1">
                      Details
                    </label>
                    <textarea
                      id="tk-msg"
                      required
                      rows={3}
                      value={ticketMessage}
                      onChange={(e) => setTicketMessage(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                    className="px-5 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Create Ticket
                  </button>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <h3 className="font-display text-lg font-bold text-slate-900 mb-4">Your Support History</h3>
                {data.tickets.length === 0 ? (
                  <p className="text-sm text-slate-500">No support tickets submitted yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {data.tickets.map((tk) => (
                      <div key={tk.id} className="py-3.5 flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{tk.subject}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {tk.category} · {tk.status} · <span className="font-mono-num">{tk.created_at}</span>
                          </p>
                          <p className="text-sm text-slate-600 mt-1">{tk.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
              )}

              {accountSubTab === 'security' && (
            <div className="space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="font-display text-xl font-bold text-slate-900 mb-4">Change Password</h2>
                <form onSubmit={handleChangePassword} className="space-y-4 max-w-md">
                  <div>
                    <label htmlFor="cur-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                      Current Password
                    </label>
                    <input
                      id="cur-pass"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                      New Password
                    </label>
                    <input
                      id="new-pass"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                    className="px-5 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                  >
                    Update Password
                  </button>
                </form>
              </section>

              {!user.roles.includes('super_admin') && (
                <section className="bg-white border border-red-200 rounded-xl p-6">
                  <h2 className="font-display text-lg font-bold text-red-800 mb-2">Delete Account</h2>
                  <p className="text-sm text-slate-600 mb-4">
                    Permanently remove your student profile and associated tickets. Enter your password to confirm.
                  </p>
                  <form onSubmit={handleDeleteAccount} className="flex flex-col sm:flex-row gap-3 max-w-md">
                    <label htmlFor="del-pass" className="sr-only">
                      Confirm password
                    </label>
                    <input
                      id="del-pass"
                      type="password"
                      required
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Confirm current password"
                      className="flex-1 px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 whitespace-nowrap cursor-pointer"
                    >
                      Delete Account
                    </button>
                  </form>
                </section>
              )}
            </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
