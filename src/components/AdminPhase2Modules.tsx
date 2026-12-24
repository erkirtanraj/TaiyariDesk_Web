import {
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { apiRequest, getAuthToken } from '../lib/api';
import type { ExamItem, QuestionType, SubjectItem } from '../types';

export type AdminPhase2Tab = 'questions' | 'bulk-import' | 'test-series' | 'attempts';

interface AdminPhase2ModulesProps {
  activeTab: AdminPhase2Tab;
  can: (perm: string) => boolean;
  onFlash: (type: 'ok' | 'err', text: string) => void;
}

interface AdminQuestionRow {
  id: number;
  exam_id: number;
  subject_id: number;
  question_type: QuestionType;
  question_en: string;
  question_hi: string;
  correct_answer: string;
  marks: number;
  negative_marks: number;
  difficulty: string;
  status: string;
  version_number: number;
  exam_name_en: string;
  subject_name_en: string;
}

interface CsvPreviewReport {
  validRows: Array<{
    rowNumber: number;
    question_en: string;
    subject: string;
    correct_answer: string;
    question_type: string;
    marks: number;
  }>;
  errors: Array<{ rowNumber: number; field: string; message: string }>;
  duplicateRowNumbers: number[];
}

interface ImportBatchRow {
  id: number;
  actor_email: string;
  file_name: string;
  total_rows: number;
  imported_rows: number;
  failed_rows: number;
  duplicate_rows: number;
  status: string;
  created_at: string;
}

interface AdminTestSeriesRow {
  id: number;
  title_en: string;
  exam_name_en: string;
  category_name_en: string;
  is_paid: number;
  price_inr: number;
  status: string;
  test_count: number;
}

interface AdminTestRow {
  id: number;
  title_en: string;
  exam_name_en: string;
  series_title_en: string | null;
  test_type: string;
  duration_seconds: number;
  total_marks: number;
  passing_marks: number;
  is_published: number;
  leaderboard_public: number;
  leaderboard_finalized: number;
  question_count: number;
  attempt_count: number;
}

interface AdminAttemptRow {
  id: number;
  test_id: number;
  status: string;
  started_at: string;
  submitted_at: string | null;
  time_taken_seconds: number | null;
  student_name: string;
  student_email: string;
  test_title: string;
  final_score: number | null;
  max_marks: number | null;
  accuracy: number | null;
}

const SAMPLE_CSV_SNIPPET = `question_en,question_hi,option_a,option_b,option_c,option_d,correct_answer,explanation_en,explanation_hi,subject,topic,difficulty,question_type,marks,negative_marks,language,tags
"What is the LCM of 12 and 18?","12 और 18 का लघुत्तम समापवर्त्य (LCM) क्या है?","24","36","48","54","B","Prime factors: 12=2^2*3, 18=2*3^2 -> LCM=36.","अभाज्य गुणनखंड से LCM = 36.","Quantitative Aptitude","Number System","Easy","single_mcq","2","0.5","bilingual","ssc,lcm"
"If 5x = 45, what is the value of x?","यदि 5x = 45, तो x का मान क्या है?","","","","","9","Divide both sides by 5: x = 9.","दोनों पक्षों को 5 से भाग दें: x = 9.","Quantitative Aptitude","Algebra","Easy","numerical","2","0","bilingual","ssc,algebra"`;

export function AdminPhase2Modules({ activeTab, can, onFlash }: AdminPhase2ModulesProps) {
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);

  // Question Bank state
  const [questions, setQuestions] = useState<AdminQuestionRow[]>([]);
  const [qSearch, setQSearch] = useState('');
  const [qStatusFilter, setQStatusFilter] = useState('all');
  const [qExamFilter, setQExamFilter] = useState('0');
  const [newQExamId, setNewQExamId] = useState('');
  const [newQSubjId, setNewQSubjId] = useState('');
  const [newQType, setNewQType] = useState<QuestionType>('single_mcq');
  const [newQEn, setNewQEn] = useState('');
  const [newQHi, setNewQHi] = useState('');
  const [newOptA, setNewOptA] = useState('');
  const [newOptB, setNewOptB] = useState('');
  const [newOptC, setNewOptC] = useState('');
  const [newOptD, setNewOptD] = useState('');
  const [newCorrect, setNewCorrect] = useState('A');
  const [newExpEn, setNewExpEn] = useState('');
  const [newMarks, setNewMarks] = useState('2');
  const [newNegMarks, setNewNegMarks] = useState('0.5');
  const [newDiff, setNewDiff] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');

  // Bulk CSV state
  const [csvText, setCsvText] = useState(SAMPLE_CSV_SNIPPET);
  const [csvFileName, setCsvFileName] = useState('sample_questions.csv');
  const [approveImport, setApproveImport] = useState(true);
  const [csvPreview, setCsvPreview] = useState<CsvPreviewReport | null>(null);
  const [importBatches, setImportBatches] = useState<ImportBatchRow[]>([]);

  // Test Series & Tests state
  const [seriesList, setSeriesList] = useState<AdminTestSeriesRow[]>([]);
  const [testsList, setTestsList] = useState<AdminTestRow[]>([]);
  const [approvedQuestions, setApprovedQuestions] = useState<AdminQuestionRow[]>([]);
  const [tsExamId, setTsExamId] = useState('');
  const [tsSubjectId, setTsSubjectId] = useState('');
  const [tsTitleEn, setTsTitleEn] = useState('');
  const [tsDescEn, setTsDescEn] = useState('');
  const [tsCode, setTsCode] = useState('');
  const [tsType, setTsType] = useState('full_length');
  const [tsDifficulty, setTsDifficulty] = useState('Intermediate');
  const [tsValidityDays, setTsValidityDays] = useState('180');
  const [tsLanguage, setTsLanguage] = useState('Bilingual');
  const [tsPassPct, setTsPassPct] = useState('40');
  const [tsPaid, setTsPaid] = useState(false);
  const [tsPrice, setTsPrice] = useState('0');

  const [testExamId, setTestExamId] = useState('');
  const [testSeriesId, setTestSeriesId] = useState('');
  const [testTitleEn, setTestTitleEn] = useState('');
  const [testType, setTestType] = useState('full_mock');
  const [testDurationMin, setTestDurationMin] = useState('15');
  const [testPassMarks, setTestPassMarks] = useState('4');
  const [testNegMarking, setTestNegMarking] = useState(true);
  const [testPublishNow, setTestPublishNow] = useState(true);
  const [selectedQIds, setSelectedQIds] = useState<number[]>([]);

  // Attempts Monitor state
  const [attempts, setAttempts] = useState<AdminAttemptRow[]>([]);

  const loadTaxonomy = useCallback(async () => {
    const res = await apiRequest<{ exams: ExamItem[]; subjects: SubjectItem[] }>('/api/admin/academics');
    setExams(res.exams);
    setSubjects(res.subjects);
    const firstWithSubj =
      res.exams.find((ex) => res.subjects.some((s) => s.exam_id === ex.id)) || res.exams[0];
    if (!newQExamId && firstWithSubj) setNewQExamId(String(firstWithSubj.id));
    if (!tsExamId && firstWithSubj) setTsExamId(String(firstWithSubj.id));
    if (!testExamId && firstWithSubj) setTestExamId(String(firstWithSubj.id));
  }, [newQExamId, tsExamId, testExamId]);

  const loadQuestions = useCallback(async () => {
    const params = new URLSearchParams({
      q: qSearch,
      status: qStatusFilter,
      exam_id: qExamFilter,
      limit: '30',
    });
    const res = await apiRequest<{ items: AdminQuestionRow[] }>(`/api/admin/questions?${params.toString()}`);
    setQuestions(res.items);
  }, [qSearch, qStatusFilter, qExamFilter]);

  const loadBatches = useCallback(async () => {
    const res = await apiRequest<{ batches: ImportBatchRow[] }>('/api/admin/questions/import-batches');
    setImportBatches(res.batches);
  }, []);

  const loadTestSeriesData = useCallback(async () => {
    const [tsRes, qRes] = await Promise.all([
      apiRequest<{ series: AdminTestSeriesRow[]; tests: AdminTestRow[] }>('/api/admin/test-series'),
      apiRequest<{ items: AdminQuestionRow[] }>('/api/admin/questions?status=approved&limit=50'),
    ]);
    setSeriesList(tsRes.series);
    setTestsList(tsRes.tests);
    setApprovedQuestions(qRes.items);
    if (!testSeriesId && tsRes.series[0]) setTestSeriesId(String(tsRes.series[0].id));
  }, [testSeriesId]);

  const loadAttempts = useCallback(async () => {
    const res = await apiRequest<{ attempts: AdminAttemptRow[] }>('/api/admin/attempts');
    setAttempts(res.attempts);
  }, []);

  useEffect(() => {
    loadTaxonomy().catch(() => {});
  }, [loadTaxonomy]);

  useEffect(() => {
    const filteredSubs = subjects.filter((s) => String(s.exam_id) === newQExamId);
    if (filteredSubs.length > 0 && !filteredSubs.some((s) => String(s.id) === newQSubjId)) {
      setNewQSubjId(String(filteredSubs[0].id));
    }
  }, [newQExamId, subjects, newQSubjId]);

  useEffect(() => {
    if (activeTab === 'questions') loadQuestions().catch((e) => onFlash('err', e.message));
    if (activeTab === 'bulk-import') loadBatches().catch((e) => onFlash('err', e.message));
    if (activeTab === 'test-series') loadTestSeriesData().catch((e) => onFlash('err', e.message));
    if (activeTab === 'attempts') loadAttempts().catch((e) => onFlash('err', e.message));
  }, [activeTab, loadQuestions, loadBatches, loadTestSeriesData, loadAttempts, onFlash]);

  const downloadAuthenticatedCsv = async (endpoint: string, filename: string) => {
    try {
      const token = getAuthToken();
      const res = await fetch(endpoint, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Download failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      onFlash('ok', `Downloaded ${filename}`);
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleCreateQuestion = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/questions', {
        method: 'POST',
        body: {
          exam_id: Number(newQExamId),
          subject_id: Number(newQSubjId),
          question_type: newQType,
          question_en: newQEn,
          question_hi: newQHi || newQEn,
          option_a_en: newOptA,
          option_b_en: newOptB,
          option_c_en: newOptC,
          option_d_en: newOptD,
          correct_answer: newCorrect,
          explanation_en: newExpEn,
          marks: Number(newMarks),
          negative_marks: Number(newNegMarks),
          difficulty: newDiff,
        },
      });
      setNewQEn('');
      setNewQHi('');
      setNewOptA('');
      setNewOptB('');
      setNewOptC('');
      setNewOptD('');
      setNewExpEn('');
      onFlash('ok', 'Question created and saved to Question Bank.');
      await loadQuestions();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to create question.');
    }
  };

  const handleQuestionStatus = async (id: number, status: string) => {
    try {
      await apiRequest(`/api/admin/questions/${id}/status`, { method: 'POST', body: { status } });
      onFlash('ok', `Question #${id} marked as ${status}.`);
      await loadQuestions();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleDeleteQuestion = async (id: number) => {
    try {
      await apiRequest(`/api/admin/questions/${id}`, { method: 'DELETE' });
      onFlash('ok', `Question #${id} deleted.`);
      await loadQuestions();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleCsvFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setCsvPreview(null);
    };
    reader.readAsText(file);
  };

  const handlePreviewCsv = async () => {
    try {
      const report = await apiRequest<CsvPreviewReport>('/api/admin/questions/import-preview', {
        method: 'POST',
        body: { csvText },
      });
      setCsvPreview(report);
      onFlash(
        'ok',
        `Preview complete: ${report.validRows.length} valid, ${report.errors.length} error(s), ${report.duplicateRowNumbers.length} duplicate(s).`
      );
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  const handleCommitCsv = async () => {
    try {
      const res = await apiRequest<{
        batchId: number;
        imported: number;
        failed: number;
        duplicates: number;
      }>('/api/admin/questions/import-commit', {
        method: 'POST',
        body: { csvText, fileName: csvFileName, approveImmediately: approveImport },
      });
      onFlash(
        'ok',
        `Batch #${res.batchId} committed: ${res.imported} question(s) imported, ${res.failed} rejected.`
      );
      setCsvPreview(null);
      await loadBatches();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Import commit failed.');
    }
  };

  const handleCreateSeries = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/test-series', {
        method: 'POST',
        body: {
          exam_id: Number(tsExamId),
          subject_id: tsSubjectId ? Number(tsSubjectId) : null,
          series_code: tsCode.trim() || undefined,
          series_type: tsType,
          difficulty: tsDifficulty,
          passing_percentage: Number(tsPassPct) || 40,
          validity_days: Number(tsValidityDays) || 180,
          language: tsLanguage,
          title_en: tsTitleEn,
          description_en: tsDescEn,
          is_paid: tsPaid,
          price_inr: tsPaid ? Number(tsPrice) : 0,
          status: 'published',
        },
      });
      setTsTitleEn('');
      setTsDescEn('');
      setTsCode('');
      onFlash('ok', 'Test Series created and published.');
      await loadTestSeriesData();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to create test series.');
    }
  };

  const handleDuplicateSeries = async (id: number) => {
    try {
      await apiRequest(`/api/admin/test-series/${id}/duplicate`, { method: 'POST' });
      onFlash('ok', 'Test Series duplicated as draft.');
      await loadTestSeriesData();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to duplicate test series.');
    }
  };

  const handleDeleteSeries = async (id: number) => {
    try {
      await apiRequest(`/api/admin/test-series/${id}`, { method: 'DELETE' });
      onFlash('ok', 'Test Series deleted.');
      await loadTestSeriesData();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Cannot delete series with active tests or attempts.');
    }
  };

  const handleDeleteTest = async (id: number) => {
    try {
      await apiRequest(`/api/admin/tests/${id}`, { method: 'DELETE' });
      onFlash('ok', 'Test deleted.');
      await loadTestSeriesData();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Cannot delete test with student attempts.');
    }
  };

  const handleCreateTest = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/tests', {
        method: 'POST',
        body: {
          exam_id: Number(testExamId),
          test_series_id: testSeriesId ? Number(testSeriesId) : null,
          title_en: testTitleEn,
          test_type: testType,
          duration_seconds: Math.max(60, Number(testDurationMin) * 60),
          passing_marks: Number(testPassMarks),
          negative_marking: testNegMarking,
          is_published: testPublishNow,
          question_ids: selectedQIds,
        },
      });
      setTestTitleEn('');
      setSelectedQIds([]);
      onFlash('ok', 'Examination created successfully.');
      await loadTestSeriesData();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Failed to create examination.');
    }
  };

  const handleToggleLeaderboard = async (test: AdminTestRow, field: 'public' | 'finalized') => {
    try {
      await apiRequest(`/api/admin/tests/${test.id}/leaderboard-settings`, {
        method: 'PUT',
        body: {
          leaderboard_public: field === 'public' ? !test.leaderboard_public : Boolean(test.leaderboard_public),
          leaderboard_finalized:
            field === 'finalized' ? !test.leaderboard_finalized : Boolean(test.leaderboard_finalized),
        },
      });
      onFlash('ok', `Leaderboard settings updated for "${test.title_en}".`);
      await loadTestSeriesData();
    } catch (err) {
      onFlash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const examSubjects = subjects.filter((s) => String(s.exam_id) === newQExamId);

  // -------------------------------------------------------------------------
  // 1. QUESTION BANK TAB
  // -------------------------------------------------------------------------
  if (activeTab === 'questions') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">Bilingual Question Bank</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports all 7 question types, duplicate hashing, approval workflow &amp; version history.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedCsv('/api/admin/questions/template-csv', 'taiyaridesk_question_template.csv')
              }
              className="px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> CSV Template
            </button>
            {can('questions.manage') && (
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedCsv('/api/admin/questions/export-csv', 'taiyaridesk_questions_export.csv')
                }
                className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            )}
          </div>
        </div>

        {can('questions.manage') && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Add New Bilingual Question</h3>
            <form onSubmit={handleCreateQuestion} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  aria-label="Question Exam"
                  value={newQExamId}
                  onChange={(e) => setNewQExamId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name_en}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Question Subject"
                  value={newQSubjId}
                  onChange={(e) => setNewQSubjId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {examSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name_en}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Question Type"
                  value={newQType}
                  onChange={(e) => setNewQType(e.target.value as QuestionType)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="single_mcq">Single Correct MCQ</option>
                  <option value="multi_mcq">Multiple Correct MCQ</option>
                  <option value="true_false">True / False</option>
                  <option value="numerical">Numerical Answer</option>
                  <option value="assertion_reason">Assertion &amp; Reason</option>
                  <option value="match">Match the Following</option>
                  <option value="passage">Passage Based</option>
                </select>
                <select
                  aria-label="Question Difficulty"
                  value={newDiff}
                  onChange={(e) => setNewDiff(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <textarea
                  required
                  rows={2}
                  aria-label="Question text in English"
                  placeholder="Question text (English)"
                  value={newQEn}
                  onChange={(e) => setNewQEn(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <textarea
                  rows={2}
                  aria-label="Question text in Hindi"
                  placeholder="प्रश्न टेक्स्ट (हिन्दी - वैकल्पिक)"
                  value={newQHi}
                  onChange={(e) => setNewQHi(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {newQType !== 'numerical' && newQType !== 'true_false' && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    placeholder="Option A"
                    value={newOptA}
                    onChange={(e) => setNewOptA(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    placeholder="Option B"
                    value={newOptB}
                    onChange={(e) => setNewOptB(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    placeholder="Option C"
                    value={newOptC}
                    onChange={(e) => setNewOptC(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    placeholder="Option D"
                    value={newOptD}
                    onChange={(e) => setNewOptD(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  required
                  aria-label="Correct Answer"
                  placeholder="Correct (A, A,C, TRUE, or 42)"
                  value={newCorrect}
                  onChange={(e) => setNewCorrect(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  step="0.25"
                  aria-label="Marks"
                  placeholder="Marks"
                  value={newMarks}
                  onChange={(e) => setNewMarks(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  step="0.25"
                  aria-label="Negative Marks"
                  placeholder="Negative Marks"
                  value={newNegMarks}
                  onChange={(e) => setNewNegMarks(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="Explanation (English)"
                  value={newExpEn}
                  onChange={(e) => setNewExpEn(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <button
                type="submit"
                style={{ backgroundColor: 'var(--brand-primary)' }}
                className="px-4 py-2 text-sm font-semibold text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Save Question
              </button>
            </form>
          </section>
        )}

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-52">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                aria-label="Search questions"
                value={qSearch}
                onChange={(e) => setQSearch(e.target.value)}
                placeholder="Search question text or tags..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter by status"
                value={qStatusFilter}
                onChange={(e) => setQStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="approved">Approved</option>
                <option value="review">In Review</option>
                <option value="rejected">Rejected</option>
                <option value="archived">Archived</option>
              </select>
              <select
                aria-label="Filter by exam"
                value={qExamFilter}
                onChange={(e) => setQExamFilter(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="0">All Exams</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name_en}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-2.5 px-3">Question</th>
                  <th className="py-2.5 px-3">Type · Marks</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {questions.map((q) => (
                  <tr key={q.id}>
                    <td className="py-3 px-3 max-w-md">
                      <p className="font-medium text-slate-900 line-clamp-2">{q.question_en}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        #{q.id} · {q.exam_name_en} · {q.subject_name_en} · v{q.version_number}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-xs font-mono-num text-slate-700 whitespace-nowrap">
                      {q.question_type}
                      <span className="block text-slate-500">
                        +{q.marks} / -{q.negative_marks} · Ans: {q.correct_answer}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-xs font-semibold capitalize">
                      <span
                        className={
                          q.status === 'approved'
                            ? 'text-emerald-700'
                            : q.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }
                      >
                        {q.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {can('questions.manage') && (
                        <div className="inline-flex items-center gap-2 text-xs">
                          {q.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleQuestionStatus(q.id, 'approved')}
                              className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {q.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() => handleQuestionStatus(q.id, 'archived')}
                              className="text-slate-600 hover:underline cursor-pointer"
                            >
                              Archive
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete question ${q.id}`}
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // 2. BULK CSV IMPORT TAB
  // -------------------------------------------------------------------------
  if (activeTab === 'bulk-import') {
    return (
      <div className="space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Bulk Question CSV Import</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Validates every row, detects duplicates, reports row-numbered errors, and commits inside a transaction.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedCsv('/api/admin/questions/template-csv', 'taiyaridesk_question_template.csv')
              }
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download CSV Template
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload .csv File
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
            </label>
            <span className="text-xs text-slate-500 font-mono">{csvFileName}</span>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 ml-auto cursor-pointer">
              <input
                type="checkbox"
                checked={approveImport}
                onChange={(e) => setApproveImport(e.target.checked)}
              />
              Approve valid questions immediately
            </label>
          </div>

          <textarea
            rows={7}
            aria-label="CSV payload"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvPreview(null);
            }}
            className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50"
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handlePreviewCsv}
              className="px-4 py-2 text-sm font-semibold text-slate-900 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              1. Preview &amp; Validate Rows
            </button>
            <button
              type="button"
              disabled={!csvPreview || csvPreview.validRows.length === 0}
              onClick={handleCommitCsv}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="px-4 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-40 cursor-pointer"
            >
              2. Commit Valid Rows ({csvPreview?.validRows.length ?? 0})
            </button>
          </div>

          {csvPreview && (
            <div className="border-t border-slate-200 pt-4 space-y-4">
              <div className="flex flex-wrap gap-6 text-xs font-semibold">
                <span className="text-emerald-700 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Valid Rows: {csvPreview.validRows.length}
                </span>
                <span className="text-red-700 inline-flex items-center gap-1">
                  <XCircle className="w-4 h-4" /> Row Errors: {csvPreview.errors.length}
                </span>
                <span className="text-amber-700">Duplicates Skipped: {csvPreview.duplicateRowNumbers.length}</span>
              </div>

              {csvPreview.errors.length > 0 && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                  <p className="font-bold">Validation Error Report:</p>
                  {csvPreview.errors.map((err, i) => (
                    <p key={i} className="font-mono-num">
                      Row {err.rowNumber} ({err.field}): {err.message}
                    </p>
                  ))}
                </div>
              )}

              {csvPreview.validRows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="py-2 px-2">Row</th>
                        <th className="py-2 px-2">Question</th>
                        <th className="py-2 px-2">Subject</th>
                        <th className="py-2 px-2">Type</th>
                        <th className="py-2 px-2">Ans</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {csvPreview.validRows.slice(0, 10).map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="py-2 px-2 font-mono-num">#{r.rowNumber}</td>
                          <td className="py-2 px-2">{r.question_en}</td>
                          <td className="py-2 px-2">{r.subject}</td>
                          <td className="py-2 px-2 font-mono">{r.question_type}</td>
                          <td className="py-2 px-2 font-mono font-bold">{r.correct_answer}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900">Import Batch History</h3>
          {importBatches.length === 0 ? (
            <p className="text-sm text-slate-500">No CSV import batches recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2 px-3">Batch</th>
                    <th className="py-2 px-3">File</th>
                    <th className="py-2 px-3">Actor</th>
                    <th className="py-2 px-3 text-right">Imported / Total</th>
                    <th className="py-2 px-3 text-right">Errors</th>
                    <th className="py-2 px-3 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importBatches.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 px-3 font-mono-num font-bold">#{b.id}</td>
                      <td className="py-2.5 px-3 font-mono">{b.file_name}</td>
                      <td className="py-2.5 px-3">{b.actor_email}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-emerald-700 font-semibold">
                        {b.imported_rows} / {b.total_rows}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-red-700">{b.failed_rows}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-500">{b.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // 3. TEST SERIES & TESTS CONFIGURATION TAB
  // -------------------------------------------------------------------------
  if (activeTab === 'test-series') {
    return (
      <div className="space-y-6">
        {can('tests.manage') && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-slate-900">Create Test Series</h2>
              <form onSubmit={handleCreateSeries} className="space-y-3">
                <select
                  aria-label="Test Series Exam"
                  value={tsExamId}
                  onChange={(e) => setTsExamId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name_en}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Test Series Title (EN)"
                  value={tsTitleEn}
                  onChange={(e) => setTsTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="Short description"
                  value={tsDescEn}
                  onChange={(e) => setTsDescEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Test Series Subject"
                    value={tsSubjectId}
                    onChange={(e) => setTsSubjectId(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">All / Multi-Subject</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name_en}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="Series Code (e.g. TS-SSC-26)"
                    value={tsCode}
                    onChange={(e) => setTsCode(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={tsType}
                    onChange={(e) => setTsType(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="full_length">Full-Length</option>
                    <option value="sectional">Sectional</option>
                    <option value="chapter_wise">Chapter-Wise</option>
                    <option value="pyq">PYQ</option>
                    <option value="daily_practice">Daily Practice</option>
                  </select>
                  <select
                    value={tsDifficulty}
                    onChange={(e) => setTsDifficulty(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    placeholder="Days"
                    value={tsValidityDays}
                    onChange={(e) => setTsValidityDays(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="number"
                    min="0"
                    max="100"
                    placeholder="Pass %"
                    value={tsPassPct}
                    onChange={(e) => setTsPassPct(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <select
                  value={tsLanguage}
                  onChange={(e) => setTsLanguage(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Bilingual">Bilingual (EN / HI)</option>
                  <option value="English">English</option>
                  <option value="Hindi">Hindi</option>
                </select>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={tsPaid} onChange={(e) => setTsPaid(e.target.checked)} />
                    Paid Series
                  </label>
                  {tsPaid && (
                    <input
                      type="number"
                      min="0"
                      placeholder="Price (INR)"
                      value={tsPrice}
                      onChange={(e) => setTsPrice(e.target.value)}
                      className="w-32 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  )}
                </div>
                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                >
                  Create Test Series
                </button>
              </form>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-slate-900">Create &amp; Configure CBT Test</h2>
              <form onSubmit={handleCreateTest} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Test Exam"
                    value={testExamId}
                    onChange={(e) => setTestExamId(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.name_en}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Parent Series"
                    value={testSeriesId}
                    onChange={(e) => setTestSeriesId(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Standalone Test</option>
                    {seriesList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title_en}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  required
                  placeholder="CBT Test Title (e.g. SSC CGL Mini Mock #2)"
                  value={testTitleEn}
                  onChange={(e) => setTestTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <div className="grid grid-cols-3 gap-2">
                  <select
                    aria-label="Test Type"
                    value={testType}
                    onChange={(e) => setTestType(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="full_mock">Full Mock</option>
                    <option value="sectional">Sectional</option>
                    <option value="topic">Topic Test</option>
                    <option value="pyq">PYQ Paper</option>
                    <option value="live">Live Exam</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    placeholder="Duration (min)"
                    value={testDurationMin}
                    onChange={(e) => setTestDurationMin(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="number"
                    min="0"
                    placeholder="Pass Marks"
                    value={testPassMarks}
                    onChange={(e) => setTestPassMarks(e.target.value)}
                    className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="border border-slate-200 rounded-lg p-2.5 max-h-32 overflow-y-auto space-y-1.5 text-xs">
                  <p className="font-semibold text-slate-600">
                    Attach Approved Questions ({selectedQIds.length} selected):
                  </p>
                  {approvedQuestions.map((q) => {
                    const checked = selectedQIds.includes(q.id);
                    return (
                      <label key={q.id} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedQIds((prev) =>
                              checked ? prev.filter((x) => x !== q.id) : [...prev, q.id]
                            )
                          }
                          className="mt-0.5"
                        />
                        <span className="truncate">
                          #{q.id} [{q.subject_name_en}] {q.question_en}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testNegMarking}
                      onChange={(e) => setTestNegMarking(e.target.checked)}
                    />
                    Negative Marking
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testPublishNow}
                      onChange={(e) => setTestPublishNow(e.target.checked)}
                    />
                    Publish Immediately
                  </label>
                </div>

                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer"
                >
                  Save CBT Test
                </button>
              </form>
            </section>
          </div>
        )}

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-lg font-bold text-slate-900">Published Test Series ({seriesList.length})</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-2.5 px-3">Series Title</th>
                  <th className="py-2.5 px-3">Exam</th>
                  <th className="py-2.5 px-3 text-right">Price</th>
                  <th className="py-2.5 px-3 text-right">Tests</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {seriesList.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {s.title_en} <span className="text-xs font-mono text-slate-400">({s.status})</span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{s.exam_name_en}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">
                      {s.is_paid ? `₹${s.price_inr}` : 'Free'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">{s.test_count}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                      {can('tests.manage') && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDuplicateSeries(s.id)}
                            title="Duplicate Series"
                            className="p-1 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSeries(s.id)}
                            title="Delete Series (safe)"
                            className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-lg font-bold text-slate-900">Configured Examinations &amp; Leaderboard Controls</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-2.5 px-3">Test Title</th>
                  <th className="py-2.5 px-3 text-right">Questions · Marks</th>
                  <th className="py-2.5 px-3 text-right">Attempts</th>
                  <th className="py-2.5 px-3 text-right">Leaderboard Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {testsList.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-slate-900">{t.title_en}</p>
                      <p className="text-xs text-slate-500">
                        {t.exam_name_en} · {t.series_title_en || 'Standalone'} ·{' '}
                        {t.is_published ? 'Published' : 'Draft'}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-xs">
                      {t.question_count} Qs · {t.total_marks} M
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num">{t.attempt_count}</td>
                    <td className="py-3 px-3 text-right text-xs space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleLeaderboard(t, 'public')}
                        className="font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {t.leaderboard_public ? 'Public' : 'Private'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleLeaderboard(t, 'finalized')}
                        className="font-semibold text-slate-700 hover:underline cursor-pointer"
                      >
                        {t.leaderboard_finalized ? 'Finalized' : 'Preliminary'}
                      </button>
                      {can('tests.manage') && (
                        <button
                          type="button"
                          onClick={() => handleDeleteTest(t.id)}
                          title="Delete Test (safe)"
                          className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer inline-flex align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
    );
  }

  // -------------------------------------------------------------------------
  // 4. ATTEMPT MONITORING TAB
  // -------------------------------------------------------------------------
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Student Attempt Monitoring</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live audit of in-progress, submitted, and auto-submitted CBT attempts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAttempts()}
          className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          Refresh
        </button>
      </div>

      {attempts.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">No student CBT attempts recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <th className="py-2.5 px-3">Student</th>
                <th className="py-2.5 px-3">Examination</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Score</th>
                <th className="py-2.5 px-3 text-right">Accuracy</th>
                <th className="py-2.5 px-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-3">
                    <p className="font-semibold text-slate-900">{a.student_name}</p>
                    <p className="text-xs text-slate-500">{a.student_email}</p>
                  </td>
                  <td className="py-3 px-3 text-slate-700">{a.test_title}</td>
                  <td className="py-3 px-3 text-xs font-semibold capitalize">
                    <span
                      className={
                        a.status === 'submitted'
                          ? 'text-emerald-700'
                          : a.status === 'auto_submitted'
                          ? 'text-amber-700'
                          : 'text-blue-700'
                      }
                    >
                      {a.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num">
                    {a.final_score !== null ? `${a.final_score} / ${a.max_marks}` : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num">
                    {a.accuracy !== null ? `${a.accuracy}%` : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num text-xs text-slate-500">
                    {a.time_taken_seconds ? `${a.time_taken_seconds}s` : 'Active'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
