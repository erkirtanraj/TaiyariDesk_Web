import { ArrowLeft, CheckCircle2, Layers, Plus, RotateCw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { AuthUser, Locale } from '../types';
import type { AppView } from './Navbar';

interface FlashcardDeck {
  id: number;
  slug: string;
  title_en: string;
  title_hi: string;
  category: string;
  description_en: string;
  description_hi: string;
  card_count: number;
  due_count: number;
  mastered_count: number;
}

interface FlashcardItem {
  id: number;
  front_en: string;
  front_hi: string;
  back_en: string;
  back_hi: string;
  tag: string;
  ease_factor: number | null;
  interval_days: number | null;
  repetitions: number | null;
  next_review_date: string | null;
  is_due: boolean;
}

interface FlashcardsHubProps {
  locale: Locale;
  user: AuthUser | null;
  onNavigate?: (view: AppView) => void;
}

export function FlashcardsHub({ locale, user, onNavigate }: FlashcardsHubProps) {
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeDeck, setActiveDeck] = useState<FlashcardDeck | null>(null);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [sessionDone, setSessionDone] = useState(0);
  const [showAdd, setShowAdd] = useState(false);
  const [newFrontEn, setNewFrontEn] = useState('');
  const [newBackEn, setNewBackEn] = useState('');
  const [newTag, setNewTag] = useState('');
  const [addError, setAddError] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState('');

  const loadDecks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ decks: FlashcardDeck[] }>('/api/public/flashcards/decks');
      setDecks(res.decks || []);
    } catch {
      setDecks([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDecks();
  }, [loadDecks]);

  const openDeck = async (deck: FlashcardDeck) => {
    setActiveDeck(deck);
    setFlipped(false);
    setCardIdx(0);
    setSessionDone(0);
    setFeedbackBanner('');
    try {
      const res = await apiRequest<{ deck: FlashcardDeck; cards: FlashcardItem[] }>(
        `/api/public/flashcards/decks/${deck.id}`
      );
      setCards(res.cards || []);
    } catch {
      setCards([]);
    }
  };

  const currentCard = cards[cardIdx];

  const handleRate = useCallback(
    async (quality: 0 | 1 | 2 | 3) => {
      if (!currentCard || ratingBusy) return;
      setRatingBusy(true);
      try {
        if (user) {
          const res = await apiRequest<{ interval_days: number; next_review_date: string }>(
            `/api/student/flashcards/${currentCard.id}/review`,
            { method: 'POST', body: { quality } }
          );
          setFeedbackBanner(
            locale === 'hi'
              ? `अगला रिविज़न: ${res.interval_days} दिन बाद (${res.next_review_date})`
              : `Scheduled next review in ${res.interval_days}d (${res.next_review_date})`
          );
        } else {
          setFeedbackBanner(
            locale === 'hi'
              ? 'प्रिव्यू मोड — शेड्यूल और स्ट्रीक सहेजने के लिए साइन इन करें।'
              : 'Preview mode — sign in to save your spaced-repetition schedule.'
          );
        }
        setSessionDone((c) => c + 1);
        setFlipped(false);
        setCardIdx((i) => (i + 1 < cards.length ? i + 1 : 0));
      } finally {
        setRatingBusy(false);
      }
    },
    [currentCard, ratingBusy, user, locale, cards.length]
  );

  useEffect(() => {
    if (!activeDeck || !currentCard || showAdd) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        handleRate((Number(e.key) - 1) as 0 | 1 | 2 | 3);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDeck, currentCard, flipped, showAdd, handleRate]);

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck) return;
    if (!user) {
      onNavigate?.({ type: 'auth', mode: 'login' });
      return;
    }
    setAddError('');
    try {
      await apiRequest(`/api/student/flashcards/decks/${activeDeck.id}/cards`, {
        method: 'POST',
        body: {
          front_en: newFrontEn.trim(),
          back_en: newBackEn.trim(),
          tag: newTag.trim() || 'Custom',
        },
      });
      setNewFrontEn('');
      setNewBackEn('');
      setNewTag('');
      setShowAdd(false);
      openDeck(activeDeck);
      loadDecks();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to add card.');
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <header className="rounded-2xl overflow-hidden shadow-sm">
        <div className="rgb-accent-bar" aria-hidden="true" />
        <div className="bg-gradient-to-r from-emerald-800 via-teal-800 to-blue-900 text-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-emerald-100">
              <Layers className="w-3.5 h-3.5" />
              {locale === 'hi' ? 'स्पेस्ड-रिपीटिशन फ्लैशकार्ड (SM-2)' : 'Spaced-Repetition Flashcards (SM-2)'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">
              {locale === 'hi' ? 'दैनिक सूत्र, अनुच्छेद और करेंट अफेयर्स याद रखें' : 'Lock in formulas, Polity articles & daily news'}
            </h1>
            <p className="text-sm text-emerald-100/90 no-justify">
              {locale === 'hi'
                ? 'कार्ड पलटने के लिए क्लिक करें या Space दबाएँ। ऑफ़लाइन भी उपलब्ध!'
                : 'Flip to recall, then rate difficulty — SM-2 automatically schedules your next review. Works offline too.'}
            </p>
          </div>
          {!user && (
            <button
              type="button"
              onClick={() => onNavigate?.({ type: 'auth', mode: 'login' })}
              className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-white text-slate-900 hover:bg-blue-50 cursor-pointer"
            >
              {locale === 'hi' ? 'प्रगति सहेजने हेतु साइन इन' : 'Sign In to Save Progress'}
            </button>
          )}
        </div>
      </header>

      {!activeDeck ? (
        loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 rounded-xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {decks.map((d) => (
              <article
                key={d.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-emerald-300 hover:shadow-sm transition-all"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="uppercase font-semibold text-emerald-700">{d.category}</span>
                    <span className="text-slate-500 tabular-nums">
                      {d.card_count} {locale === 'hi' ? 'कार्ड' : 'cards'}
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900 leading-snug">
                    {pickLocale(locale, d.title_en, d.title_hi)}
                  </h2>
                  <p className="text-xs text-slate-600 no-justify">
                    {pickLocale(locale, d.description_en, d.description_hi)}
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono-num text-slate-600">
                    <span>
                      {locale === 'hi' ? 'देय:' : 'Due:'}{' '}
                      <strong className="text-blue-700">{d.due_count}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {d.mastered_count}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDeck(d)}
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                    className="w-full py-2 text-xs font-semibold text-white rounded-lg hover:opacity-95 cursor-pointer"
                  >
                    {locale === 'hi' ? 'रिविज़न शुरू करें' : 'Start Review Session'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )
      ) : (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveDeck(null);
                loadDecks();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {locale === 'hi' ? 'सभी डेक पर वापस जाएँ' : 'Back to Decks'}
            </button>
            <div className="flex items-center gap-3 text-xs font-mono-num">
              <span className="text-slate-600">
                {cardIdx + 1} / {cards.length} · Reviewed: <strong>{sessionDone}</strong>
              </span>
              <button
                type="button"
                onClick={() => setShowAdd((p) => !p)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-sans font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {locale === 'hi' ? 'कार्ड जोड़ें' : 'Add Card'}
              </button>
            </div>
          </div>

          {showAdd && (
            <form onSubmit={handleAddCard} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                {locale === 'hi' ? 'नया कस्टम फ्लैशकार्ड जोड़ें' : 'Add a Personal Revision Card'}
              </h3>
              <input
                type="text"
                required
                value={newFrontEn}
                onChange={(e) => setNewFrontEn(e.target.value)}
                placeholder="Front / Question prompt..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <textarea
                required
                rows={2}
                value={newBackEn}
                onChange={(e) => setNewBackEn(e.target.value)}
                placeholder="Back / Formula or concise answer..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Tag (optional, e.g. Formula)"
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer"
                >
                  Save Card
                </button>
              </div>
              {addError && <p className="text-xs text-red-700">{addError}</p>}
            </form>
          )}

          {feedbackBanner && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{feedbackBanner}</span>
            </div>
          )}

          {currentCard && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className={`w-full min-h-[250px] p-8 rounded-2xl border-2 text-left flex flex-col justify-between transition-all cursor-pointer shadow-sm ${
                  flipped
                    ? 'bg-emerald-50/70 border-emerald-400'
                    : 'bg-white border-blue-200 hover:border-blue-400'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="uppercase font-semibold text-slate-500">
                    {flipped ? (locale === 'hi' ? 'उत्तर' : 'ANSWER') : locale === 'hi' ? 'प्रश्न' : 'QUESTION'}
                    {currentCard.tag ? ` · ${currentCard.tag}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                    <RotateCw className="w-3.5 h-3.5" />
                    {locale === 'hi' ? 'पलटें' : 'Flip (Space)'}
                  </span>
                </div>
                <div className="py-6 space-y-2">
                  <p className="font-display text-lg sm:text-2xl font-bold text-slate-900 leading-snug no-justify">
                    {flipped
                      ? pickLocale(locale, currentCard.back_en, currentCard.back_hi)
                      : pickLocale(locale, currentCard.front_en, currentCard.front_hi)}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-500 no-justify">
                    {flipped
                      ? locale === 'hi'
                        ? currentCard.back_en
                        : currentCard.back_hi
                      : locale === 'hi'
                      ? currentCard.front_en
                      : currentCard.front_hi}
                  </p>
                </div>
                <p className="text-[11px] font-mono text-slate-400">
                  {currentCard.interval_days
                    ? `Last interval: ${currentCard.interval_days}d · Reps: ${currentCard.repetitions ?? 0}`
                    : locale === 'hi'
                    ? 'नया कार्ड'
                    : 'New card'}
                </p>
              </button>

              {flipped ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      [0, locale === 'hi' ? 'दोहराएँ (1)' : 'Again (1)', '1d', 'border-red-300 bg-red-50 text-red-900 hover:bg-red-100'],
                      [1, locale === 'hi' ? 'कठिन (2)' : 'Hard (2)', '1–2d', 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'],
                      [2, locale === 'hi' ? 'अच्छा (3)' : 'Good (3)', '4d+', 'border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100'],
                      [3, locale === 'hi' ? 'आसान (4)' : 'Easy (4)', '7d+', 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'],
                    ] as const
                  ).map(([q, label, hint, cls]) => (
                    <button
                      key={q}
                      type="button"
                      disabled={ratingBusy}
                      onClick={() => handleRate(q)}
                      className={`py-3 px-3 rounded-xl border text-center transition-colors cursor-pointer ${cls}`}
                    >
                      <span className="block text-xs sm:text-sm font-bold">{label}</span>
                      <span className="block text-[11px] font-mono opacity-80">{hint}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="w-full py-3 text-sm font-semibold text-white rounded-xl hover:opacity-95 cursor-pointer"
                >
                  {locale === 'hi' ? 'उत्तर दिखाएँ' : 'Show Answer'}
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
