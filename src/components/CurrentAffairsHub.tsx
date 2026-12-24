import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Flame,
  Loader2,
  Newspaper,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { AuthUser, Locale } from '../types';
import type { AppView } from './Navbar';
import { ShareCardModal, type ShareCardData } from './ShareCardModal';

interface CurrentAffairsArticleItem {
  id: number;
  slug: string;
  publish_date: string;
  category: string;
  title_en: string;
  title_hi: string;
  summary_en: string;
  summary_hi: string;
  source_label: string;
  image_url: string;
  importance: string;
  exam_tags: string;
  quiz_count: number;
  my_attempt?: { score: number; total: number; completed_at: string } | null;
}

interface CurrentAffairsDetailPayload {
  article: CurrentAffairsArticleItem & { body_en: string; body_hi: string };
  quizQuestions: Array<{
    index: number;
    question_en: string;
    question_hi: string;
    option_a_en: string;
    option_a_hi: string;
    option_b_en: string;
    option_b_hi: string;
    option_c_en: string;
    option_c_hi: string;
    option_d_en: string;
    option_d_hi: string;
  }>;
  latestAttempt: { score: number; total: number; completed_at: string } | null;
}

interface QuizResultPayload {
  score: number;
  total: number;
  accuracy: number;
  solutions: Array<{
    index: number;
    selected: string;
    correct: string;
    isCorrect: boolean;
    explanation_en: string;
    explanation_hi: string;
  }>;
}

interface AiGeneratedQuestion {
  question_en: string;
  question_hi: string;
  option_a_en: string;
  option_a_hi: string;
  option_b_en: string;
  option_b_hi: string;
  option_c_en: string;
  option_c_hi: string;
  option_d_en: string;
  option_d_hi: string;
  correct_answer: 'A' | 'B' | 'C' | 'D';
  explanation_en: string;
  explanation_hi: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
}

interface CurrentAffairsHubProps {
  locale: Locale;
  user: AuthUser | null;
  embedded?: boolean;
  onNavigate?: (view: AppView) => void;
  onQuizCompleted?: () => void;
}

const CATEGORY_LABELS: Record<string, { en: string; hi: string }> = {
  all: { en: 'All Topics', hi: 'सभी विषय' },
  national: { en: 'National', hi: 'राष्ट्रीय' },
  economy: { en: 'Economy & RBI', hi: 'अर्थव्यवस्था' },
  science: { en: 'Science & Tech', hi: 'विज्ञान व तकनीक' },
  state: { en: 'State Affairs', hi: 'राज्य विशेष' },
  infrastructure: { en: 'Railways & Infra', hi: 'रेलवे व अवसंरचना' },
  sports: { en: 'Sports & Awards', hi: 'खेल व पुरस्कार' },
  international: { en: 'International', hi: 'अंतरराष्ट्रीय' },
};

export function CurrentAffairsHub({
  locale,
  user,
  embedded = false,
  onNavigate,
  onQuizCompleted,
}: CurrentAffairsHubProps) {
  const [articles, setArticles] = useState<CurrentAffairsArticleItem[]>([]);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [detail, setDetail] = useState<CurrentAffairsDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [quizResult, setQuizResult] = useState<QuizResultPayload | null>(null);
  const [quizError, setQuizError] = useState('');

  // AI Daily Quiz Generator state
  const [aiTopic, setAiTopic] = useState('');
  const [aiCategory, setAiCategory] = useState('national');
  const [aiDifficulty, setAiDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [aiCount, setAiCount] = useState<number>(3);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiQuestions, setAiQuestions] = useState<AiGeneratedQuestion[]>([]);
  const [aiActiveTopic, setAiActiveTopic] = useState('');
  const [aiPicks, setAiPicks] = useState<Record<number, 'A' | 'B' | 'C' | 'D'>>({});
  const [aiStreakLogged, setAiStreakLogged] = useState(false);
  const [shareCardData, setShareCardData] = useState<ShareCardData | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ category, q: query.trim() });
      const res = await apiRequest<{ articles: CurrentAffairsArticleItem[] }>(
        `/api/public/current-affairs?${params.toString()}`
      );
      setArticles(res.articles || []);
    } catch {
      setArticles([]);
    } finally {
      setLoading(false);
    }
  }, [category, query]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openArticle = async (slug: string) => {
    setSelectedSlug(slug);
    setDetailLoading(true);
    setQuizResult(null);
    setQuizError('');
    setAnswers({});
    try {
      const res = await apiRequest<CurrentAffairsDetailPayload>(`/api/public/current-affairs/${encodeURIComponent(slug)}`);
      setDetail(res);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!detail) return;
    if (!user) {
      onNavigate?.({ type: 'auth', mode: 'login' });
      return;
    }
    setSubmitting(true);
    setQuizError('');
    try {
      const res = await apiRequest<QuizResultPayload>(
        `/api/student/current-affairs/${detail.article.id}/quiz-submit`,
        { method: 'POST', body: { answers } }
      );
      setQuizResult(res);
      onQuizCompleted?.();
      loadList();
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : 'Unable to submit quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateAiQuiz = async (opts?: { articleId?: number; topicOverride?: string; categoryOverride?: string }) => {
    if (!user) {
      onNavigate?.({ type: 'auth', mode: 'login' });
      return;
    }
    const effectiveTopic = (opts?.topicOverride ?? aiTopic).trim();
    const effectiveCategory = opts?.categoryOverride ?? (category !== 'all' ? category : aiCategory);
    if (!opts?.articleId && effectiveTopic.length < 3) {
      setAiError(
        locale === 'hi'
          ? 'कृपया कम से कम 3 अक्षरों का करेंट अफेयर्स विषय दर्ज करें।'
          : 'Please enter a current affairs topic (at least 3 characters).'
      );
      return;
    }

    setAiLoading(true);
    setAiError('');
    setAiQuestions([]);
    setAiPicks({});
    setAiStreakLogged(false);

    try {
      const res = await apiRequest<{
        topic: string;
        questions: AiGeneratedQuestion[];
      }>('/api/student/current-affairs/ai-quiz-generate', {
        method: 'POST',
        body: {
          article_id: opts?.articleId || undefined,
          topic: opts?.articleId ? undefined : effectiveTopic,
          category: effectiveCategory,
          difficulty: aiDifficulty,
          count: aiCount,
        },
      });
      setAiQuestions(res.questions || []);
      setAiActiveTopic(res.topic || effectiveTopic);
      if (!res.questions || res.questions.length === 0) {
        setAiError(
          locale === 'hi'
            ? 'इस समय प्रश्न तैयार नहीं हो सके। कृपया पुनः प्रयास करें।'
            : 'No questions were returned. Please try again with a slightly different topic.'
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI quiz questions.');
    } finally {
      setAiLoading(false);
    }
  };

  const handlePickAiOption = async (qIndex: number, choice: 'A' | 'B' | 'C' | 'D') => {
    if (aiPicks[qIndex] !== undefined) return;
    const nextPicks = { ...aiPicks, [qIndex]: choice };
    setAiPicks(nextPicks);

    if (
      user &&
      !aiStreakLogged &&
      aiQuestions.length > 0 &&
      Object.keys(nextPicks).length === aiQuestions.length
    ) {
      setAiStreakLogged(true);
      try {
        await apiRequest('/api/student/current-affairs/ai-quiz-complete', {
          method: 'POST',
          body: { questionCount: aiQuestions.length },
        });
        onQuizCompleted?.();
      } catch {
        // Non-blocking streak log
      }
    }
  };

  const clearAiQuiz = () => {
    setAiQuestions([]);
    setAiPicks({});
    setAiError('');
    setAiActiveTopic('');
    setAiStreakLogged(false);
  };

  const aiAnsweredCount = Object.keys(aiPicks).length;
  const aiCorrectCount = aiQuestions.reduce(
    (acc, q, idx) => (aiPicks[idx] === q.correct_answer ? acc + 1 : acc),
    0
  );

  const renderAiQuestionsList = () => (
    <div className="space-y-4">
      {aiQuestions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="min-w-0">
            <p className="text-xs font-mono uppercase tracking-wide text-blue-700 font-semibold no-justify">
              {locale === 'hi' ? 'AI अभ्यास सेट' : 'AI Practice Set'} · {aiDifficulty}
            </p>
            <p className="text-sm font-bold text-slate-900 truncate no-justify">{aiActiveTopic}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono tabular-nums font-bold text-slate-800 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md">
              {aiAnsweredCount}/{aiQuestions.length} ·{' '}
              <span className="text-emerald-700">{aiCorrectCount}✓</span>
            </span>
            <button
              type="button"
              onClick={clearAiQuiz}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {locale === 'hi' ? 'हटाएँ' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {aiStreakLogged && aiAnsweredCount === aiQuestions.length && aiQuestions.length > 0 && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs font-semibold text-emerald-900">
          <Flame className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            {locale === 'hi'
              ? `अभ्यास पूर्ण! स्कोर: ${aiCorrectCount}/${aiQuestions.length} — आपकी स्टडी स्ट्रीक और दैनिक लक्ष्य अपडेट हो गए।`
              : `Practice complete! Score: ${aiCorrectCount}/${aiQuestions.length} — recorded toward your daily study streak.`}
          </span>
        </div>
      )}

      {aiQuestions.map((q, idx) => {
        const picked = aiPicks[idx];
        const revealed = picked !== undefined;
        const isCorrect = picked === q.correct_answer;
        const opts: Array<['A' | 'B' | 'C' | 'D', string, string]> = [
          ['A', q.option_a_en, q.option_a_hi],
          ['B', q.option_b_en, q.option_b_hi],
          ['C', q.option_c_en, q.option_c_hi],
          ['D', q.option_d_en, q.option_d_hi],
        ];
        return (
          <article key={`${idx}-${q.question_en.slice(0, 16)}`} className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                <span>Q{idx + 1} · {q.difficulty}</span>
                {revealed && (
                  <span className={isCorrect ? 'text-emerald-700 font-bold' : 'text-red-700 font-bold'}>
                    {isCorrect ? (locale === 'hi' ? 'सही उत्तर' : 'Correct') : `${locale === 'hi' ? 'गलत · सही:' : 'Wrong · Answer:'} ${q.correct_answer}`}
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-slate-900 no-justify">
                {pickLocale(locale, q.question_en, q.question_hi)}
              </p>
              <p className="text-xs text-slate-500 no-justify">
                {locale === 'hi' ? q.question_en : q.question_hi}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {opts.map(([key, enText, hiText]) => {
                const isRight = key === q.correct_answer;
                const isChosen = picked === key;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={revealed}
                    onClick={() => handlePickAiOption(idx, key)}
                    className={`text-left px-3 py-2 text-xs rounded-lg border transition-colors ${
                      revealed
                        ? isRight
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold'
                          : isChosen
                          ? 'bg-red-50 border-red-400 text-red-900'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-blue-50/60 hover:border-blue-400 cursor-pointer'
                    }`}
                  >
                    <span className="font-mono font-bold mr-1.5">{key}.</span>
                    <span>{pickLocale(locale, enText, hiText)}</span>
                  </button>
                );
              })}
            </div>

            {revealed && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-slate-800 space-y-1">
                  <p className="font-semibold text-blue-900 flex items-center gap-1.5">
                    {isCorrect ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    )}
                    English Explanation ({q.correct_answer})
                  </p>
                  <p className="leading-relaxed no-justify">{q.explanation_en}</p>
                </div>
                <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-slate-800 space-y-1">
                  <p className="font-semibold text-amber-900">हिन्दी व्याख्या ({q.correct_answer})</p>
                  <p className="leading-relaxed no-justify">{q.explanation_hi}</p>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );

  return (
    <div className={embedded ? 'space-y-5' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6'}>
      {!embedded && (
        <header className="rounded-2xl overflow-hidden shadow-sm">
          <div className="rgb-accent-bar" aria-hidden="true" />
          <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-emerald-800 text-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-blue-100 no-justify">
                <Newspaper className="w-3.5 h-3.5" />
                {locale === 'hi' ? 'दैनिक करेंट अफेयर्स और क्विज़' : 'Daily Current Affairs & Quiz'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
                {locale === 'hi' ? 'रोज़ाना 5 मिनट में परीक्षा-उपयोगी करेंट अफेयर्स' : 'Daily exam-focused briefs with linked practice quizzes'}
              </h1>
              <p className="text-sm text-blue-100/90 no-justify">
                {locale === 'hi'
                  ? 'द्विभाषी मुख्य बिंदु पढ़ें और तुरंत MCQ क्विज़ हल करके अपनी स्टडी स्ट्रीक बढ़ाएँ।'
                  : 'Read crisp bilingual takeaways and solve the linked MCQ quiz to extend your daily study streak.'}
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur-xs border border-white/20 rounded-xl px-4 py-3 text-right">
              <p className="font-mono text-xs text-blue-100">{locale === 'hi' ? 'उपलब्ध ब्रीफ' : 'Published Briefs'}</p>
              <p className="font-mono tabular-nums text-2xl font-bold">{articles.length}</p>
            </div>
          </div>
        </header>
      )}

      {selectedSlug && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setSelectedSlug(null);
              setDetail(null);
              clearAiQuiz();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {locale === 'hi' ? 'सभी ब्रीफ पर वापस जाएँ' : 'Back to Daily Briefs'}
          </button>

          {detailLoading || !detail ? (
            <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
          ) : (
            <div className="space-y-6">
              {detail.article.image_url && (
                <img
                  src={detail.article.image_url}
                  alt={pickLocale(locale, detail.article.title_en, detail.article.title_hi)}
                  className="w-full max-h-64 object-cover rounded-xl border border-slate-200"
                />
              )}
              <div className="space-y-2 border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {detail.article.publish_date}
                    </span>
                    <span className="uppercase font-semibold text-blue-700">{detail.article.category}</span>
                    {detail.article.source_label && <span>· {detail.article.source_label}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setShareCardData({
                        kind: 'brief',
                        title: detail.article.title_en,
                        subtitle: detail.article.summary_en,
                        primaryLabel: detail.article.category.toUpperCase(),
                        primaryStat: `${detail.quizQuestions.length} Qs`,
                        stats: [
                          { label: 'Date', value: detail.article.publish_date },
                          { label: 'Source', value: (detail.article.source_label || 'TaiyariDesk').slice(0, 14) },
                          { label: 'Quiz', value: `${detail.quizQuestions.length} MCQs` },
                        ],
                        shareText: `${detail.article.title_en} (${detail.article.publish_date}) — Read bilingual brief & take quiz on TaiyariDesk:`,
                        shareUrl: `${window.location.origin}/current-affairs`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    {locale === 'hi' ? 'शेयर कार्ड' : 'Share Brief'}
                  </button>
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  {pickLocale(locale, detail.article.title_en, detail.article.title_hi)}
                </h2>
                <p className="text-sm font-medium text-slate-600 no-justify">
                  {pickLocale(locale, detail.article.summary_en, detail.article.summary_hi)}
                </p>
              </div>

              <div className="text-sm text-slate-800 whitespace-pre-line leading-relaxed no-justify">
                {pickLocale(locale, detail.article.body_en, detail.article.body_hi)}
              </div>

              {detail.quizQuestions.length > 0 && (
                <div className="border-t border-slate-200 pt-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900 inline-flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-600" />
                      {locale === 'hi' ? 'लिंक्ड प्रैक्टिस क्विज़' : 'Linked Practice Quiz'} ({detail.quizQuestions.length})
                    </h3>
                    {detail.latestAttempt && !quizResult && (
                      <span className="text-xs font-mono text-emerald-700 font-semibold">
                        {locale === 'hi' ? 'पिछला स्कोर' : 'Last score'}: {detail.latestAttempt.score}/{detail.latestAttempt.total}
                      </span>
                    )}
                  </div>

                  {quizResult && (
                    <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5">
                          <Flame className="w-4 h-4 text-amber-600" />
                          {locale === 'hi'
                            ? `क्विज़ पूर्ण! स्कोर: ${quizResult.score}/${quizResult.total} (${quizResult.accuracy}%)`
                            : `Quiz complete! Score: ${quizResult.score}/${quizResult.total} (${quizResult.accuracy}%)`}
                        </p>
                        <p className="text-xs text-emerald-800 mt-0.5">
                          {locale === 'hi' ? 'आज की स्टडी स्ट्रीक और लक्ष्य अपडेट किए गए।' : 'Your daily study streak and goal progress have been updated.'}
                        </p>
                      </div>
                    </div>
                  )}

                  {quizError && <p className="text-xs text-red-600 font-medium">{quizError}</p>}

                  <div className="space-y-4">
                    {detail.quizQuestions.map((q) => {
                      const sol = quizResult?.solutions.find((s) => s.index === q.index);
                      const opts: Array<['A' | 'B' | 'C' | 'D', string]> = [
                        ['A', pickLocale(locale, q.option_a_en, q.option_a_hi)],
                        ['B', pickLocale(locale, q.option_b_en, q.option_b_hi)],
                        ['C', pickLocale(locale, q.option_c_en, q.option_c_hi)],
                        ['D', pickLocale(locale, q.option_d_en, q.option_d_hi)],
                      ];
                      return (
                        <div key={q.index} className="border border-slate-200 rounded-xl p-4 space-y-3">
                          <p className="text-sm font-semibold text-slate-900 no-justify">
                            Q{q.index + 1}. {pickLocale(locale, q.question_en, q.question_hi)}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {opts.map(([key, text]) => {
                              const picked = answers[String(q.index)] === key;
                              const isRight = sol?.correct === key;
                              const isWrongPick = sol && picked && !sol.isCorrect;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  disabled={Boolean(quizResult)}
                                  onClick={() => setAnswers((prev) => ({ ...prev, [String(q.index)]: key }))}
                                  className={`text-left px-3 py-2 text-xs rounded-lg border transition-colors cursor-pointer ${
                                    isRight
                                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900 font-semibold'
                                      : isWrongPick
                                      ? 'bg-red-50 border-red-400 text-red-900'
                                      : picked
                                      ? 'bg-blue-50 border-blue-600 text-blue-900 font-semibold'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <span className="font-mono font-bold mr-1.5">{key}.</span>
                                  {text}
                                </button>
                              );
                            })}
                          </div>
                          {sol && (
                            <div
                              className={`text-xs p-2.5 rounded-lg flex items-start gap-2 ${
                                sol.isCorrect ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'
                              }`}
                            >
                              {sol.isCorrect ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                              ) : (
                                <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                              )}
                              <span>
                                <strong>{sol.correct}:</strong> {pickLocale(locale, sol.explanation_en, sol.explanation_hi)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!quizResult && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSubmitQuiz}
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                      className="px-5 py-2.5 text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-60 cursor-pointer"
                    >
                      {!user
                        ? locale === 'hi'
                          ? 'क्विज़ सबमिट करने के लिए साइन इन करें'
                          : 'Sign In to Submit Quiz'
                        : submitting
                        ? locale === 'hi'
                          ? 'जाँचा जा रहा है...'
                          : 'Grading...'
                        : locale === 'hi'
                        ? 'क्विज़ सबमिट करें और स्ट्रीक बढ़ाएँ'
                        : 'Submit Quiz & Update Streak'}
                    </button>
                  )}
                </div>
              )}

              {/* Contextual AI Practice Question Generator grounded in this article */}
              <div className="border-t border-slate-200 pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-blue-700" />
                      {locale === 'hi'
                        ? 'इस ब्रीफ पर अतिरिक्त AI प्रश्न बनाएँ'
                        : 'Generate Extra AI Practice Questions'}
                    </h3>
                    <p className="text-xs text-slate-500 no-justify">
                      {locale === 'hi'
                        ? 'उत्तर चुनते ही हिन्दी और अंग्रेज़ी दोनों में तुरंत व्याख्या देखें।'
                        : 'Pick any option for instant Hindi & English explanations.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() =>
                      handleGenerateAiQuiz({
                        articleId: detail.article.id,
                        topicOverride: detail.article.title_en,
                        categoryOverride: detail.article.category,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                  >
                    {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {!user
                      ? locale === 'hi'
                        ? 'AI प्रश्न के लिए साइन इन करें'
                        : 'Sign In to Generate'
                      : aiLoading
                      ? locale === 'hi'
                        ? 'तैयार हो रहे हैं...'
                        : 'Generating...'
                      : locale === 'hi'
                      ? `${aiCount} AI प्रश्न बनाएँ`
                      : `Generate ${aiCount} AI Qs`}
                  </button>
                </div>

                {aiError && <p className="text-xs text-red-700 font-medium">{aiError}</p>}
                {aiQuestions.length > 0 && renderAiQuestionsList()}
              </div>
            </div>
          )}
        </section>
      )}

      {!selectedSlug && (
        <div className="space-y-5">
          {/* AI-Powered Daily Current Affairs Quiz Generator */}
          <section className="bg-white border border-blue-200/80 rounded-2xl overflow-hidden shadow-xs">
            <div className="h-1 w-full bg-gradient-to-r from-blue-600 via-emerald-500 to-blue-700" aria-hidden="true" />
            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-blue-700 shrink-0" />
                    {locale === 'hi'
                      ? 'AI करेंट अफेयर्स क्विज़ जनरेटर (हिन्दी व अंग्रेज़ी व्याख्या)'
                      : 'AI Daily Current Affairs Quiz Generator'}
                  </h2>
                  <p className="text-xs text-slate-600 no-justify">
                    {locale === 'hi'
                      ? 'किसी भी विषय पर तुरंत MCQ बनाएँ — उत्तर चुनते ही हिन्दी और अंग्रेज़ी व्याख्या सामने आ जाएगी।'
                      : 'Enter any daily news topic to generate bilingual MCQs with instant Hindi & English explanations.'}
                  </p>
                </div>
                {aiQuestions.length > 0 && (
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => handleGenerateAiQuiz()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {locale === 'hi' ? 'नया सेट' : 'New Set'}
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleGenerateAiQuiz();
                }}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
              >
                <input
                  type="text"
                  aria-label="AI quiz current affairs topic"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder={
                    locale === 'hi'
                      ? 'विषय लिखें (जैसे: RBI रेपो रेट, ISRO मिशन, झारखंड योजना)...'
                      : 'Topic (e.g. RBI repo rate, ISRO mission, Budget 2026)...'
                  }
                  className="sm:col-span-5 px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                />
                <select
                  aria-label="AI quiz category"
                  value={aiCategory}
                  onChange={(e) => setAiCategory(e.target.value)}
                  className="sm:col-span-2 px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {Object.keys(CATEGORY_LABELS)
                    .filter((k) => k !== 'all')
                    .map((k) => (
                      <option key={k} value={k}>
                        {pickLocale(locale, CATEGORY_LABELS[k].en, CATEGORY_LABELS[k].hi)}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="AI quiz difficulty"
                  value={aiDifficulty}
                  onChange={(e) => setAiDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                  className="sm:col-span-1 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
                <select
                  aria-label="AI quiz question count"
                  value={aiCount}
                  onChange={(e) => setAiCount(Number(e.target.value))}
                  className="sm:col-span-1 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                >
                  <option value={3}>3 Qs</option>
                  <option value={5}>5 Qs</option>
                </select>
                <button
                  type="submit"
                  disabled={aiLoading}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-lg hover:opacity-95 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {!user
                    ? locale === 'hi'
                      ? 'साइन इन करें'
                      : 'Sign In to Generate'
                    : aiLoading
                    ? locale === 'hi'
                      ? 'बनाया जा रहा है...'
                      : 'Generating...'
                    : locale === 'hi'
                    ? 'क्विज़ बनाएँ'
                    : 'Generate Quiz'}
                </button>
              </form>

              {aiError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {aiError}
                </div>
              )}

              {aiQuestions.length > 0 && (
                <div className="pt-2">{renderAiQuestionsList()}</div>
              )}
            </div>
          </section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(CATEGORY_LABELS).map((catKey) => (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setCategory(catKey)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    category === catKey
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {pickLocale(locale, CATEGORY_LABELS[catKey].en, CATEGORY_LABELS[catKey].hi)}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search current affairs"
                placeholder={locale === 'hi' ? 'टॉपिक या परीक्षा खोजें...' : 'Search topic or exam...'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-36 rounded-xl bg-slate-200/70 animate-pulse" />
              ))}
            </div>
          ) : articles.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              {locale === 'hi' ? 'कोई करेंट अफेयर्स ब्रीफ नहीं मिला।' : 'No current affairs briefs matched your filter.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {articles.map((a) => (
                <article
                  key={a.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-300 hover:shadow-sm transition-all"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500">
                      <span className="uppercase font-semibold text-blue-700">
                        {a.category} · {a.publish_date}
                      </span>
                      {a.importance === 'critical' && (
                        <span className="text-red-700 font-semibold">{locale === 'hi' ? 'अति महत्वपूर्ण' : 'HIGH PRIORITY'}</span>
                      )}
                    </div>
                    <h2 className="font-display text-base font-bold text-slate-900 leading-snug">
                      {pickLocale(locale, a.title_en, a.title_hi)}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed no-justify">
                      {pickLocale(locale, a.summary_en, a.summary_hi)}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 font-mono truncate">
                      {a.my_attempt
                        ? `${locale === 'hi' ? 'पूर्ण' : 'Done'}: ${a.my_attempt.score}/${a.my_attempt.total}`
                        : `${a.quiz_count} ${locale === 'hi' ? 'क्विज़ प्रश्न' : 'quiz Qs'}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => openArticle(a.slug)}
                      className="inline-flex items-center gap-1 font-semibold text-blue-800 hover:text-blue-900 shrink-0 cursor-pointer"
                    >
                      {locale === 'hi' ? 'पढ़ें व क्विज़ दें' : 'Read & Take Quiz'}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      <ShareCardModal
        open={Boolean(shareCardData)}
        locale={locale}
        data={shareCardData}
        onClose={() => setShareCardData(null)}
      />
    </div>
  );
}
