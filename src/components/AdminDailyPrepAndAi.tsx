import {
  CheckCircle2,
  Loader2,
  Newspaper,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { AdminArenaScheduler } from './AdminArenaScheduler';
import { AdminPdfAiAndCsv } from './AdminPdfAiAndCsv';
import { MediaUploadField } from './MediaUploadField';

interface AiDraftedQuestion {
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

interface AiDraftedCourse {
  title_en: string;
  title_hi: string;
  short_description_en: string;
  short_description_hi: string;
  description_en: string;
  description_hi: string;
  duration_label: string;
  what_you_learn: string[];
  prerequisites: string[];
  modules: Array<{
    title_en: string;
    title_hi: string;
    lessons: Array<{ title_en: string; title_hi: string; lesson_type: string; summary_en: string }>;
  }>;
}

interface CaAdminItem {
  id: number;
  slug: string;
  publish_date: string;
  category: string;
  title_en: string;
  title_hi: string;
  summary_en: string;
  importance: string;
  status: string;
  quiz_questions: unknown[];
}

export function AdminDailyPrepAndAi() {
  const [subTab, setSubTab] = useState<'ca' | 'ai-questions' | 'ai-course' | 'pdf-csv' | 'arena'>('ca');
  const [aiStatus, setAiStatus] = useState<{ configured: boolean; model: string }>({
    configured: false,
    model: 'gemini-helium',
  });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Current Affairs state
  const [articles, setArticles] = useState<CaAdminItem[]>([]);
  const [caTitleEn, setCaTitleEn] = useState('');
  const [caTitleHi, setCaTitleHi] = useState('');
  const [caCategory, setCaCategory] = useState('national');
  const [caDate, setCaDate] = useState(new Date().toISOString().slice(0, 10));
  const [caImportance, setCaImportance] = useState('high');
  const [caTags, setCaTags] = useState('SSC CGL,RRB NTPC,State PSC');
  const [caSummaryEn, setCaSummaryEn] = useState('');
  const [caSummaryHi, setCaSummaryHi] = useState('');
  const [caBodyEn, setCaBodyEn] = useState('');
  const [caBodyHi, setCaBodyHi] = useState('');
  const [caImageUrl, setCaImageUrl] = useState('');
  const [caQuizJson, setCaQuizJson] = useState<unknown[]>([]);
  const [caAiTopic, setCaAiTopic] = useState('');
  const [caDrafting, setCaDrafting] = useState(false);

  // AI Question Drafter state
  const [exams, setExams] = useState<Array<{ id: number; name_en: string }>>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; exam_id: number; name_en: string }>>([]);
  const [qExamId, setQExamId] = useState('');
  const [qSubjectId, setQSubjectId] = useState('');
  const [qTopic, setQTopic] = useState('');
  const [qDifficulty, setQDifficulty] = useState('Medium');
  const [qCount, setQCount] = useState('3');
  const [qDrafting, setQDrafting] = useState(false);
  const [draftedQuestions, setDraftedQuestions] = useState<AiDraftedQuestion[]>([]);
  const [savedIndexes, setSavedIndexes] = useState<number[]>([]);

  // AI Course Blueprint state
  const [courseCategories, setCourseCategories] = useState<Array<{ id: number; name_en: string }>>([]);
  const [cCategoryId, setCCategoryId] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cTargetExam, setCTargetExam] = useState('SSC CGL');
  const [cLevel, setCLevel] = useState('Beginner');
  const [cModuleCount, setCModuleCount] = useState('3');
  const [cDrafting, setCDrafting] = useState(false);
  const [draftedCourse, setDraftedCourse] = useState<AiDraftedCourse | null>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [st, ca, acad, lms] = await Promise.all([
        apiRequest<{ configured: boolean; model: string }>('/api/admin/ai/status'),
        apiRequest<{ articles: CaAdminItem[] }>('/api/admin/current-affairs'),
        apiRequest<{ exams: Array<{ id: number; name_en: string }>; subjects: Array<{ id: number; exam_id: number; name_en: string }> }>(
          '/api/admin/academics'
        ),
        apiRequest<{ categories: Array<{ id: number; name_en: string }> }>('/api/admin/lms/overview'),
      ]);
      setAiStatus(st);
      setArticles(ca.articles || []);
      setExams(acad.exams || []);
      setSubjects(acad.subjects || []);
      setCourseCategories(lms.categories || []);
      if (acad.exams?.[0] && !qExamId) setQExamId(String(acad.exams[0].id));
      if (acad.subjects?.[0] && !qSubjectId) setQSubjectId(String(acad.subjects[0].id));
      if (lms.categories?.[0] && !cCategoryId) setCCategoryId(String(lms.categories[0].id));
    } catch {
      // keep silent; individual actions show exact errors
    }
  }, [cCategoryId, qExamId, qSubjectId]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const handleDraftCurrentAffairs = async () => {
    if (!caAiTopic.trim()) return;
    setCaDrafting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        draft: {
          title_en: string;
          title_hi: string;
          summary_en: string;
          summary_hi: string;
          body_en: string;
          body_hi: string;
          exam_tags: string;
          quiz_questions: unknown[];
        };
      }>('/api/admin/ai/draft-current-affairs', {
        method: 'POST',
        body: { topic: caAiTopic.trim(), category: caCategory },
      });
      setCaTitleEn(res.draft.title_en);
      setCaTitleHi(res.draft.title_hi);
      setCaSummaryEn(res.draft.summary_en);
      setCaSummaryHi(res.draft.summary_hi);
      setCaBodyEn(res.draft.body_en);
      setCaBodyHi(res.draft.body_hi);
      setCaTags(res.draft.exam_tags);
      setCaQuizJson(res.draft.quiz_questions || []);
      setFeedback({ type: 'ok', text: `AI drafted bilingual briefing with ${(res.draft.quiz_questions || []).length} quiz questions. Review and publish below.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'AI drafting failed.' });
    } finally {
      setCaDrafting(false);
    }
  };

  const handlePublishCa = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/admin/current-affairs', {
        method: 'POST',
        body: {
          title_en: caTitleEn.trim(),
          title_hi: caTitleHi.trim() || caTitleEn.trim(),
          category: caCategory,
          publish_date: caDate,
          importance: caImportance,
          exam_tags: caTags,
          summary_en: caSummaryEn.trim(),
          summary_hi: caSummaryHi.trim() || caSummaryEn.trim(),
          body_en: caBodyEn.trim(),
          body_hi: caBodyHi.trim() || caBodyEn.trim(),
          image_url: caImageUrl,
          quiz_questions: caQuizJson,
          status: 'published',
        },
      });
      setCaTitleEn('');
      setCaTitleHi('');
      setCaSummaryEn('');
      setCaSummaryHi('');
      setCaBodyEn('');
      setCaBodyHi('');
      setCaImageUrl('');
      setCaQuizJson([]);
      setFeedback({ type: 'ok', text: 'Current Affairs briefing published to student feed & top nav.' });
      loadMeta();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to publish article.' });
    }
  };

  const handleDraftQuestions = async (e: FormEvent) => {
    e.preventDefault();
    setQDrafting(true);
    setFeedback(null);
    setSavedIndexes([]);
    try {
      const selectedExam = exams.find((x) => String(x.id) === qExamId);
      const res = await apiRequest<{ questions: AiDraftedQuestion[] }>('/api/admin/ai/draft-questions', {
        method: 'POST',
        body: {
          topic: qTopic.trim(),
          examName: selectedExam?.name_en || 'SSC CGL',
          difficulty: qDifficulty,
          count: Number(qCount) || 3,
        },
      });
      setDraftedQuestions(res.questions || []);
      setFeedback({ type: 'ok', text: `Drafted ${(res.questions || []).length} bilingual MCQs. Review and save to Question Bank.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'AI question drafting failed.' });
    } finally {
      setQDrafting(false);
    }
  };

  const handleSaveQuestion = async (q: AiDraftedQuestion, idx: number) => {
    setFeedback(null);
    try {
      await apiRequest('/api/admin/questions', {
        method: 'POST',
        body: {
          exam_id: Number(qExamId),
          subject_id: Number(qSubjectId),
          question_type: 'single_mcq',
          ...q,
          marks: 2,
          negative_marks: 0.5,
          status: 'approved',
        },
      });
      setSavedIndexes((prev) => [...prev, idx]);
      setFeedback({ type: 'ok', text: `Question #${idx + 1} saved to Question Bank.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save question.' });
    }
  };

  const handleDraftCourse = async (e: FormEvent) => {
    e.preventDefault();
    setCDrafting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ course: AiDraftedCourse }>('/api/admin/ai/draft-course', {
        method: 'POST',
        body: {
          title: cTitle.trim(),
          targetExam: cTargetExam.trim(),
          level: cLevel,
          moduleCount: Number(cModuleCount) || 3,
        },
      });
      setDraftedCourse(res.course);
      setFeedback({ type: 'ok', text: 'AI drafted course blueprint. Review and save as a Draft course below.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'AI course drafting failed.' });
    } finally {
      setCDrafting(false);
    }
  };

  const handleSaveDraftCourse = async () => {
    if (!draftedCourse) return;
    setFeedback(null);
    try {
      await apiRequest('/api/admin/lms/courses', {
        method: 'POST',
        body: {
          category_id: Number(cCategoryId),
          title_en: draftedCourse.title_en,
          title_hi: draftedCourse.title_hi,
          short_description_en: draftedCourse.short_description_en,
          short_description_hi: draftedCourse.short_description_hi,
          description_en: draftedCourse.description_en,
          description_hi: draftedCourse.description_hi,
          duration_label: draftedCourse.duration_label,
          level: cLevel,
          what_you_learn: draftedCourse.what_you_learn,
          prerequisites: draftedCourse.prerequisites,
          course_type: 'paid',
          status: 'draft',
        },
      });
      setFeedback({ type: 'ok', text: 'Draft course created in LMS & Courses! Open LMS tab to refine pricing & lessons.' });
      setDraftedCourse(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create draft course.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['ca', 'Current Affairs CMS'],
              ['ai-questions', 'AI Question Drafter'],
              ['ai-course', 'AI Course Blueprint'],
              ['pdf-csv', 'PDF AI & Bulk CSV'],
              ['arena', 'Live Battles'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                setFeedback(null);
              }}
              className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md cursor-pointer ${
                subTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs font-mono text-slate-500">
          AI: {aiStatus.configured ? `${aiStatus.model} ready` : 'Add GEMINI_API_KEY in Settings > Secrets'}
        </span>
      </div>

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

      {subTab === 'ca' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-blue-700" />
              Publish Daily Current Affairs Briefing
            </h3>

            <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-700 shrink-0" />
              <input
                type="text"
                placeholder="AI assist: enter topic (e.g. Union Budget Education Allocation)"
                value={caAiTopic}
                onChange={(e) => setCaAiTopic(e.target.value)}
                className="min-w-0 flex-1 px-3 py-1.5 text-xs border border-blue-200 rounded-lg bg-white"
              />
              <button
                type="button"
                disabled={caDrafting || !caAiTopic.trim()}
                onClick={handleDraftCurrentAffairs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {caDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Draft with AI
              </button>
            </div>

            <form onSubmit={handlePublishCa} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                required
                placeholder="Title (EN)"
                value={caTitleEn}
                onChange={(e) => setCaTitleEn(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Title (HI)"
                value={caTitleHi}
                onChange={(e) => setCaTitleHi(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={caCategory}
                onChange={(e) => setCaCategory(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="national">National</option>
                <option value="economy">Economy & RBI</option>
                <option value="science">Science & Tech</option>
                <option value="state">State Affairs</option>
                <option value="infrastructure">Railways & Infra</option>
                <option value="sports">Sports & Awards</option>
              </select>
              <input
                type="date"
                value={caDate}
                onChange={(e) => setCaDate(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={caImportance}
                onChange={(e) => setCaImportance(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="critical">High Priority</option>
                <option value="high">Important</option>
                <option value="medium">Standard</option>
              </select>
              <input
                placeholder="Exam Tags (SSC,RRB...)"
                value={caTags}
                onChange={(e) => setCaTags(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <textarea
                rows={2}
                placeholder="Summary (EN)"
                value={caSummaryEn}
                onChange={(e) => setCaSummaryEn(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <textarea
                rows={2}
                placeholder="Summary (HI)"
                value={caSummaryHi}
                onChange={(e) => setCaSummaryHi(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <textarea
                rows={3}
                placeholder="Full Briefing Body (EN)"
                value={caBodyEn}
                onChange={(e) => setCaBodyEn(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <textarea
                rows={3}
                placeholder="Full Briefing Body (HI)"
                value={caBodyHi}
                onChange={(e) => setCaBodyHi(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="sm:col-span-2 lg:col-span-4">
                <MediaUploadField
                  kind="image"
                  label="Briefing Cover Image (Direct Upload)"
                  value={caImageUrl}
                  onChange={(url) => setCaImageUrl(url)}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between gap-3">
                <span className="text-xs font-mono text-slate-500">
                  Linked Quiz Questions ready: {caQuizJson.length}
                </span>
                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Publish Briefing
                </button>
              </div>
            </form>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">Published Briefings ({articles.length})</h3>
            <div className="divide-y divide-slate-100 text-xs">
              {articles.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{a.title_en}</p>
                    <p className="text-slate-500 font-mono">
                      {a.publish_date} · {a.category} · {(a.quiz_questions || []).length} quiz Qs
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${a.title_en}`}
                    onClick={async () => {
                      await apiRequest(`/api/admin/current-affairs/${a.id}`, { method: 'DELETE' });
                      loadMeta();
                    }}
                    className="p-1.5 text-red-600 hover:text-red-800 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'ai-questions' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-700" />
            AI Bilingual Question Drafter
          </h3>
          <form onSubmit={handleDraftQuestions} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              value={qExamId}
              onChange={(e) => setQExamId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.name_en}</option>
              ))}
            </select>
            <select
              value={qSubjectId}
              onChange={(e) => setQSubjectId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name_en}</option>
              ))}
            </select>
            <input
              required
              placeholder="Topic (e.g. Percentage & Profit Loss)"
              value={qTopic}
              onChange={(e) => setQTopic(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <select
                value={qDifficulty}
                onChange={(e) => setQDifficulty(e.target.value)}
                className="flex-1 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <select
                value={qCount}
                onChange={(e) => setQCount(e.target.value)}
                className="w-16 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="5">5</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={qDrafting}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {qDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Draft MCQs
            </button>
          </form>

          {draftedQuestions.length > 0 && (
            <div className="space-y-3 pt-2">
              {draftedQuestions.map((q, idx) => {
                const isSaved = savedIndexes.includes(idx);
                return (
                  <div key={idx} className="border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">{q.question_en}</p>
                        <p className="text-slate-600 mt-0.5">{q.question_hi}</p>
                      </div>
                      <button
                        type="button"
                        disabled={isSaved}
                        onClick={() => handleSaveQuestion(q, idx)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold shrink-0 cursor-pointer ${
                          isSaved ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isSaved ? 'Saved' : 'Save to Bank'}
                      </button>
                    </div>
                    <p className="font-mono text-slate-600">
                      A: {q.option_a_en} · B: {q.option_b_en} · C: {q.option_c_en} · D: {q.option_d_en} · Ans: <strong>{q.correct_answer}</strong>
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {subTab === 'ai-course' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-700" />
            AI Course Blueprint Drafter
          </h3>
          <form onSubmit={handleDraftCourse} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              value={cCategoryId}
              onChange={(e) => setCCategoryId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {courseCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name_en}</option>
              ))}
            </select>
            <input
              required
              placeholder="Course Title (e.g. RRB ALP Science Batch)"
              value={cTitle}
              onChange={(e) => setCTitle(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              placeholder="Target Exam"
              value={cTargetExam}
              onChange={(e) => setCTargetExam(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <select
                value={cLevel}
                onChange={(e) => setCLevel(e.target.value)}
                className="flex-1 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
              <select
                value={cModuleCount}
                onChange={(e) => setCModuleCount(e.target.value)}
                className="w-16 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={cDrafting}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {cDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Draft Blueprint
            </button>
          </form>

          {draftedCourse && (
            <div className="border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="font-display text-lg font-bold text-slate-900">{draftedCourse.title_en}</h4>
                  <p className="text-slate-600">{draftedCourse.title_hi} · {draftedCourse.duration_label}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveDraftCourse}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  Create Draft Course in LMS
                </button>
              </div>
              <p className="text-slate-700 no-justify">{draftedCourse.description_en}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {draftedCourse.modules.map((m, i) => (
                  <div key={i} className="border border-slate-100 bg-slate-50 rounded-lg p-3 space-y-1.5">
                    <p className="font-semibold text-slate-900">Module {i + 1}: {m.title_en}</p>
                    <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                      {m.lessons.map((l, j) => (
                        <li key={j}>{l.title_en} ({l.lesson_type})</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {subTab === 'pdf-csv' && (
        <AdminPdfAiAndCsv
          exams={exams}
          subjects={subjects}
          onFeedback={(type, text) => setFeedback({ type, text })}
        />
      )}

      {subTab === 'arena' && (
        <AdminArenaScheduler
          onFeedback={(type, text) => setFeedback({ type, text })}
        />
      )}
    </div>
  );
}
