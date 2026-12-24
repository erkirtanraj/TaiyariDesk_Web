import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { downloadAuthenticatedBlob } from './CourseCatalog';

interface ExtractedQuestion {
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

interface ExtractedFlashcard {
  front_en: string;
  front_hi: string;
  back_en: string;
  back_hi: string;
  tag: string;
}

interface AdminPdfAiAndCsvProps {
  exams: Array<{ id: number; name_en: string }>;
  subjects: Array<{ id: number; exam_id: number; name_en: string }>;
  onFeedback: (type: 'ok' | 'err', text: string) => void;
}

export function AdminPdfAiAndCsv({ exams, subjects, onFeedback }: AdminPdfAiAndCsvProps) {
  const [examId, setExamId] = useState(exams[0] ? String(exams[0].id) : '');
  const [subjectId, setSubjectId] = useState(subjects[0] ? String(subjects[0].id) : '');
  const [difficulty, setDifficulty] = useState('Medium');
  const [mcqCount, setMcqCount] = useState('3');
  const [cardCount, setCardCount] = useState('4');
  const [sourceText, setSourceText] = useState('');
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfBase64, setPdfBase64] = useState('');
  const [extracting, setExtracting] = useState(false);

  const [summaryEn, setSummaryEn] = useState('');
  const [summaryHi, setSummaryHi] = useState('');
  const [questions, setQuestions] = useState<ExtractedQuestion[]>([]);
  const [flashcards, setFlashcards] = useState<ExtractedFlashcard[]>([]);
  const [decks, setDecks] = useState<Array<{ id: number; title_en: string }>>([]);
  const [selectedDeckId, setSelectedDeckId] = useState('');
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [savingQs, setSavingQs] = useState(false);
  const [savingCards, setSavingCards] = useState(false);

  // Quick Bulk CSV Import / Export state
  const [csvFileName, setCsvFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<{
    validRows: Array<{ question_en: string; subject: string; correct_answer: string }>;
    errors: Array<{ rowNumber: number; field: string; message: string }>;
    duplicateRowNumbers: number[];
  } | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  useEffect(() => {
    if (!examId && exams[0]) setExamId(String(exams[0].id));
  }, [examId, exams]);

  const filteredSubjects = subjects.filter((s) => !examId || String(s.exam_id) === examId);
  useEffect(() => {
    if (!subjectId && filteredSubjects[0]) setSubjectId(String(filteredSubjects[0].id));
  }, [subjectId, filteredSubjects]);

  useEffect(() => {
    apiRequest<{ decks: Array<{ id: number; title_en: string }> }>('/api/public/flashcards/decks')
      .then((res) => {
        setDecks(res.decks || []);
        if (res.decks?.[0]) setSelectedDeckId(String(res.decks[0].id));
      })
      .catch(() => {});
  }, []);

  const handlePdfPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onFeedback('err', 'Please select a valid PDF file.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      onFeedback('err', 'PDF file must be 6 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setPdfFileName(file.name);
      setPdfBase64(base64);
    };
    reader.readAsDataURL(file);
  };

  const handleExtract = async (e: FormEvent) => {
    e.preventDefault();
    if (!pdfBase64 && sourceText.trim().length < 40) {
      onFeedback('err', 'Upload a PDF or paste at least 40 characters of study notes.');
      return;
    }
    setExtracting(true);
    try {
      const examName = exams.find((x) => String(x.id) === examId)?.name_en || 'SSC CGL';
      const res = await apiRequest<{
        summary_en: string;
        summary_hi: string;
        questions: ExtractedQuestion[];
        flashcards: ExtractedFlashcard[];
      }>('/api/admin/ai/extract-pdf-assets', {
        method: 'POST',
        body: {
          source_text: sourceText.trim(),
          pdf_base64: pdfBase64 || undefined,
          exam_name: examName,
          difficulty,
          mcq_count: Number(mcqCount) || 3,
          flashcard_count: Number(cardCount) || 4,
        },
      });
      setSummaryEn(res.summary_en || '');
      setSummaryHi(res.summary_hi || '');
      setQuestions(res.questions || []);
      setFlashcards(res.flashcards || []);
      onFeedback(
        'ok',
        `Extracted ${res.questions.length} bilingual MCQs and ${res.flashcards.length} flashcards.`
      );
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'AI extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveQuestions = async () => {
    if (!subjectId || questions.length === 0) {
      onFeedback('err', 'Choose a target subject before saving extracted MCQs.');
      return;
    }
    setSavingQs(true);
    try {
      const res = await apiRequest<{ saved: number; skipped: number }>('/api/admin/ai/save-extracted-questions', {
        method: 'POST',
        body: { subject_id: Number(subjectId), questions, approve_immediately: true },
      });
      onFeedback('ok', `Saved ${res.saved} MCQs to Question Bank (${res.skipped} duplicate/skipped).`);
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'Could not save MCQs.');
    } finally {
      setSavingQs(false);
    }
  };

  const handleSaveFlashcards = async () => {
    if (flashcards.length === 0) return;
    if (!selectedDeckId && !newDeckTitle.trim()) {
      onFeedback('err', 'Select an existing deck or type a new deck title.');
      return;
    }
    setSavingCards(true);
    try {
      const res = await apiRequest<{ saved: number; deckId: number }>('/api/admin/ai/save-extracted-flashcards', {
        method: 'POST',
        body: {
          deck_id: newDeckTitle.trim() ? undefined : Number(selectedDeckId),
          new_deck_title: newDeckTitle.trim() || undefined,
          flashcards,
        },
      });
      onFeedback('ok', `Saved ${res.saved} bilingual flashcards to Study Deck #${res.deckId}.`);
      setNewDeckTitle('');
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'Could not save flashcards.');
    } finally {
      setSavingCards(false);
    }
  };

  const handleCsvFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvFileName(file.name);
      setCsvText(String(reader.result || ''));
      setCsvPreview(null);
    };
    reader.readAsText(file);
  };

  const handleCsvPreview = async () => {
    if (!csvText.trim()) return;
    setCsvBusy(true);
    try {
      const res = await apiRequest<typeof csvPreview>('/api/admin/questions/import-preview', {
        method: 'POST',
        body: { csvText },
      });
      setCsvPreview(res);
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'CSV preview failed.');
    } finally {
      setCsvBusy(false);
    }
  };

  const handleCsvCommit = async () => {
    if (!csvText.trim()) return;
    setCsvBusy(true);
    try {
      const res = await apiRequest<{ imported: number; failed: number }>('/api/admin/questions/import-commit', {
        method: 'POST',
        body: { csvText, fileName: csvFileName || 'bulk_upload.csv', approveImmediately: true },
      });
      onFeedback('ok', `Bulk CSV import complete: ${res.imported} imported, ${res.failed} rejected.`);
      setCsvPreview(null);
      setCsvText('');
      setCsvFileName('');
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'CSV import commit failed.');
    } finally {
      setCsvBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* AI PDF-to-MCQ & Flashcard Extractor */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-700" />
            AI PDF / Notes → Bilingual MCQs & Flashcards Generator
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload a lecture PDF (up to 6 MB) or paste revision notes. Gemini extracts exam-ready English + Hindi MCQs and spaced-repetition flashcards ready for 1-click publishing.
          </p>
        </div>

        <form onSubmit={handleExtract} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              aria-label="Target exam"
              value={examId}
              onChange={(e) => {
                setExamId(e.target.value);
                setSubjectId('');
              }}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={String(ex.id)}>
                  {ex.name_en}
                </option>
              ))}
            </select>
            <select
              aria-label="Target subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {filteredSubjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name_en}
                </option>
              ))}
            </select>
            <select
              aria-label="Difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
            <input
              type="number"
              min={0}
              max={8}
              aria-label="Number of MCQs"
              value={mcqCount}
              onChange={(e) => setMcqCount(e.target.value)}
              placeholder="MCQs (1-8)"
              className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              min={0}
              max={10}
              aria-label="Number of flashcards"
              value={cardCount}
              onChange={(e) => setCardCount(e.target.value)}
              placeholder="Flashcards (1-10)"
              className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <label className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 hover:bg-slate-100/70 cursor-pointer text-center gap-2">
              <FileText className="w-6 h-6 text-blue-700" />
              <span className="text-xs font-semibold text-slate-800">
                {pdfFileName ? `PDF Ready: ${pdfFileName}` : 'Upload Lecture / Notes PDF (max 6 MB)'}
              </span>
              <span className="text-[11px] text-slate-500">Click to browse .pdf file</span>
              <input type="file" accept="application/pdf,.pdf" onChange={handlePdfPick} className="hidden" />
            </label>

            <textarea
              rows={4}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Or paste chapter notes, constitution articles, science facts, or current affairs summary here..."
              className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={extracting}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60"
            >
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {extracting ? 'Extracting with Gemini...' : 'Extract Bilingual MCQs & Flashcards'}
            </button>
            {pdfFileName && (
              <button
                type="button"
                onClick={() => {
                  setPdfFileName('');
                  setPdfBase64('');
                }}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Clear PDF
              </button>
            )}
          </div>
        </form>

        {(summaryEn || questions.length > 0 || flashcards.length > 0) && (
          <div className="border-t border-slate-200 pt-5 space-y-5">
            {summaryEn && (
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1">
                <p className="font-semibold text-blue-900">AI Bilingual Digest</p>
                <p className="text-blue-950">{summaryEn}</p>
                <p className="text-blue-800">{summaryHi}</p>
              </div>
            )}

            {questions.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    Extracted MCQs ({questions.length})
                  </h4>
                  <button
                    type="button"
                    disabled={savingQs}
                    onClick={handleSaveQuestions}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {savingQs ? 'Saving...' : 'Save All to Question Bank'}
                  </button>
                </div>
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {questions.map((q, idx) => (
                    <div key={idx} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs space-y-1">
                      <p className="font-semibold text-slate-900">
                        Q{idx + 1}. {q.question_en}
                      </p>
                      <p className="text-slate-600">{q.question_hi}</p>
                      <p className="font-mono text-[11px] text-emerald-700">
                        Answer: {q.correct_answer} · {q.difficulty}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {flashcards.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-600" />
                    Extracted Flashcards ({flashcards.length})
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Select deck"
                      value={selectedDeckId}
                      onChange={(e) => setSelectedDeckId(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {decks.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {d.title_en}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newDeckTitle}
                      onChange={(e) => setNewDeckTitle(e.target.value)}
                      placeholder="Or new deck title..."
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-44"
                    />
                    <button
                      type="button"
                      disabled={savingCards}
                      onClick={handleSaveFlashcards}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {savingCards ? 'Saving...' : 'Save Flashcards'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {flashcards.map((c, idx) => (
                    <div key={idx} className="p-3 rounded-lg border border-slate-200 bg-white text-xs space-y-1">
                      <p className="font-bold text-slate-900">{c.front_en}</p>
                      <p className="text-slate-600">{c.back_en}</p>
                      <p className="text-[11px] font-mono text-blue-700">{c.tag}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Bulk CSV Question Bank Import & Export */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              Bulk CSV Question Bank Import & Export
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Download the standard template, export safely (formula-injection protected), or upload a CSV to validate and batch-insert questions.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedBlob('/api/admin/questions/template-csv', 'taiyaridesk_question_template.csv').catch(
                  (e) => onFeedback('err', e instanceof Error ? e.message : 'Download failed.')
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Template CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedBlob('/api/admin/questions/export-csv', 'taiyaridesk_questions_export.csv').catch(
                  (e) => onFeedback('err', e instanceof Error ? e.message : 'Export failed.')
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export All Questions CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            {csvFileName || 'Choose CSV File'}
            <input type="file" accept=".csv,text/csv" onChange={handleCsvFilePick} className="hidden" />
          </label>
          <button
            type="button"
            disabled={!csvText || csvBusy}
            onClick={handleCsvPreview}
            className="px-3.5 py-2 text-xs font-semibold text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            Validate & Preview
          </button>
          {csvPreview && csvPreview.validRows.length > 0 && (
            <button
              type="button"
              disabled={csvBusy}
              onClick={handleCsvCommit}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Import {csvPreview.validRows.length} Valid Questions
            </button>
          )}
        </div>

        {csvPreview && (
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs space-y-1.5">
            <p className="font-semibold text-slate-900">
              Valid: <span className="text-emerald-700">{csvPreview.validRows.length}</span> · Errors:{' '}
              <span className="text-red-700">{csvPreview.errors.length}</span> · Duplicates:{' '}
              <span className="text-amber-700">{csvPreview.duplicateRowNumbers.length}</span>
            </p>
            {csvPreview.errors.slice(0, 5).map((err, i) => (
              <p key={i} className="text-red-700 font-mono">
                Row {err.rowNumber} ({err.field}): {err.message}
              </p>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
