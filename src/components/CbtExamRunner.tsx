import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Globe,
  Grid3X3,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type {
  AuthUser,
  CbtAttemptPayload,
  CbtQuestion,
  Locale,
  PaletteStatus,
} from '../types';
import type { AppView } from './Navbar';

interface CbtExamRunnerProps {
  attemptId: number;
  user: AuthUser;
  locale: Locale;
  onChangeLocale: (loc: Locale) => void;
  onNavigate: (view: AppView) => void;
}

interface LocalAnswerState {
  selected_answer: string | null;
  palette_status: PaletteStatus;
  time_spent_seconds: number;
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CbtExamRunner({
  attemptId,
  user,
  locale,
  onChangeLocale,
  onNavigate,
}: CbtExamRunnerProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [payload, setPayload] = useState<CbtAttemptPayload | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<number, LocalAnswerState>>({});
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);

  const deadlineMsRef = useRef<number>(0);
  const questionStartMsRef = useRef<number>(Date.now());
  const autoSubmitTriggeredRef = useRef<boolean>(false);

  const loadAttempt = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiRequest<CbtAttemptPayload>(`/api/cbt/attempts/${attemptId}`);
      if (res.expired || (res.status && res.status !== 'in_progress')) {
        onNavigate({ type: 'result', attemptId });
        return;
      }
      setPayload(res);

      // Compute server-synced deadline using remaining_seconds from server
      const rem = res.attempt?.remaining_seconds ?? 0;
      setRemainingSec(rem);
      deadlineMsRef.current = Date.now() + rem * 1000;

      // Hydrate saved answers & palette statuses
      const initial: Record<number, LocalAnswerState> = {};
      for (const q of res.questions || []) {
        initial[q.id] = {
          selected_answer: null,
          palette_status: 'not_visited',
          time_spent_seconds: 0,
        };
      }
      for (const saved of res.savedAnswers || []) {
        initial[saved.question_id] = {
          selected_answer: saved.selected_answer,
          palette_status: saved.palette_status,
          time_spent_seconds: saved.time_spent_seconds || 0,
        };
      }
      // Mark first question as visited if still not_visited
      const firstQ = res.questions?.[0];
      if (firstQ && initial[firstQ.id]?.palette_status === 'not_visited') {
        initial[firstQ.id] = { ...initial[firstQ.id], palette_status: 'not_answered' };
      }
      setAnswersMap(initial);
      questionStartMsRef.current = Date.now();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load examination session.');
    } finally {
      setLoading(false);
    }
  }, [attemptId, onNavigate]);

  useEffect(() => {
    loadAttempt();
  }, [loadAttempt]);

  const handleFinalSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setSaveError('');
    try {
      await apiRequest(`/api/cbt/attempts/${attemptId}/submit`, { method: 'POST' });
      onNavigate({ type: 'result', attemptId });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Submission failed. Please retry.');
      setSubmitting(false);
    }
  }, [attemptId, onNavigate, submitting]);

  // Authoritative countdown tick synced to server remaining seconds
  useEffect(() => {
    if (!payload?.attempt || loading) return;
    const interval = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((deadlineMsRef.current - Date.now()) / 1000));
      setRemainingSec(rem);
      if (rem <= 0 && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        handleFinalSubmit();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [payload, loading, handleFinalSubmit]);

  const questions = payload?.questions || [];
  const sections = payload?.sections || [];
  const currentQuestion: CbtQuestion | undefined = questions[currentIndex];

  const persistAnswer = useCallback(
    async (questionId: number, selectedAnswer: string | null, paletteStatus: PaletteStatus, extraSeconds: number) => {
      setSaveState('saving');
      setSaveError('');
      const prevTime = answersMap[questionId]?.time_spent_seconds || 0;
      const nextTime = prevTime + Math.max(0, extraSeconds);

      setAnswersMap((prev) => ({
        ...prev,
        [questionId]: {
          selected_answer: selectedAnswer,
          palette_status: paletteStatus,
          time_spent_seconds: nextTime,
        },
      }));

      try {
        const res = await apiRequest<{ ok: boolean; remaining_seconds: number }>(
          `/api/cbt/attempts/${attemptId}/answer`,
          {
            method: 'PUT',
            body: {
              question_id: questionId,
              selected_answer: selectedAnswer,
              palette_status: paletteStatus,
              time_spent_seconds: nextTime,
            },
          }
        );
        // Re-sync local clock with server remaining seconds on every save
        if (typeof res.remaining_seconds === 'number') {
          deadlineMsRef.current = Date.now() + res.remaining_seconds * 1000;
          setRemainingSec(res.remaining_seconds);
        }
        setSaveState('saved');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Auto-save failed.';
        if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('already submitted')) {
          onNavigate({ type: 'result', attemptId });
          return;
        }
        setSaveState('error');
        setSaveError(msg);
      }
    },
    [answersMap, attemptId, onNavigate]
  );

  const flushCurrentTimeElapsed = () => {
    const elapsed = Math.round((Date.now() - questionStartMsRef.current) / 1000);
    questionStartMsRef.current = Date.now();
    return Math.max(0, Math.min(300, elapsed));
  };

  const goToQuestion = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    if (currentQuestion) {
      const elapsed = flushCurrentTimeElapsed();
      const curState = answersMap[currentQuestion.id];
      if (curState && elapsed > 0) {
        setAnswersMap((prev) => ({
          ...prev,
          [currentQuestion.id]: {
            ...prev[currentQuestion.id],
            time_spent_seconds: (prev[currentQuestion.id]?.time_spent_seconds || 0) + elapsed,
          },
        }));
      }
    }
    const targetQ = questions[nextIdx];
    if (targetQ && answersMap[targetQ.id]?.palette_status === 'not_visited') {
      setAnswersMap((prev) => ({
        ...prev,
        [targetQ.id]: {
          ...(prev[targetQ.id] || { selected_answer: null, time_spent_seconds: 0 }),
          palette_status: 'not_answered',
        },
      }));
    }
    setCurrentIndex(nextIdx);
    setMobilePaletteOpen(false);
    questionStartMsRef.current = Date.now();
  };

  const handleSelectOption = (optionCode: string) => {
    if (!currentQuestion) return;
    const elapsed = flushCurrentTimeElapsed();
    const cur = answersMap[currentQuestion.id];
    const isMarked = cur?.palette_status === 'marked_review' || cur?.palette_status === 'answered_marked';

    let nextValue: string | null = optionCode;
    if (currentQuestion.question_type === 'multi_mcq') {
      const existing = (cur?.selected_answer || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      const toggled = existing.includes(optionCode)
        ? existing.filter((x) => x !== optionCode)
        : [...existing, optionCode].sort();
      nextValue = toggled.length > 0 ? toggled.join(',') : null;
    }

    const nextPalette: PaletteStatus = nextValue
      ? isMarked
        ? 'answered_marked'
        : 'answered'
      : isMarked
      ? 'marked_review'
      : 'not_answered';

    persistAnswer(currentQuestion.id, nextValue, nextPalette, elapsed);
  };

  const handleNumericalChange = (rawVal: string) => {
    if (!currentQuestion) return;
    const trimmed = rawVal.trim();
    const cur = answersMap[currentQuestion.id];
    const isMarked = cur?.palette_status === 'marked_review' || cur?.palette_status === 'answered_marked';
    const nextPalette: PaletteStatus = trimmed
      ? isMarked
        ? 'answered_marked'
        : 'answered'
      : isMarked
      ? 'marked_review'
      : 'not_answered';

    setAnswersMap((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        selected_answer: rawVal,
        palette_status: nextPalette,
        time_spent_seconds: prev[currentQuestion.id]?.time_spent_seconds || 0,
      },
    }));
  };

  const handleNumericalBlur = () => {
    if (!currentQuestion) return;
    const cur = answersMap[currentQuestion.id];
    const val = cur?.selected_answer?.trim() || null;
    const isMarked = cur?.palette_status === 'marked_review' || cur?.palette_status === 'answered_marked';
    const nextPalette: PaletteStatus = val
      ? isMarked
        ? 'answered_marked'
        : 'answered'
      : isMarked
      ? 'marked_review'
      : 'not_answered';
    persistAnswer(currentQuestion.id, val, nextPalette, flushCurrentTimeElapsed());
  };

  const handleClearResponse = () => {
    if (!currentQuestion) return;
    persistAnswer(currentQuestion.id, null, 'not_answered', flushCurrentTimeElapsed());
  };

  const handleMarkForReviewAndNext = async () => {
    if (!currentQuestion) return;
    const cur = answersMap[currentQuestion.id];
    const hasAnswer = Boolean(cur?.selected_answer && cur.selected_answer.trim().length > 0);
    const nextStatus: PaletteStatus = hasAnswer ? 'answered_marked' : 'marked_review';
    await persistAnswer(currentQuestion.id, hasAnswer ? cur!.selected_answer : null, nextStatus, flushCurrentTimeElapsed());
    if (currentIndex < questions.length - 1) {
      goToQuestion(currentIndex + 1);
    }
  };

  const handleSaveAndNext = async () => {
    if (!currentQuestion) return;
    const cur = answersMap[currentQuestion.id];
    const hasAnswer = Boolean(cur?.selected_answer && cur.selected_answer.trim().length > 0);
    const nextStatus: PaletteStatus = hasAnswer ? 'answered' : 'not_answered';
    await persistAnswer(currentQuestion.id, hasAnswer ? cur!.selected_answer : null, nextStatus, flushCurrentTimeElapsed());
    if (currentIndex < questions.length - 1) {
      goToQuestion(currentIndex + 1);
    }
  };

  const summaryCounts = useMemo(() => {
    const counts: Record<PaletteStatus, number> = {
      not_visited: 0,
      not_answered: 0,
      answered: 0,
      marked_review: 0,
      answered_marked: 0,
    };
    for (const q of questions) {
      const st = answersMap[q.id]?.palette_status || 'not_visited';
      counts[st] += 1;
    }
    return counts;
  }, [questions, answersMap]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2 max-w-sm w-full">
          <p className="font-display font-bold text-slate-900">Preparing CBT Examination Room</p>
          <p className="text-xs text-slate-500">Syncing server timer and question sheet...</p>
        </div>
      </div>
    );
  }

  if (loadError || !payload?.test || !currentQuestion) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4 max-w-md">
          <h1 className="font-display text-lg font-bold text-slate-900">Unable to Open Exam Session</h1>
          <p className="text-sm text-red-700">{loadError || 'No questions found in this test.'}</p>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'test-series' })}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg cursor-pointer"
          >
            Back to Test Series
          </button>
        </div>
      </div>
    );
  }

  const curAnswer = answersMap[currentQuestion.id];
  const selectedCodes = (curAnswer?.selected_answer || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const optionList =
    currentQuestion.question_type === 'true_false'
      ? [
          { code: 'TRUE', text: locale === 'hi' ? 'सत्य (True)' : 'True' },
          { code: 'FALSE', text: locale === 'hi' ? 'असत्य (False)' : 'False' },
        ]
      : [
          { code: 'A', text: pickLocale(locale, currentQuestion.option_a_en, currentQuestion.option_a_hi) },
          { code: 'B', text: pickLocale(locale, currentQuestion.option_b_en, currentQuestion.option_b_hi) },
          { code: 'C', text: pickLocale(locale, currentQuestion.option_c_en, currentQuestion.option_c_hi) },
          { code: 'D', text: pickLocale(locale, currentQuestion.option_d_en, currentQuestion.option_d_hi) },
        ].filter((o) => o.text.trim().length > 0);

  const paletteStyle = (st: PaletteStatus, active: boolean) => {
    const ring = active ? 'ring-2 ring-slate-900 ring-offset-1' : '';
    switch (st) {
      case 'answered':
        return `bg-emerald-600 text-white border-emerald-700 ${ring}`;
      case 'not_answered':
        return `bg-red-50 text-red-800 border-red-300 ${ring}`;
      case 'marked_review':
        return `bg-purple-600 text-white border-purple-700 ${ring}`;
      case 'answered_marked':
        return `bg-indigo-700 text-white border-indigo-900 ${ring}`;
      default:
        return `bg-slate-100 text-slate-700 border-slate-300 ${ring}`;
    }
  };

  const timerUrgent = remainingSec <= 120;

  const renderPaletteContent = () => (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-slate-200 bg-slate-50">
        <p className="text-xs font-semibold text-slate-900">{user.name}</p>
        <p className="text-xs text-slate-500 mt-0.5">
          {locale === 'hi' ? 'प्रश्न पैलेट (5 स्थिति)' : 'Question Navigation Palette'}
        </p>
      </div>

      {/* Explicit 5-State Legend (No Color-Only Reliance) */}
      <div className="p-4 border-b border-slate-200 grid grid-cols-2 gap-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded bg-emerald-600 text-white font-mono-num font-bold flex items-center justify-center shrink-0">
            {summaryCounts.answered}
          </span>
          <span className="text-slate-700 leading-tight">Answered</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded bg-red-50 border border-red-300 text-red-800 font-mono-num font-bold flex items-center justify-center shrink-0">
            {summaryCounts.not_answered}
          </span>
          <span className="text-slate-700 leading-tight">Not Answered</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded bg-slate-100 border border-slate-300 text-slate-700 font-mono-num font-bold flex items-center justify-center shrink-0">
            {summaryCounts.not_visited}
          </span>
          <span className="text-slate-700 leading-tight">Not Visited</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded bg-purple-600 text-white font-mono-num font-bold flex items-center justify-center shrink-0">
            {summaryCounts.marked_review}
          </span>
          <span className="text-slate-700 leading-tight">Marked Review</span>
        </div>
        <div className="col-span-2 flex items-center gap-2">
          <span className="w-6 h-6 rounded bg-indigo-700 text-white font-mono-num font-bold flex items-center justify-center shrink-0">
            {summaryCounts.answered_marked}
          </span>
          <span className="text-slate-700 leading-tight">Answered &amp; Marked for Review</span>
        </div>
      </div>

      {/* Numbered Question Grid */}
      <div className="p-4 flex-1 overflow-y-auto">
        <div className="grid grid-cols-5 gap-2">
          {questions.map((q, idx) => {
            const st = answersMap[q.id]?.palette_status || 'not_visited';
            return (
              <button
                key={q.id}
                type="button"
                aria-label={`Question ${idx + 1} (${st.replace('_', ' ')})`}
                onClick={() => goToQuestion(idx)}
                className={`h-10 rounded-lg border font-mono-num text-sm font-semibold relative transition-all cursor-pointer ${paletteStyle(
                  st,
                  idx === currentIndex
                )}`}
              >
                {idx + 1}
                {st === 'answered_marked' && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border border-white"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 border-t border-slate-200 bg-slate-50">
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          {locale === 'hi' ? 'परीक्षा सबमिट करें' : 'Submit Examination'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900">
      {/* Zero-Ad Distraction-Free CBT Header */}
      <header className="sticky top-0 z-30 bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-400 truncate">
              TaiyariDesk CBT · {payload.test.total_marks} Marks
            </p>
            <h1 className="font-display text-sm sm:text-base font-bold truncate">
              {pickLocale(locale, payload.test.title_en, payload.test.title_hi)}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {/* Instant Bilingual Switch Mid-Exam */}
            <div
              role="group"
              aria-label="Exam question language"
              className="inline-flex items-center bg-slate-800 rounded-lg p-0.5 text-xs"
            >
              <Globe className="w-3.5 h-3.5 text-slate-400 mx-1.5 hidden sm:block" />
              <button
                type="button"
                onClick={() => onChangeLocale('en')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  locale === 'en' ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => onChangeLocale('hi')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  locale === 'hi' ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
                }`}
              >
                हिन्दी
              </button>
            </div>

            {/* Server-Synced Countdown Timer */}
            <div
              aria-live="polite"
              className={`px-3 py-1.5 rounded-lg font-mono-num text-sm sm:text-base font-bold inline-flex items-center gap-1.5 border ${
                timerUrgent
                  ? 'bg-red-950 border-red-500 text-red-200'
                  : 'bg-slate-800 border-slate-700 text-white'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{formatTimer(remainingSec)}</span>
            </div>

            <button
              type="button"
              onClick={() => setMobilePaletteOpen(true)}
              aria-label="Open question palette"
              className="lg:hidden p-2 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              <Grid3X3 className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {locale === 'hi' ? 'सबमिट' : 'Submit'}
            </button>
          </div>
        </div>
      </header>

      {/* Section Navigation Bar */}
      {sections.length > 0 && (
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto">
          {sections.map((sec) => {
            const firstIdx = questions.findIndex((q) => q.section_id === sec.id);
            const active = currentQuestion.section_id === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => firstIdx >= 0 && goToQuestion(firstIdx)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {pickLocale(locale, sec.name_en, sec.name_hi)}
              </button>
            );
          })}
          <div className="ml-auto text-xs text-slate-500 whitespace-nowrap flex items-center gap-2 pl-4">
            {saveState === 'saving' && <span>Saving response...</span>}
            {saveState === 'saved' && (
              <span className="text-emerald-700 inline-flex items-center gap-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> Auto-saved
              </span>
            )}
            {saveState === 'error' && (
              <button
                type="button"
                onClick={() =>
                  persistAnswer(
                    currentQuestion.id,
                    curAnswer?.selected_answer ?? null,
                    curAnswer?.palette_status || 'not_answered',
                    0
                  )
                }
                className="text-red-700 font-semibold inline-flex items-center gap-1 underline cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry Save
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Split CBT Workspace */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12">
        {/* Left/Center Question Canvas */}
        <main className="lg:col-span-9 p-4 sm:p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            {saveError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {saveError}
              </div>
            )}

            {/* Question Header Strip */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <span className="font-mono-num text-sm font-bold text-slate-900">
                    {locale === 'hi' ? `प्रश्न ${currentIndex + 1}` : `Question ${currentIndex + 1}`} / {questions.length}
                  </span>
                  <span aria-hidden="true" className="mx-2 text-slate-300">·</span>
                  <span className="text-xs font-medium text-slate-600">
                    {pickLocale(locale, currentQuestion.subject_name_en, currentQuestion.subject_name_hi)}
                  </span>
                  <span aria-hidden="true" className="mx-2 text-slate-300">·</span>
                  <span className="text-xs text-slate-500 capitalize">
                    {currentQuestion.question_type.replace('_', ' ')}
                  </span>
                </div>

                <div className="text-xs font-mono-num font-semibold text-slate-700">
                  <span className="text-emerald-700">+{currentQuestion.marks}</span>
                  <span aria-hidden="true" className="mx-1.5 text-slate-300">/</span>
                  <span className="text-red-700">
                    -{payload.test.negative_marking ? currentQuestion.negative_marks : 0}
                  </span>
                </div>
              </div>

              {/* Optional Passage Context */}
              {(currentQuestion.passage_en || currentQuestion.passage_hi) && (
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  <p className="text-xs font-semibold text-slate-500 mb-1.5">
                    {locale === 'hi' ? 'गद्यांश / संदर्भ' : 'Passage / Context'}
                  </p>
                  {pickLocale(locale, currentQuestion.passage_en, currentQuestion.passage_hi)}
                </div>
              )}

              {/* Question Prompt */}
              <div className="text-base sm:text-lg font-medium text-slate-900 leading-relaxed whitespace-pre-line">
                {pickLocale(locale, currentQuestion.question_en, currentQuestion.question_hi)}
              </div>

              {currentQuestion.question_image_url && (
                <img
                  src={currentQuestion.question_image_url}
                  alt="Question diagram"
                  className="max-h-72 rounded-lg border border-slate-200 object-contain"
                />
              )}

              {/* Answer Input Control (Supports all 7 question types) */}
              {currentQuestion.question_type === 'numerical' ? (
                <div className="max-w-sm space-y-2 pt-2">
                  <label htmlFor="cbt-numerical-input" className="block text-xs font-semibold text-slate-700">
                    {locale === 'hi' ? 'अपना संख्यात्मक उत्तर दर्ज करें' : 'Enter Numerical Answer'}
                  </label>
                  <input
                    id="cbt-numerical-input"
                    type="text"
                    inputMode="decimal"
                    value={curAnswer?.selected_answer || ''}
                    onChange={(e) => handleNumericalChange(e.target.value)}
                    onBlur={handleNumericalBlur}
                    placeholder={locale === 'hi' ? 'उदा. 42 या 12.5' : 'e.g. 42 or 12.5'}
                    className="w-full px-4 py-3 text-base font-mono-num border border-slate-300 rounded-lg focus:border-blue-700"
                  />
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  {currentQuestion.question_type === 'multi_mcq' && (
                    <p className="text-xs font-medium text-blue-700">
                      {locale === 'hi'
                        ? 'एक से अधिक सही विकल्प चुनें (Multiple Correct MCQ)'
                        : 'Select all correct options (Multiple Correct MCQ)'}
                    </p>
                  )}
                  {optionList.map((opt) => {
                    const isSelected = selectedCodes.includes(opt.code);
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        role={currentQuestion.question_type === 'multi_mcq' ? 'checkbox' : 'radio'}
                        aria-checked={isSelected}
                        onClick={() => handleSelectOption(opt.code)}
                        className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 border-blue-700 text-slate-900'
                            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg font-mono-num text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                            isSelected ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {opt.code}
                        </span>
                        <span className="text-sm sm:text-base leading-relaxed">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Bottom CBT Action Controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => goToQuestion(currentIndex - 1)}
                className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                {locale === 'hi' ? 'पिछला' : 'Previous'}
              </button>

              <button
                type="button"
                onClick={handleClearResponse}
                className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-4 h-4" />
                {locale === 'hi' ? 'उत्तर हटाएं' : 'Clear Response'}
              </button>

              <button
                type="button"
                onClick={handleMarkForReviewAndNext}
                className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-purple-800 bg-purple-50 border border-purple-200 rounded-lg hover:bg-purple-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Bookmark className="w-4 h-4" />
                {locale === 'hi' ? 'समीक्षा के लिए चिह्नित करें' : 'Mark for Review & Next'}
              </button>
            </div>

            <button
              type="button"
              onClick={handleSaveAndNext}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="px-5 py-2 text-xs sm:text-sm font-semibold text-white rounded-lg hover:opacity-95 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {currentIndex === questions.length - 1
                ? locale === 'hi'
                  ? 'सहेजें'
                  : 'Save Response'
                : locale === 'hi'
                ? 'सहेजें और अगला'
                : 'Save & Next'}
              {currentIndex < questions.length - 1 && <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </main>

        {/* Right Desktop Question Navigation Palette */}
        <aside className="hidden lg:block lg:col-span-3 bg-white border-l border-slate-200 min-h-[calc(100vh-7rem)]">
          {renderPaletteContent()}
        </aside>
      </div>

      {/* Mobile Question Palette Drawer */}
      {mobilePaletteOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-950/60 flex justify-end">
          <div className="bg-white w-80 max-w-full h-full flex flex-col">
            <div className="p-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">Question Palette</span>
              <button
                type="button"
                aria-label="Close palette"
                onClick={() => setMobilePaletteOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderPaletteContent()}</div>
          </div>
        </div>
      )}

      {/* Submission Confirmation Modal */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Examination Submission"
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {locale === 'hi' ? 'क्या आप परीक्षा सबमिट करना चाहते हैं?' : 'Submit Your Examination?'}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {locale === 'hi'
                    ? 'सबमिट करने के बाद आप उत्तर नहीं बदल पाएंगे। सर्वर तुरंत आपका परिणाम तैयार करेगा।'
                    : 'Once submitted, you cannot change responses. Your score, rank, and solutions will be generated immediately.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
              <div>
                <span className="text-slate-500 block">Answered</span>
                <span className="font-mono-num text-base font-bold text-emerald-700">
                  {summaryCounts.answered + summaryCounts.answered_marked}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Not Answered</span>
                <span className="font-mono-num text-base font-bold text-red-700">{summaryCounts.not_answered}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Marked for Review</span>
                <span className="font-mono-num text-base font-bold text-purple-700">
                  {summaryCounts.marked_review + summaryCounts.answered_marked}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Not Visited</span>
                <span className="font-mono-num text-base font-bold text-slate-700">{summaryCounts.not_visited}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {locale === 'hi' ? 'परीक्षा पर लौटें' : 'Return to Exam'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {submitting
                  ? locale === 'hi'
                    ? 'सबमिट हो रहा है...'
                    : 'Submitting...'
                  : locale === 'hi'
                  ? 'अंतिम सबमिट करें'
                  : 'Confirm Final Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
