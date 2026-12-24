import { AlertTriangle, BookmarkCheck, Clock, Loader2, Play, Target } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { AuthUser, Locale } from '../types';
import type { AppView } from './Navbar';

interface DrillSubjectOption {
  id: number;
  name_en: string;
  name_hi: string;
  question_count: number;
  accuracy: number | null;
  is_weak: boolean;
}

interface CustomDrillBuilderProps {
  locale: Locale;
  user: AuthUser | null;
  onNavigate: (view: AppView) => void;
}

export function CustomDrillBuilder({ locale, user, onNavigate }: CustomDrillBuilderProps) {
  const [subjects, setSubjects] = useState<DrillSubjectOption[]>([]);
  const [errorNotebookCount, setErrorNotebookCount] = useState(0);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [includeBookmarks, setIncludeBookmarks] = useState(false);
  const [difficulty, setDifficulty] = useState<'All' | 'Easy' | 'Medium' | 'Hard'>('All');
  const [questionCount, setQuestionCount] = useState(10);
  const [durationMinutes, setDurationMinutes] = useState(10);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const loadOptions = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ subjects: DrillSubjectOption[]; error_notebook_count: number }>(
        '/api/student/custom-drill/options'
      );
      const list = res.subjects || [];
      setSubjects(list);
      setErrorNotebookCount(res.error_notebook_count || 0);
      // Auto-select weak subjects (<65% accuracy)
      const weak = list.filter((s) => s.is_weak).map((s) => s.id);
      if (weak.length > 0) setSelectedIds(weak.slice(0, 3));
      else if (list.length > 0) setSelectedIds([list[0].id]);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to load drill options.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const toggleSubject = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleStart = async () => {
    if (!user) {
      onNavigate({ type: 'auth', mode: 'login' });
      return;
    }
    setStarting(true);
    setErrMsg('');
    try {
      const res = await apiRequest<{ attemptId: number }>('/api/student/custom-drill/start', {
        method: 'POST',
        body: {
          subject_ids: selectedIds,
          include_bookmarks: includeBookmarks,
          difficulty,
          question_count: questionCount,
          duration_minutes: durationMinutes,
        },
      });
      onNavigate({ type: 'cbt', attemptId: res.attemptId });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to start custom drill.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <header className="rounded-2xl overflow-hidden shadow-sm">
        <div className="rgb-accent-bar" aria-hidden="true" />
        <div className="bg-gradient-to-r from-slate-900 via-blue-900 to-blue-800 text-white p-6 sm:p-8 space-y-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-blue-100">
            <Target className="w-3.5 h-3.5" />
            {locale === 'hi' ? 'कस्टम CBT ड्रिल बिल्डर' : 'Custom CBT Weak-Topic Drill Builder'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">
            {locale === 'hi'
              ? 'अपने कमज़ोर विषयों का तुरंत समयबद्ध मॉक टेस्ट बनाएँ'
              : 'Build a timed CBT mock drill from your weak topics'}
          </h1>
          <p className="text-sm text-blue-100/90 no-justify">
            {locale === 'hi'
              ? 'असली CBT इंटरफ़ेस, नेगेटिव मार्किंग और टॉपर पेस विश्लेषण के साथ अभ्यास करें।'
              : 'Runs inside the real CBT exam timer with negative marking, question-time tracking, and topper pace comparison.'}
          </p>
        </div>
      </header>

      {!user ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <Target className="w-10 h-10 text-blue-700 mx-auto" />
          <h2 className="font-display text-xl font-bold text-slate-900">
            {locale === 'hi' ? 'अपनी व्यक्तिगत ड्रिल बनाने के लिए साइन इन करें' : 'Sign in to build your personalized drill'}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto no-justify">
            {locale === 'hi'
              ? 'हम आपके पिछले टेस्ट स्कोर और त्रुटि नोटबुक से आपके कमज़ोर विषय स्वतः चुनते हैं।'
              : 'We automatically highlight your weakest subjects from past mock tests and pull questions from your Error Notebook.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'auth', mode: 'login' })}
            style={{ backgroundColor: 'var(--brand-primary)' }}
            className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
          >
            {locale === 'hi' ? 'साइन इन करें' : 'Sign In'}
          </button>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-xs">
          {/* Subject selector */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">
                {locale === 'hi' ? '1. विषय चुनें (कमज़ोर विषय पहले)' : '1. Choose Subjects (Weakest First)'}
              </h2>
              <span className="text-xs font-mono text-slate-500">
                {selectedIds.length} {locale === 'hi' ? 'चयनित' : 'selected'}
              </span>
            </div>

            {loading ? (
              <div className="h-28 rounded-xl bg-slate-100 animate-pulse" />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {subjects.map((s) => {
                  const active = selectedIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSubject(s.id)}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 border-blue-600 text-blue-950'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">
                          {pickLocale(locale, s.name_en, s.name_hi)}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {s.question_count} Qs available
                        </p>
                      </div>
                      {s.accuracy !== null ? (
                        <span
                          className={`text-xs font-mono-num font-bold inline-flex items-center gap-1 shrink-0 ${
                            s.is_weak ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {s.is_weak && <AlertTriangle className="w-3.5 h-3.5" />}
                          {s.accuracy}%
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">New</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Error Notebook toggle */}
          <label className="flex items-start gap-3 p-4 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={includeBookmarks}
              onChange={(e) => setIncludeBookmarks(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-amber-600"
            />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-amber-950 inline-flex items-center gap-1.5">
                <BookmarkCheck className="w-4 h-4 text-amber-700" />
                {locale === 'hi'
                  ? `त्रुटि नोटबुक से अनसुलझे प्रश्न शामिल करें (${errorNotebookCount})`
                  : `Prioritize Error Notebook saved questions (${errorNotebookCount})`}
              </p>
              <p className="text-xs text-amber-800">
                {locale === 'hi'
                  ? 'आपके बुकमार्क किए गए गलत प्रश्न सबसे पहले जोड़े जाएँगे।'
                  : 'Pulls your unresolved bookmarked questions first, then fills the rest from your selected subjects.'}
              </p>
            </div>
          </label>

          {/* Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-slate-700">
                {locale === 'hi' ? 'कठिनाई स्तर' : 'Difficulty'}
              </span>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'All' | 'Easy' | 'Medium' | 'Hard')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="All">All Levels</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-slate-700">
                {locale === 'hi' ? 'प्रश्नों की संख्या' : 'Question Count'}
              </span>
              <select
                value={questionCount}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setQuestionCount(n);
                  setDurationMinutes(n);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
              >
                <option value={5}>5 Questions</option>
                <option value={10}>10 Questions</option>
                <option value={15}>15 Questions</option>
                <option value={20}>20 Questions</option>
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {locale === 'hi' ? 'समय सीमा (मिनट)' : 'Duration (Minutes)'}
              </span>
              <input
                type="number"
                min={3}
                max={45}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(3, Math.min(45, Number(e.target.value) || 10)))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </label>
          </div>

          {errMsg && <p className="text-xs font-medium text-red-700">{errMsg}</p>}

          <button
            type="button"
            disabled={starting}
            onClick={handleStart}
            style={{ backgroundColor: 'var(--brand-primary)' }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white rounded-xl hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {starting
              ? locale === 'hi'
                ? 'CBT ड्रिल तैयार हो रही है...'
                : 'Launching CBT Drill...'
              : locale === 'hi'
              ? `${questionCount} प्रश्नों की ड्रिल शुरू करें`
              : `Start ${questionCount}-Question Timed Drill`}
          </button>
        </section>
      )}
    </main>
  );
}
