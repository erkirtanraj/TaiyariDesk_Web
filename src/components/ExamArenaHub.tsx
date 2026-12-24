import Chart from 'chart.js/auto';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Gift,
  Layers,
  Lock,
  MessageSquare,
  Play,
  Share2,
  Sparkles,
  Swords,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { AuthUser, Locale } from '../types';
import type { AppView } from './Navbar';

interface BattleItem {
  id: number;
  test_id: number;
  test_series_id: number | null;
  series_slug: string | null;
  series_title_en: string | null;
  series_title_hi: string | null;
  exam_id: number | null;
  exam_name_en: string | null;
  exam_name_hi: string | null;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  access_tier: 'free_weekly' | 'paid_series';
  badge_label_en: string;
  badge_label_hi: string;
  difficulty: string;
  prize_xp: number;
  duration_seconds: number;
  total_marks: number;
  question_count: number;
  total_display_participants: number;
  starts_at: string;
  ends_at: string;
  phase: 'upcoming' | 'live' | 'ended';
  secondsUntilStart: number;
  secondsUntilEnd: number;
  is_registered: boolean;
  has_access: boolean;
  my_attempt_id: number | null;
  my_result: { final_score: number; max_marks: number; accuracy: number; attempt_id: number } | null;
}

interface RankPredictorPayload {
  battle: { id: number; title_en: string; title_hi: string; max_marks: number; difficulty: string };
  prediction: {
    score: number;
    maxMarks: number;
    scorePercent: number;
    percentile: number;
    estimatedAir: number;
    estimatedStateRank: number;
    totalParticipants: number;
    bandLabel: string;
    curve: Array<{ score: number; percent: number; percentile: number; estimatedRank: number }>;
  };
  topFinishers: Array<{
    rank: number;
    student_name: string;
    state: string;
    score: number;
    accuracy: number;
    time_taken_seconds: number;
    is_me: boolean;
  }>;
}

interface LeaderboardEntry {
  rank: number;
  user_id: number;
  name: string;
  state: string;
  target_exam_name: string;
  xp: number;
  level: number;
  attempts: number;
  battles_joined: number;
  streak_days: number;
  avg_accuracy: number;
  badges_earned: number;
  is_me: boolean;
}

interface MyXpPayload {
  totalXp: number;
  level: number;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  progressPercent: number;
  breakdown: {
    testsXp: number;
    battlesXp: number;
    streakXp: number;
    doubtsXp: number;
    flashcardsXp: number;
  };
  badges: Array<{
    id: string;
    title_en: string;
    title_hi: string;
    desc_en: string;
    desc_hi: string;
    icon: string;
    earned: boolean;
    progress: number;
    target: number;
  }>;
  wallet: { enabled: boolean; balance_paise: number };
  referral: { code: string; reward_paise: number; total_referrals: number };
}

interface ExamArenaHubProps {
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}

function formatCountdown(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function BadgeGlyph({ icon, className }: { icon: string; className?: string }) {
  switch (icon) {
    case 'trophy':
      return <Trophy className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'target':
      return <Target className={className} />;
    case 'swords':
      return <Swords className={className} />;
    case 'message':
      return <MessageSquare className={className} />;
    case 'layers':
      return <Layers className={className} />;
    default:
      return <Award className={className} />;
  }
}

export function ExamArenaHub({ locale, user, onNavigate }: ExamArenaHubProps) {
  const [tab, setTab] = useState<'battles' | 'leaderboard' | 'xp'>('battles');
  const [battles, setBattles] = useState<BattleItem[]>([]);
  const [exams, setExams] = useState<Array<{ id: number; name_en: string; name_hi: string }>>([]);
  const [examFilter, setExamFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyBattleId, setBusyBattleId] = useState<number | null>(null);

  // Leaderboard state
  const [lbScope, setLbScope] = useState<'india' | 'state'>('india');
  const [lbState, setLbState] = useState('');
  const [lbPeriod, setLbPeriod] = useState<'all' | 'week' | 'month'>('all');
  const [lbStates, setLbStates] = useState<string[]>([]);
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [myStanding, setMyStanding] = useState<LeaderboardEntry | null>(null);
  const [lbLoading, setLbLoading] = useState(false);

  // XP & Wallet/Referral summary
  const [myXp, setMyXp] = useState<MyXpPayload | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  // Rank Predictor drawer/modal state
  const [predictorBattleId, setPredictorBattleId] = useState<number | null>(null);
  const [predictorData, setPredictorData] = useState<RankPredictorPayload | null>(null);
  const [sliderScore, setSliderScore] = useState<number>(0);
  const [predictorLoading, setPredictorLoading] = useState(false);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstanceRef = useRef<Chart | null>(null);

  const loadBattles = useCallback(async () => {
    setLoading(true);
    try {
      const qs = examFilter ? `?exam_id=${encodeURIComponent(examFilter)}` : '';
      const res = await apiRequest<{ battles: BattleItem[]; exams: Array<{ id: number; name_en: string; name_hi: string }> }>(
        `/api/public/arena/battles${qs}`
      );
      const order: Record<string, number> = { live: 0, upcoming: 1, ended: 2 };
      const sorted = [...(res.battles || [])].sort(
        (a, b) => (order[a.phase] ?? 9) - (order[b.phase] ?? 9)
      );
      setBattles(sorted);
      setExams(res.exams || []);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load live mock battles.' });
    } finally {
      setLoading(false);
    }
  }, [examFilter]);

  const loadLeaderboard = useCallback(async () => {
    setLbLoading(true);
    try {
      const params = new URLSearchParams({ scope: lbScope, period: lbPeriod });
      if (lbScope === 'state' && lbState) params.set('state', lbState);
      if (examFilter) params.set('exam_id', examFilter);
      const res = await apiRequest<{
        activeState: string | null;
        states: string[];
        entries: LeaderboardEntry[];
        myStanding: LeaderboardEntry | null;
      }>(`/api/public/arena/leaderboard?${params.toString()}`);
      setLbStates(res.states || []);
      if (lbScope === 'state' && !lbState && res.activeState) {
        setLbState(res.activeState);
      }
      setLbEntries(res.entries || []);
      setMyStanding(res.myStanding || null);
    } catch {
      // ignore transient error
    } finally {
      setLbLoading(false);
    }
  }, [lbScope, lbState, lbPeriod, examFilter]);

  const loadMyXp = useCallback(async () => {
    if (!user) {
      setMyXp(null);
      return;
    }
    try {
      const res = await apiRequest<MyXpPayload>('/api/student/arena/my-xp');
      setMyXp(res);
    } catch {
      setMyXp(null);
    }
  }, [user]);

  useEffect(() => {
    loadBattles();
  }, [loadBattles]);

  useEffect(() => {
    loadMyXp();
  }, [loadMyXp]);

  useEffect(() => {
    if (tab === 'leaderboard') {
      loadLeaderboard();
    }
  }, [tab, loadLeaderboard]);

  // Live 1-second countdown ticker
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Load Rank Predictor
  const openRankPredictor = async (battleId: number, scoreOverride?: number) => {
    setPredictorBattleId(battleId);
    setPredictorLoading(true);
    try {
      const qs = scoreOverride !== undefined ? `?score=${encodeURIComponent(scoreOverride)}` : '';
      const res = await apiRequest<RankPredictorPayload>(`/api/public/arena/battles/${battleId}/rank-predictor${qs}`);
      setPredictorData(res);
      setSliderScore(res.prediction.score);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load rank predictor.' });
    } finally {
      setPredictorLoading(false);
    }
  };

  useEffect(() => {
    if (!predictorData || !chartCanvasRef.current) return;
    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
      chartInstanceRef.current = null;
    }
    const labels = predictorData.prediction.curve.map((p) => `${p.score}`);
    const dataPts = predictorData.prediction.curve.map((p) => p.percentile);
    chartInstanceRef.current = new Chart(chartCanvasRef.current, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: locale === 'hi' ? 'अनुमानित पर्सेंटाइल (%)' : 'Predicted Percentile (%)',
            data: dataPts,
            borderColor: '#1d4ed8',
            backgroundColor: 'rgba(29, 78, 216, 0.12)',
            fill: true,
            tension: 0.35,
            pointRadius: 3.5,
            pointBackgroundColor: '#1d4ed8',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { min: 0, max: 100, title: { display: true, text: '%ile' } },
          x: { title: { display: true, text: locale === 'hi' ? 'स्कोर' : 'Score' } },
        },
      },
    });
    return () => {
      chartInstanceRef.current?.destroy();
      chartInstanceRef.current = null;
    };
  }, [predictorData, locale]);

  const handleRegister = async (battle: BattleItem) => {
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    setBusyBattleId(battle.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/student/arena/battles/${battle.id}/register`, { method: 'POST' });
      setFeedback({
        type: 'ok',
        text:
          locale === 'hi'
            ? `"${battle.title_hi}" के लिए रजिस्ट्रेशन सफल! लाइव शुरू होते ही तैयार रहें।`
            : `Registered for "${battle.title_en}". You'll earn +${battle.prize_xp} XP on participation.`,
      });
      await loadBattles();
      await loadMyXp();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Registration failed.' });
    } finally {
      setBusyBattleId(null);
    }
  };

  const handleEnterBattle = async (battle: BattleItem) => {
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    if (!battle.has_access && battle.series_slug) {
      onNavigate({ type: 'test-series-detail', slug: battle.series_slug });
      return;
    }
    setBusyBattleId(battle.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{ attemptId: number }>(`/api/student/arena/battles/${battle.id}/start`, {
        method: 'POST',
      });
      onNavigate({ type: 'cbt', attemptId: res.attemptId });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not start live battle.' });
    } finally {
      setBusyBattleId(null);
    }
  };

  const handleCopyInvite = () => {
    if (!myXp?.referral.code) return;
    const link = `${window.location.origin}/?ref=${myXp.referral.code}`;
    navigator.clipboard?.writeText(link).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  const handleWhatsAppInvite = () => {
    if (!myXp?.referral.code) return;
    const link = `${window.location.origin}/?ref=${myXp.referral.code}`;
    const msg =
      locale === 'hi'
        ? `मेरे साथ TaiyariDesk लाइव मॉक बैटल और टेस्ट सीरीज़ में तैयारी करें! लिंक: ${link}`
        : `Join me on TaiyariDesk Live Mock Battles & All-India Leaderboards! Use my invite link: ${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const liveCount = battles.filter((b) => b.phase === 'live').length;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Arena Hero Header */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 text-white p-6 sm:p-8">
        <div className="rgb-accent-bar absolute top-0 left-0 right-0" aria-hidden="true" />
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-300">
              <Swords className="w-4 h-4" />
              <span>{locale === 'hi' ? 'अखिल भारतीय लाइव कॉम्पिटिशन अरीना' : 'All-India Live Competition Arena'}</span>
              {liveCount > 0 && (
                <span className="inline-flex items-center gap-1.5 ml-2 px-2 py-0.5 rounded bg-red-600/90 text-white font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  {liveCount} LIVE
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight">
              {locale === 'hi'
                ? 'लाइव मॉक बैटल, रैंक प्रेडिक्टर और राज्य लीडरबोर्ड'
                : 'Live Mock Battles, Rank Predictor & State Leaderboards'}
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed">
              {locale === 'hi'
                ? 'हर सप्ताह निःशुल्क ऑल-इंडिया लाइव मॉक में भाग लें, अपना संभावित AIR और पर्सेंटाइल तुरंत जानें, और XP बैज जीतें।'
                : 'Compete free every week in live scheduled mock tests, forecast your All-India & State Rank in real time, and climb leaderboards with XP badges.'}
            </p>
          </div>

          {myXp ? (
            <div className="bg-white/10 backdrop-blur-xs border border-white/15 rounded-xl p-4 min-w-[260px] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wider text-blue-200">
                    {locale === 'hi' ? 'आपकी अरीना प्रगति' : 'Your Arena Status'}
                  </p>
                  <p className="font-display text-xl font-bold">
                    Level {myXp.level} · <span className="text-amber-300 font-mono">{myXp.totalXp} XP</span>
                  </p>
                </div>
                <span className="w-10 h-10 rounded-xl bg-amber-400/20 text-amber-300 inline-flex items-center justify-center">
                  <Trophy className="w-5 h-5" />
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all"
                  style={{ width: `${myXp.progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-200 font-mono">
                <span>
                  {myXp.badges.filter((b) => b.earned).length}/{myXp.badges.length}{' '}
                  {locale === 'hi' ? 'बैज' : 'Badges'}
                </span>
                <span>
                  {myXp.nextLevelXp - myXp.totalXp} XP {locale === 'hi' ? 'अगले लेवल तक' : 'to next level'}
                </span>
              </div>
            </div>
          ) : (
            <div className="bg-white/10 border border-white/15 rounded-xl p-4 max-w-xs space-y-3 shrink-0">
              <p className="text-sm font-semibold">
                {locale === 'hi' ? 'रैंक और XP सहेजने के लिए साइन इन करें' : 'Sign in to track Rank, XP & Badges'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'auth', mode: 'login' })}
                className="w-full px-4 py-2 text-sm font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                {locale === 'hi' ? 'साइन इन / रजिस्टर करें' : 'Sign In / Join Free'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Referral & Wallet Quick Strip (signed-in students) */}
      {myXp && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 inline-flex items-center justify-center">
                <Gift className="w-5 h-5" />
              </span>
              <div>
                <p className="text-xs font-bold text-slate-900">
                  {locale === 'hi'
                    ? `मित्र आमंत्रित करें और ₹${Math.round(myXp.referral.reward_paise / 100)} कमाएँ`
                    : `Invite Friends & Earn ₹${Math.round(myXp.referral.reward_paise / 100)} Credit`}
                </p>
                <p className="text-xs text-slate-500 font-mono">
                  {myXp.referral.code ? `Code: ${myXp.referral.code}` : 'Auto-generated in Billing tab'} ·{' '}
                  {myXp.referral.total_referrals} {locale === 'hi' ? 'रेफरल' : 'referrals'}
                </p>
              </div>
            </div>
            {myXp.wallet.enabled && (
              <div className="flex items-center gap-2.5 pl-4 border-l border-slate-200">
                <Wallet className="w-4 h-4 text-blue-700" />
                <div className="text-xs">
                  <p className="text-slate-500">{locale === 'hi' ? 'स्टडी वॉलेट बैलेंस' : 'Study Wallet'}</p>
                  <p className="font-mono font-bold text-slate-900">
                    ₹{(myXp.wallet.balance_paise / 100).toFixed(2)}
                  </p>
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {myXp.referral.code && (
              <>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  {copiedRef ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedRef ? (locale === 'hi' ? 'कॉपी हुआ' : 'Copied') : (locale === 'hi' ? 'लिंक कॉपी करें' : 'Copy Link')}
                </button>
                <button
                  type="button"
                  onClick={handleWhatsAppInvite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onNavigate({ type: 'student' })}
              className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
            >
              {locale === 'hi' ? 'वॉलेट व ऑर्डर' : 'Wallet & Billing'}
            </button>
          </div>
        </section>
      )}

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

      {/* Tabs + Exam Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/75 rounded-lg">
          {(
            [
              ['battles', locale === 'hi' ? 'लाइव मॉक बैटल' : 'Live Mock Battles', Swords],
              ['leaderboard', locale === 'hi' ? 'ऑल-इंडिया व राज्य रैंक' : 'India & State Leaderboard', Trophy],
              ['xp', locale === 'hi' ? 'मेरे XP व बैज' : 'My XP & Badges', Award],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-md cursor-pointer transition-colors ${
                tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <select
          aria-label={locale === 'hi' ? 'परीक्षा फ़िल्टर करें' : 'Filter by exam'}
          value={examFilter}
          onChange={(e) => setExamFilter(e.target.value)}
          className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="">{locale === 'hi' ? 'सभी परीक्षाएँ' : 'All Exams'}</option>
          {exams.map((ex) => (
            <option key={ex.id} value={String(ex.id)}>
              {pickLocale(locale, ex.name_en, ex.name_hi)}
            </option>
          ))}
        </select>
      </div>

      {/* TAB 1: LIVE MOCK BATTLES */}
      {tab === 'battles' && (
        <section className="space-y-4">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-56 rounded-xl bg-slate-200/70 animate-pulse" />
              ))}
            </div>
          ) : battles.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <Swords className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="font-semibold text-slate-900">
                {locale === 'hi' ? 'इस परीक्षा के लिए अभी कोई बैटल निर्धारित नहीं है।' : 'No live mock battles scheduled for this exam yet.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {battles.map((b) => {
                const isLive = b.phase === 'live';
                const isUpcoming = b.phase === 'upcoming';
                const countdownSeconds = isLive
                  ? Math.max(0, b.secondsUntilEnd - tick)
                  : Math.max(0, b.secondsUntilStart - tick);
                const isFree = b.access_tier === 'free_weekly';

                return (
                  <article
                    key={b.id}
                    className={`bg-white rounded-2xl border overflow-hidden flex flex-col justify-between transition-shadow hover:shadow-md ${
                      isLive ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200'
                    }`}
                  >
                    <div>
                      <div
                        className={`h-1.5 ${
                          isLive
                            ? 'bg-gradient-to-r from-red-500 via-amber-500 to-blue-600'
                            : isFree
                            ? 'bg-emerald-600'
                            : 'bg-slate-800'
                        }`}
                      />
                      <div className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                          <div className="flex flex-wrap items-center gap-2">
                            {isLive ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-600 text-white font-bold uppercase">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                LIVE
                              </span>
                            ) : isUpcoming ? (
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-semibold border border-blue-200">
                                {locale === 'hi' ? 'आगामी' : 'UPCOMING'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                                {locale === 'hi' ? 'रिप्ले उपलब्ध' : 'ENDED · REPLAY'}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                isFree
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {pickLocale(locale, b.badge_label_en, b.badge_label_hi)}
                            </span>
                          </div>
                          <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
                            <Sparkles className="w-3.5 h-3.5" />+{b.prize_xp} XP
                          </span>
                        </div>

                        <div>
                          <h2 className="font-display text-lg font-bold text-slate-900">
                            {pickLocale(locale, b.title_en, b.title_hi)}
                          </h2>
                          <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                            {pickLocale(locale, b.description_en, b.description_hi)}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                          <div>
                            <p className="text-slate-500">{locale === 'hi' ? 'प्रश्न / समय' : 'Questions / Time'}</p>
                            <p className="font-mono font-bold text-slate-900">
                              {b.question_count} Qs · {Math.round((b.duration_seconds || 1800) / 60)}m
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">{locale === 'hi' ? 'प्रतिभागी' : 'Aspirants'}</p>
                            <p className="font-mono font-bold text-slate-900 inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-slate-400" />
                              {b.total_display_participants.toLocaleString('en-IN')}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">
                              {isLive
                                ? locale === 'hi'
                                  ? 'समाप्त होगा'
                                  : 'Ends in'
                                : isUpcoming
                                ? locale === 'hi'
                                  ? 'शुरू होगा'
                                  : 'Starts in'
                                : locale === 'hi'
                                ? 'कठिनाई'
                                : 'Difficulty'}
                            </p>
                            <p className="font-mono font-bold text-blue-700 inline-flex items-center gap-1">
                              {(isLive || isUpcoming) && <Clock className="w-3.5 h-3.5" />}
                              {isLive || isUpcoming ? formatCountdown(countdownSeconds) : b.difficulty}
                            </p>
                          </div>
                        </div>

                        {b.my_result && (
                          <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs flex items-center justify-between gap-2">
                            <span className="font-semibold text-emerald-800">
                              {locale === 'hi' ? 'आपका सर्वश्रेष्ठ स्कोर:' : 'Your Best Score:'}{' '}
                              <span className="font-mono">
                                {b.my_result.final_score}/{b.my_result.max_marks} ({b.my_result.accuracy}%)
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onNavigate({ type: 'result', attemptId: b.my_result!.attempt_id })}
                              className="text-emerald-900 underline font-semibold cursor-pointer"
                            >
                              {locale === 'hi' ? 'परिणाम' : 'View Result'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openRankPredictor(b.id, b.my_result?.final_score)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        <TrendingUp className="w-3.5 h-3.5 text-blue-700" />
                        {locale === 'hi' ? 'रैंक प्रेडिक्टर' : 'Rank Predictor'}
                      </button>

                      {!isFree && !b.has_access ? (
                        <button
                          type="button"
                          onClick={() => handleEnterBattle(b)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          {locale === 'hi' ? 'सीरीज़ अनलॉक करें' : 'Unlock Series'}
                        </button>
                      ) : isUpcoming ? (
                        <button
                          type="button"
                          disabled={b.is_registered || busyBattleId === b.id}
                          onClick={() => handleRegister(b)}
                          style={!b.is_registered ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                            b.is_registered
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-default'
                              : 'text-white hover:opacity-95'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {b.is_registered
                            ? locale === 'hi'
                              ? 'रजिस्टर्ड'
                              : 'Registered'
                            : locale === 'hi'
                            ? 'निःशुल्क रजिस्टर करें'
                            : 'Register Free'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyBattleId === b.id}
                          onClick={() => handleEnterBattle(b)}
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-95 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {isLive
                            ? locale === 'hi'
                              ? 'लाइव बैटल शुरू करें'
                              : 'Enter Live Battle'
                            : locale === 'hi'
                            ? 'रिप्ले शुरू करें'
                            : 'Start Replay'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: ALL-INDIA & STATE LEADERBOARDS */}
      {tab === 'leaderboard' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setLbScope('india')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    lbScope === 'india' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  {locale === 'hi' ? 'अखिल भारतीय' : 'All India'}
                </button>
                <button
                  type="button"
                  onClick={() => setLbScope('state')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    lbScope === 'state' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  {locale === 'hi' ? 'राज्य स्तर' : 'State-Wise'}
                </button>
              </div>

              {lbScope === 'state' && (
                <select
                  aria-label="Select state"
                  value={lbState}
                  onChange={(e) => setLbState(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {lbStates.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs">
              {(
                [
                  ['all', locale === 'hi' ? 'कुल' : 'All Time'],
                  ['month', locale === 'hi' ? 'माह' : '30 Days'],
                  ['week', locale === 'hi' ? 'सप्ताह' : '7 Days'],
                ] as const
              ).map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setLbPeriod(p)}
                  className={`px-2.5 py-1.5 font-semibold rounded-md cursor-pointer ${
                    lbPeriod === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {myStanding && (
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <p className="font-semibold text-blue-950">
                {locale === 'hi' ? 'आपकी वर्तमान रैंक:' : 'Your Standing:'}{' '}
                <span className="font-mono font-bold text-blue-700">#{myStanding.rank}</span> ({myStanding.state})
              </p>
              <p className="font-mono text-blue-900">
                {myStanding.xp} XP · Lv {myStanding.level} · {myStanding.avg_accuracy}% Acc
              </p>
            </div>
          )}

          {lbLoading ? (
            <div className="h-48 rounded-xl bg-slate-100 animate-pulse" />
          ) : lbEntries.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              {locale === 'hi' ? 'इस फ़िल्टर के लिए अभी कोई रैंक डेटा नहीं है।' : 'No ranked aspirants found for this filter yet.'}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {lbEntries.slice(0, 3).map((top, idx) => (
                  <div
                    key={top.user_id}
                    className={`rounded-xl p-4 border text-center space-y-1 ${
                      idx === 0
                        ? 'bg-amber-50 border-amber-300'
                        : idx === 1
                        ? 'bg-slate-50 border-slate-300'
                        : 'bg-orange-50/60 border-orange-200'
                    }`}
                  >
                    <p className="text-xs font-mono font-bold text-slate-600">#{top.rank}</p>
                    <p className="font-display text-base font-bold text-slate-900 truncate">{top.name}</p>
                    <p className="text-xs text-slate-600 truncate">{top.state}</p>
                    <p className="font-mono text-lg font-bold text-blue-700">{top.xp} XP</p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Lv {top.level} · {top.avg_accuracy}% · {top.badges_earned} badges
                    </p>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-xs">
                      <th className="py-2.5 px-3">Rank</th>
                      <th className="py-2.5 px-3">{locale === 'hi' ? 'अभ्यर्थी' : 'Aspirant'}</th>
                      <th className="py-2.5 px-3">{locale === 'hi' ? 'राज्य' : 'State'}</th>
                      <th className="py-2.5 px-3 text-right">XP</th>
                      <th className="py-2.5 px-3 text-right">Acc</th>
                      <th className="py-2.5 px-3 text-right">{locale === 'hi' ? 'स्ट्रीक' : 'Streak'}</th>
                      <th className="py-2.5 px-3 text-right">{locale === 'hi' ? 'बैज' : 'Badges'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lbEntries.map((row) => (
                      <tr key={row.user_id} className={row.is_me ? 'bg-blue-50/70 font-semibold' : ''}>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900">#{row.rank}</td>
                        <td className="py-2.5 px-3">
                          <p className="text-slate-900">{row.name}</p>
                          <p className="text-[11px] text-slate-500">Lv {row.level} · {row.target_exam_name}</p>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{row.state}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700">{row.xp}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{row.avg_accuracy}%</td>
                        <td className="py-2.5 px-3 text-right font-mono">{row.streak_days}d</td>
                        <td className="py-2.5 px-3 text-right font-mono">{row.badges_earned}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: XP & BADGES */}
      {tab === 'xp' && (
        <section className="space-y-5">
          {!user || !myXp ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <Award className="w-10 h-10 text-blue-700 mx-auto" />
              <h2 className="font-display text-lg font-bold text-slate-900">
                {locale === 'hi' ? 'XP बैज अनलॉक करने के लिए साइन इन करें' : 'Sign in to unlock your XP & Achievement Badges'}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'auth', mode: 'login' })}
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
              >
                {locale === 'hi' ? 'साइन इन करें' : 'Sign In'}
              </button>
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-slate-500">XP Breakdown</p>
                    <h2 className="font-display text-2xl font-bold text-slate-900">
                      Level {myXp.level} · <span className="text-blue-700 font-mono">{myXp.totalXp} XP</span>
                    </h2>
                  </div>
                  <p className="text-xs font-mono text-slate-600">
                    {myXp.progressPercent}% toward Level {myXp.level + 1} ({myXp.nextLevelXp} XP)
                  </p>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-600 to-emerald-500"
                    style={{ width: `${myXp.progressPercent}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  {(
                    [
                      ['Mock Tests', myXp.breakdown.testsXp],
                      ['Live Battles', myXp.breakdown.battlesXp],
                      ['Study Streak', myXp.breakdown.streakXp],
                      ['Doubt Forum', myXp.breakdown.doubtsXp],
                      ['Flashcards', myXp.breakdown.flashcardsXp],
                    ] as const
                  ).map(([label, val]) => (
                    <div key={label} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <p className="text-slate-500">{label}</p>
                      <p className="font-mono text-base font-bold text-slate-900 mt-0.5">+{val} XP</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {myXp.badges.map((badge) => (
                  <div
                    key={badge.id}
                    className={`rounded-xl border p-4 flex items-start gap-3.5 ${
                      badge.earned ? 'bg-white border-emerald-200 shadow-xs' : 'bg-slate-50 border-slate-200 opacity-75'
                    }`}
                  >
                    <span
                      className={`w-11 h-11 rounded-xl inline-flex items-center justify-center shrink-0 ${
                        badge.earned ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      <BadgeGlyph icon={badge.icon} className="w-5 h-5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 truncate">
                          {pickLocale(locale, badge.title_en, badge.title_hi)}
                        </h3>
                        {badge.earned && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-600">{pickLocale(locale, badge.desc_en, badge.desc_hi)}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {badge.progress}/{badge.target}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* RANK PREDICTOR MODAL */}
      {predictorBattleId !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-label="Live Rank Predictor"
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl"
          >
            <div className="rgb-accent-bar" aria-hidden="true" />
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4" />
                  {locale === 'hi' ? 'रैंक और पर्सेंटाइल प्रेडिक्टर' : 'Rank & Percentile Predictor'}
                </p>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {predictorData
                    ? pickLocale(locale, predictorData.battle.title_en, predictorData.battle.title_hi)
                    : 'Loading...'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close rank predictor"
                onClick={() => {
                  setPredictorBattleId(null);
                  setPredictorData(null);
                }}
                className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {predictorLoading && !predictorData ? (
                <div className="h-56 rounded-xl bg-slate-100 animate-pulse" />
              ) : predictorData ? (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <label htmlFor="rank-score-slider" className="text-slate-700">
                        {locale === 'hi' ? 'अपना अपेक्षित स्कोर चुनें' : 'Adjust Expected Score'}
                      </label>
                      <span className="font-mono text-blue-700">
                        {sliderScore} / {predictorData.battle.max_marks}
                      </span>
                    </div>
                    <input
                      id="rank-score-slider"
                      type="range"
                      min={0}
                      max={predictorData.battle.max_marks}
                      step={0.5}
                      value={sliderScore}
                      onChange={(e) => setSliderScore(Number(e.target.value))}
                      onMouseUp={() => openRankPredictor(predictorBattleId, sliderScore)}
                      onTouchEnd={() => openRankPredictor(predictorBattleId, sliderScore)}
                      onKeyUp={() => openRankPredictor(predictorBattleId, sliderScore)}
                      className="w-full accent-blue-700 cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                      <p className="text-[11px] text-blue-800">{locale === 'hi' ? 'पर्सेंटाइल' : 'Percentile'}</p>
                      <p className="font-mono text-xl font-bold text-blue-700">
                        {predictorData.prediction.percentile}%
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <p className="text-[11px] text-emerald-800">{locale === 'hi' ? 'अनुमानित AIR' : 'Est. AIR'}</p>
                      <p className="font-mono text-xl font-bold text-emerald-700">
                        #{predictorData.prediction.estimatedAir}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <p className="text-[11px] text-slate-600">{locale === 'hi' ? 'राज्य रैंक' : 'State Rank'}</p>
                      <p className="font-mono text-xl font-bold text-slate-900">
                        #{predictorData.prediction.estimatedStateRank}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                      <p className="text-[11px] text-amber-800">{locale === 'hi' ? 'बैंड' : 'Performance'}</p>
                      <p className="font-display text-sm font-bold text-amber-800 mt-1">
                        {predictorData.prediction.bandLabel}
                      </p>
                    </div>
                  </div>

                  <div className="h-52 w-full">
                    <canvas ref={chartCanvasRef} />
                  </div>

                  {predictorData.topFinishers.length > 0 && (
                    <div className="border-t border-slate-100 pt-4 space-y-2">
                      <h4 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold">
                        {locale === 'hi' ? 'टॉप फिनिशर्स' : 'Top Live Finishers'}
                      </h4>
                      <div className="divide-y divide-slate-100 text-xs">
                        {predictorData.topFinishers.slice(0, 5).map((tf) => (
                          <div key={tf.rank} className="py-2 flex items-center justify-between gap-2">
                            <span className={tf.is_me ? 'font-bold text-blue-700' : 'text-slate-900'}>
                              #{tf.rank} {tf.student_name} <span className="text-slate-500">({tf.state})</span>
                            </span>
                            <span className="font-mono font-bold text-slate-800">
                              {tf.score} pts · {tf.accuracy}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
