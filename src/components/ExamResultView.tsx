import {
  Bookmark,
  CheckCircle2,
  Clock,
  Gauge,
  Globe,
  MinusCircle,
  Share2,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import Chart from 'chart.js/auto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { ExamResultPayload, Locale } from '../types';
import type { AppView } from './Navbar';
import { ShareCardModal, type ShareCardData } from './ShareCardModal';

interface ExamResultViewProps {
  attemptId: number;
  locale: Locale;
  onChangeLocale: (loc: Locale) => void;
  onNavigate: (view: AppView) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function ExamResultView({
  attemptId,
  locale,
  onChangeLocale,
  onNavigate,
}: ExamResultViewProps) {
  const [data, setData] = useState<ExamResultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [solutionFilter, setSolutionFilter] = useState<'all' | 'correct' | 'incorrect' | 'unattempted'>('all');
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<number>>(new Set());
  const [togglingBookmarkId, setTogglingBookmarkId] = useState<number | null>(null);
  const [shareCardData, setShareCardData] = useState<ShareCardData | null>(null);

  const barCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const doughnutCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadResult = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<ExamResultPayload>(`/api/cbt/attempts/${attemptId}/result`);
      setData(res);
      apiRequest<{ bookmarks?: Array<{ question_id: number }> }>('/api/student/error-notebook?resolved=all')
        .then((nb) => {
          setBookmarkedIds(new Set((nb.bookmarks || []).map((b) => Number(b.question_id))));
        })
        .catch(() => {
          // Non-fatal if notebook endpoint unavailable
        });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load examination result.');
    } finally {
      setLoading(false);
    }
  }, [attemptId]);

  const handleToggleQuestionBookmark = async (questionId: number) => {
    setTogglingBookmarkId(questionId);
    const isSaved = bookmarkedIds.has(questionId);
    try {
      await apiRequest(`/api/student/questions/${questionId}/bookmark`, {
        method: isSaved ? 'DELETE' : 'POST',
      });
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (isSaved) next.delete(questionId);
        else next.add(questionId);
        return next;
      });
    } catch {
      // Ignore transient error silently
    } finally {
      setTogglingBookmarkId(null);
    }
  };

  useEffect(() => {
    loadResult();
  }, [loadResult]);

  // Render Chart.js Subject Accuracy Bar Chart & Correct/Incorrect/Unattempted Doughnut
  useEffect(() => {
    if (!data?.result) return;

    let barChart: Chart | null = null;
    let doughnutChart: Chart | null = null;

    if (barCanvasRef.current && data.result.subject_breakdown.length > 0) {
      barChart = new Chart(barCanvasRef.current, {
        type: 'bar',
        data: {
          labels: data.result.subject_breakdown.map((s) =>
            pickLocale(locale, s.subject_name_en, s.subject_name_hi)
          ),
          datasets: [
            {
              label: locale === 'hi' ? 'सटीकता (%)' : 'Accuracy (%)',
              data: data.result.subject_breakdown.map((s) => s.accuracy),
              backgroundColor: '#1d4ed8',
              borderRadius: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { beginAtZero: true, max: 100 },
          },
          plugins: {
            legend: { display: false },
          },
        },
      });
    }

    if (doughnutCanvasRef.current) {
      doughnutChart = new Chart(doughnutCanvasRef.current, {
        type: 'doughnut',
        data: {
          labels: [
            locale === 'hi' ? 'सही' : 'Correct',
            locale === 'hi' ? 'गलत' : 'Incorrect',
            locale === 'hi' ? 'छोड़े गए' : 'Unattempted',
          ],
          datasets: [
            {
              data: [
                data.result.correct_answers,
                data.result.incorrect_answers,
                data.result.unattempted_questions,
              ],
              backgroundColor: ['#059669', '#dc2626', '#94a3b8'],
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom' },
          },
        },
      });
    }

    return () => {
      barChart?.destroy();
      doughnutChart?.destroy();
    };
  }, [data, locale]);

  if (loading) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />
      </main>
    );
  }

  if (errorMsg || !data) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Result Unavailable</h1>
          <p className="text-sm text-red-700">{errorMsg}</p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'student' })}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            Back to Student Dashboard
          </button>
        </div>
      </main>
    );
  }

  if (data.pendingRelease || !data.result) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {pickLocale(locale, data.test.title_en, data.test.title_hi)}
          </h1>
          <p className="text-sm text-slate-600">
            Your submission has been recorded securely. Results are scheduled for release at{' '}
            <span className="font-mono-num font-semibold">{data.releaseAt}</span>.
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'student' })}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            Go to Student Dashboard
          </button>
        </div>
      </main>
    );
  }

  const r = data.result;
  const filteredSolutions = (data.solutions || []).filter((s) =>
    solutionFilter === 'all' ? true : s.status === solutionFilter
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-10 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-end gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs">
          <Globe className="w-3.5 h-3.5 text-slate-500 ml-1.5" />
          <button
            type="button"
            onClick={() => onChangeLocale('en')}
            className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
              locale === 'en' ? 'bg-white text-slate-900' : 'text-slate-600'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => onChangeLocale('hi')}
            className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
              locale === 'hi' ? 'bg-white text-slate-900' : 'text-slate-600'
            }`}
          >
            हिन्दी
          </button>
        </div>
      </div>

      {/* Scorecard Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {pickLocale(locale, data.test.exam_name_en || '', data.test.exam_name_hi || '')}
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className={r.passed ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                {r.passed
                  ? locale === 'hi'
                    ? 'उत्तीर्ण (Qualified)'
                    : 'Qualified (Pass)'
                  : locale === 'hi'
                  ? 'कट-ऑफ से नीचे (Needs Practice)'
                  : 'Below Cut-off'}
              </span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span>Pass Marks: {data.test.passing_marks}</span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              {pickLocale(locale, data.test.title_en, data.test.title_hi)}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              onClick={() =>
                setShareCardData({
                  kind: 'score',
                  title: pickLocale(locale, data.test.title_en, data.test.title_hi),
                  subtitle: pickLocale(locale, data.test.exam_name_en || '', data.test.exam_name_hi || '') || 'Competitive Mock Exam',
                  primaryLabel: 'Score',
                  primaryStat: `${r.final_score}/${r.max_marks}`,
                  stats: [
                    { label: 'Accuracy', value: `${r.accuracy}%` },
                    { label: 'Rank', value: data.ranking?.rank_position ? `#${data.ranking.rank_position}` : '—' },
                    { label: 'Percentile', value: `${data.ranking?.percentile ?? 0}%` },
                    { label: 'Time', value: formatDuration(r.time_taken_seconds) },
                  ],
                  shareText: `I scored ${r.final_score}/${r.max_marks} (${r.accuracy}% accuracy) in "${data.test.title_en}" on TaiyariDesk!`,
                  shareUrl: `${window.location.origin}/test-series`,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              {locale === 'hi' ? 'स्कोर शेयर करें' : 'Share Score'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'drill-builder' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 cursor-pointer"
            >
              <Target className="w-4 h-4" />
              {locale === 'hi' ? 'कमज़ोर विषय ड्रिल' : 'Drill Weak Topics'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'test-series' })}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-lg cursor-pointer"
            >
              {locale === 'hi' ? 'अन्य मॉक टेस्ट' : 'Another Mock'}
            </button>
          </div>
        </div>

        {/* 5 Primary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Final Score</p>
            <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
              {r.final_score} <span className="text-sm font-normal text-slate-500">/ {r.max_marks}</span>
            </p>
            <p className="text-xs font-mono-num text-slate-500 mt-1">
              +{r.positive_marks} · -{r.negative_marks}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">All-India Rank</p>
            <p className="font-mono-num text-2xl font-bold text-blue-700 mt-1">
              {data.ranking?.rank_position ? `#${data.ranking.rank_position}` : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {data.ranking?.status} · of {data.ranking?.total_participants ?? 0}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Percentile</p>
            <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
              {data.ranking?.percentile ?? 0}%
            </p>
            <p className="text-xs text-slate-500 mt-1">{data.ranking?.status} Standing</p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Accuracy</p>
            <p className="font-mono-num text-2xl font-bold text-emerald-700 mt-1">{r.accuracy}%</p>
            <p className="text-xs font-mono-num text-slate-500 mt-1">
              {r.correct_answers}C · {r.incorrect_answers}W · {r.unattempted_questions}U
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Time Taken</p>
            <p className="font-mono-num text-2xl font-bold text-slate-900 mt-1 inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-slate-400" />
              {formatDuration(r.time_taken_seconds)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {r.attempted_questions} / {r.total_questions} Attempted
            </p>
          </div>
        </div>
      </section>

      {/* Topper Pace & Question-Time Analytics */}
      {data.paceAnalytics && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 inline-flex items-center gap-2">
                <Gauge className="w-5 h-5 text-blue-700" />
                {locale === 'hi' ? 'टॉपर पेस और समय विश्लेषण' : 'Topper Pace & Question-Time Analytics'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {data.paceAnalytics.verdict === 'faster_than_topper'
                  ? locale === 'hi'
                    ? 'बेहतरीन गति — आप टॉपर के समय से आगे रहे!'
                    : 'Great speed — you finished at or ahead of topper pace!'
                  : data.paceAnalytics.verdict === 'on_pace'
                  ? locale === 'hi'
                    ? 'संतुलित गति — टॉपर के बिल्कुल करीब।'
                    : 'Solid pacing — right within reach of topper speed.'
                  : locale === 'hi'
                  ? 'अभ्यास ड्रिल से प्रति प्रश्न समय घटाएँ।'
                  : 'Use timed weak-topic drills to tighten seconds per question.'}
              </p>
            </div>
            <span className="font-mono-num text-xs font-semibold px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800">
              {locale === 'hi' ? 'लक्ष्य:' : 'Target:'} {data.paceAnalytics.target_per_q}s / Q
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                label: locale === 'hi' ? 'आपकी गति' : 'Your Pace',
                total: formatDuration(data.paceAnalytics.student_time_seconds),
                perQ: `${data.paceAnalytics.student_avg_per_q}s/Q`,
                pct: Math.min(100, Math.round((data.paceAnalytics.student_time_seconds / Math.max(1, data.paceAnalytics.duration_seconds)) * 100)),
                bar: 'bg-blue-600',
              },
              {
                label: locale === 'hi' ? 'टॉपर की गति' : 'Topper Pace',
                total: formatDuration(data.paceAnalytics.topper_time_seconds),
                perQ: `${data.paceAnalytics.topper_avg_per_q}s/Q`,
                pct: Math.min(100, Math.round((data.paceAnalytics.topper_time_seconds / Math.max(1, data.paceAnalytics.duration_seconds)) * 100)),
                bar: 'bg-emerald-600',
              },
              {
                label: locale === 'hi' ? 'औसत छात्र गति' : 'Cohort Average',
                total: formatDuration(data.paceAnalytics.cohort_avg_time_seconds),
                perQ: `${data.paceAnalytics.cohort_avg_per_q}s/Q`,
                pct: Math.min(100, Math.round((data.paceAnalytics.cohort_avg_time_seconds / Math.max(1, data.paceAnalytics.duration_seconds)) * 100)),
                bar: 'bg-slate-500',
              },
            ].map((row) => (
              <div key={row.label} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>{row.label}</span>
                  <span className="font-mono-num text-slate-900">
                    {row.total} · {row.perQ}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${row.pct}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between">
              <span className="font-semibold text-emerald-900">{locale === 'hi' ? 'तेज़ व सही' : 'Fast & Right'}</span>
              <span className="font-mono-num font-bold text-emerald-800">{data.paceAnalytics.counts.fast_correct}</span>
            </div>
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
              <span className="font-semibold text-blue-900">{locale === 'hi' ? 'धीमे व सही' : 'Slow & Right'}</span>
              <span className="font-mono-num font-bold text-blue-800">{data.paceAnalytics.counts.slow_correct}</span>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between">
              <span className="font-semibold text-amber-900">{locale === 'hi' ? 'जल्दबाज़ी में गलत' : 'Rushed Miss'}</span>
              <span className="font-mono-num font-bold text-amber-800">{data.paceAnalytics.counts.rushed_mistake}</span>
            </div>
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between">
              <span className="font-semibold text-red-900">{locale === 'hi' ? 'ज़्यादा समय (गलत)' : 'Time Sink'}</span>
              <span className="font-mono-num font-bold text-red-800">{data.paceAnalytics.counts.time_sink}</span>
            </div>
          </div>
        </section>
      )}

      {/* Chart.js Analytics Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-bold text-slate-900 mb-4">
            {locale === 'hi' ? 'विषयवार सटीकता विश्लेषण (Chart.js)' : 'Subject-Wise Accuracy Analysis'}
          </h2>
          <div className="h-64">
            <canvas ref={barCanvasRef} />
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-bold text-slate-900 mb-4">
            {locale === 'hi' ? 'उत्तर वितरण' : 'Response Distribution'}
          </h2>
          <div className="h-64">
            <canvas ref={doughnutCanvasRef} />
          </div>
        </section>
      </div>

      {/* Subject Breakdown Table & Strong/Weak Diagnostics */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-lg font-bold text-slate-900">
            {locale === 'hi' ? 'विषयवार स्कोर और कमज़ोर क्षेत्र' : 'Subject-Wise Breakdown & Strength Diagnostics'}
          </h2>
          <div className="text-xs text-slate-600">
            <span className="font-semibold text-emerald-700">Strong:</span>{' '}
            {r.strong_subjects.length > 0 ? r.strong_subjects.join(', ') : 'None >= 70% yet'}
            <span aria-hidden="true" className="mx-2 text-slate-300">·</span>
            <span className="font-semibold text-red-700">Focus Areas:</span>{' '}
            {r.weak_subjects.length > 0 ? r.weak_subjects.join(', ') : 'All subjects solid'}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <th className="py-2.5 px-3">Subject</th>
                <th className="py-2.5 px-3 text-right">Attempted</th>
                <th className="py-2.5 px-3 text-right">Correct</th>
                <th className="py-2.5 px-3 text-right">Incorrect</th>
                <th className="py-2.5 px-3 text-right">Score</th>
                <th className="py-2.5 px-3 text-right">Accuracy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.subject_breakdown.map((sb) => (
                <tr key={sb.subject_id}>
                  <td className="py-3 px-3 font-semibold text-slate-900">
                    {pickLocale(locale, sb.subject_name_en, sb.subject_name_hi)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num">
                    {sb.attempted} / {sb.total}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num text-emerald-700 font-semibold">
                    {sb.correct}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num text-red-700">{sb.incorrect}</td>
                  <td className="py-3 px-3 text-right font-mono-num font-semibold">
                    {sb.score} / {sb.max_marks}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num font-semibold text-blue-700">
                    {sb.accuracy}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* All-India Leaderboard & Previous Attempts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900 inline-flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-600" />
              All-India Leaderboard
            </h2>
            <span className="text-xs font-medium text-slate-500">
              {data.ranking?.status} Ranking · Masked Privacy Names
            </span>
          </div>

          {!data.leaderboard || data.leaderboard.length === 0 ? (
            <p className="text-sm text-slate-500">Leaderboard is private or has no entries yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3">Rank</th>
                    <th className="py-2 px-3">Candidate</th>
                    <th className="py-2 px-3 text-right">Score</th>
                    <th className="py-2 px-3 text-right">Accuracy</th>
                    <th className="py-2 pl-3 text-right">Percentile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.leaderboard.map((row) => (
                    <tr
                      key={`${row.rank_position}-${row.display_name}`}
                      className={row.is_current_user ? 'bg-blue-50/70 font-semibold' : ''}
                    >
                      <td className="py-2.5 pr-3 font-mono-num">#{row.rank_position}</td>
                      <td className="py-2.5 px-3">
                        {row.display_name} {row.is_current_user && '(You)'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.final_score}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.accuracy}%</td>
                      <td className="py-2.5 pl-3 text-right font-mono-num text-blue-700">{row.percentile}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900">Previous Attempts Comparison</h2>
          <div className="divide-y divide-slate-100 text-sm">
            {(data.previousAttempts || []).map((pa) => (
              <div key={pa.attempt_id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">Attempt #{pa.attempt_number}</p>
                  <p className="text-xs text-slate-500 font-mono-num">{pa.created_at}</p>
                </div>
                <div className="text-right font-mono-num">
                  <p className="font-bold text-slate-900">
                    {pa.final_score} / {pa.max_marks}
                  </p>
                  <p className="text-xs text-slate-500">
                    {pa.accuracy}% · {formatDuration(pa.time_taken_seconds)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Bilingual Answer Key & Detailed Solutions */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              {locale === 'hi' ? 'उत्तर कुंजी और विस्तृत व्याख्या' : 'Answer Key & Bilingual Solutions'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {data.answerKeyReleased
                ? 'Authorized post-submission solutions verified by server scoring engine.'
                : 'Answer key has not been released yet by the examination administrator.'}
            </p>
          </div>

          {data.answerKeyReleased && (
            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(['all', 'correct', 'incorrect', 'unattempted'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setSolutionFilter(f)}
                  className={`px-3 py-1 rounded font-semibold capitalize cursor-pointer ${
                    solutionFilter === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>

        {data.answerKeyReleased && (
          <div className="space-y-4">
            {filteredSolutions.map((sol, idx) => (
              <article key={sol.id} className="border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold">
                    {sol.status === 'correct' && (
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" /> Correct (+{sol.marks_awarded})
                      </span>
                    )}
                    {sol.status === 'incorrect' && (
                      <span className="text-red-700 inline-flex items-center gap-1">
                        <XCircle className="w-4 h-4" /> Incorrect ({sol.marks_awarded})
                      </span>
                    )}
                    {sol.status === 'unattempted' && (
                      <span className="text-slate-500 inline-flex items-center gap-1">
                        <MinusCircle className="w-4 h-4" /> Unattempted (0)
                      </span>
                    )}
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-600">
                      Q{idx + 1} · {pickLocale(locale, sol.subject_name_en, sol.subject_name_hi)}
                    </span>
                    {typeof sol.time_spent_seconds === 'number' && sol.time_spent_seconds > 0 && (
                      <span
                        className={`font-mono-num px-2 py-0.5 rounded border text-[11px] font-semibold ${
                          sol.pace_tag === 'fast_correct'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : sol.pace_tag === 'time_sink'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : sol.pace_tag === 'rushed_mistake'
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {sol.time_spent_seconds}s
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 font-mono-num text-slate-700">
                    <span>
                      Your Answer: <strong>{sol.selected_answer ?? '—'}</strong> · Correct:{' '}
                      <strong className="text-emerald-700">{sol.correct_answer}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={togglingBookmarkId === sol.id}
                      onClick={() => handleToggleQuestionBookmark(sol.id)}
                      aria-label={bookmarkedIds.has(sol.id) ? 'Remove question bookmark' : 'Bookmark question'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-sans text-xs font-semibold transition-colors cursor-pointer ${
                        bookmarkedIds.has(sol.id)
                          ? 'bg-amber-50 border-amber-300 text-amber-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-amber-300 hover:text-amber-700'
                      }`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${bookmarkedIds.has(sol.id) ? 'fill-current' : ''}`} />
                      <span>
                        {bookmarkedIds.has(sol.id)
                          ? locale === 'hi'
                            ? 'सहेजा गया'
                            : 'Saved'
                          : locale === 'hi'
                          ? 'बुकमार्क'
                          : 'Save'}
                      </span>
                    </button>
                  </div>
                </div>

                <p className="text-sm font-medium text-slate-900 whitespace-pre-line">
                  {pickLocale(locale, sol.question_en, sol.question_hi)}
                </p>

                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900 block mb-1">
                    {locale === 'hi' ? 'विस्तृत व्याख्या:' : 'Detailed Explanation:'}
                  </span>
                  {pickLocale(locale, sol.explanation_en, sol.explanation_hi)}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <ShareCardModal
        open={Boolean(shareCardData)}
        locale={locale}
        data={shareCardData}
        onClose={() => setShareCardData(null)}
      />
    </main>
  );
}
