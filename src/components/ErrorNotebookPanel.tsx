import { Bookmark, CheckCircle2, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { Locale } from '../types';

interface NotebookQuestion {
  question_id: number;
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
  correct_answer: string;
  explanation_en: string;
  explanation_hi: string;
  difficulty: string;
  subject_name_en: string;
  subject_name_hi: string;
  test_title_en?: string;
  last_wrong_answer?: string;
  resolved?: boolean;
  review_count?: number;
  note?: string;
  personal_note?: string;
  is_bookmarked?: boolean;
}

export function ErrorNotebookPanel({ locale }: { locale: Locale }) {
  const [mode, setMode] = useState<'mistakes' | 'bookmarks'>('mistakes');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [mistakes, setMistakes] = useState<NotebookQuestion[]>([]);
  const [bookmarks, setBookmarks] = useState<NotebookQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [retryResult, setRetryResult] = useState<Record<number, { isCorrect: boolean; correct: string; exp: string }>>({});
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ mistakes: NotebookQuestion[]; bookmarks: NotebookQuestion[] }>(
        `/api/student/error-notebook?resolved=${onlyOpen ? 'open' : 'all'}`
      );
      setMistakes(res.mistakes || []);
      setBookmarks(res.bookmarks || []);
    } catch {
      setMistakes([]);
      setBookmarks([]);
    } finally {
      setLoading(false);
    }
  }, [onlyOpen]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRetry = async (qid: number, ans: string) => {
    const res = await apiRequest<{ isCorrect: boolean; correct_answer: string; explanation_en: string; explanation_hi: string }>(
      `/api/student/error-notebook/${qid}/retry`,
      { method: 'POST', body: { answer: ans } }
    );
    setRetryResult((prev) => ({
      ...prev,
      [qid]: {
        isCorrect: res.isCorrect,
        correct: res.correct_answer,
        exp: pickLocale(locale, res.explanation_en, res.explanation_hi),
      },
    }));
  };

  const handleSaveNote = async (qid: number, resolved: boolean) => {
    await apiRequest(`/api/student/error-notebook/${qid}`, {
      method: 'PUT',
      body: { resolved, note: notesDraft[qid] ?? '' },
    });
    load();
  };

  const handleRemoveBookmark = async (qid: number) => {
    await apiRequest(`/api/student/questions/${qid}/bookmark`, { method: 'DELETE' });
    load();
  };

  const items = mode === 'mistakes' ? mistakes : bookmarks;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('mistakes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              mode === 'mistakes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {locale === 'hi' ? 'त्रुटि पुस्तिका' : 'Error Notebook'} ({mistakes.length})
          </button>
          <button
            type="button"
            onClick={() => setMode('bookmarks')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              mode === 'bookmarks' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {locale === 'hi' ? 'बुकमार्क प्रश्न' : 'Bookmarked Qs'} ({bookmarks.length})
          </button>
        </div>
        {mode === 'mistakes' && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
            {locale === 'hi' ? 'केवल अनसुलझे प्रश्न दिखाएँ' : 'Show open mistakes only'}
          </label>
        )}
      </div>

      {loading ? (
        <div className="h-32 rounded-lg bg-slate-100 animate-pulse" />
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center no-justify">
          {mode === 'mistakes'
            ? locale === 'hi'
              ? 'अभी कोई गलत प्रश्न नहीं है — मॉक टेस्ट दें ताकि यहाँ पुनरावलोकन सूची बने।'
              : 'No open mistakes yet. Attempt a CBT mock test to automatically collect missed questions here.'
            : locale === 'hi'
            ? 'परिणाम पृष्ठ से महत्वपूर्ण प्रश्नों को बुकमार्क करें।'
            : 'Bookmark tricky questions from any CBT exam result page to revise them here.'}
        </p>
      ) : (
        <div className="space-y-4">
          {items.map((q) => {
            const rr = retryResult[q.question_id];
            const opts: Array<['A' | 'B' | 'C' | 'D', string]> = [
              ['A', pickLocale(locale, q.option_a_en, q.option_a_hi)],
              ['B', pickLocale(locale, q.option_b_en, q.option_b_hi)],
              ['C', pickLocale(locale, q.option_c_en, q.option_c_hi)],
              ['D', pickLocale(locale, q.option_d_en, q.option_d_hi)],
            ];
            return (
              <article key={q.question_id} className="border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-mono text-slate-500">
                      {pickLocale(locale, q.subject_name_en, q.subject_name_hi)} · {q.difficulty}
                      {q.test_title_en ? ` · ${q.test_title_en}` : ''}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 no-justify">
                      {pickLocale(locale, q.question_en, q.question_hi)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {mode === 'mistakes' && q.resolved && (
                      <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {locale === 'hi' ? 'सुलझाया' : 'Mastered'}
                      </span>
                    )}
                    {mode === 'bookmarks' && (
                      <button
                        type="button"
                        aria-label="Remove bookmarked question"
                        onClick={() => handleRemoveBookmark(q.question_id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {opts.map(([key, text]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleRetry(q.question_id, key)}
                      className={`text-left px-3 py-1.5 text-xs rounded-lg border cursor-pointer ${
                        rr?.correct === key
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-900 font-semibold'
                          : 'border-slate-200 hover:bg-blue-50 text-slate-700'
                      }`}
                    >
                      <span className="font-mono font-bold mr-1">{key}.</span>
                      {text}
                    </button>
                  ))}
                </div>

                {rr && (
                  <div
                    className={`p-2.5 rounded-lg text-xs flex items-start gap-2 ${
                      rr.isCorrect ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'
                    }`}
                  >
                    {rr.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                    )}
                    <span>
                      <strong>{rr.isCorrect ? 'Correct — marked mastered!' : `Correct answer: ${rr.correct}`}</strong>{' '}
                      {rr.exp}
                    </span>
                  </div>
                )}

                {mode === 'mistakes' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      placeholder={locale === 'hi' ? 'अपना शॉर्ट नोट जोड़ें...' : 'Add personal revision note...'}
                      value={notesDraft[q.question_id] ?? q.note ?? ''}
                      onChange={(e) => setNotesDraft((prev) => ({ ...prev, [q.question_id]: e.target.value }))}
                      className="min-w-0 flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveNote(q.question_id, !q.resolved)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-800 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                    >
                      {q.resolved ? <RotateCcw className="w-3 h-3" /> : <Bookmark className="w-3 h-3" />}
                      {q.resolved ? (locale === 'hi' ? 'फिर से खोलें' : 'Reopen') : locale === 'hi' ? 'सहेजें व पूर्ण' : 'Save & Master'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
