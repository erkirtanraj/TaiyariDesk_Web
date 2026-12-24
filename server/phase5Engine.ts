import crypto from 'node:crypto';
import path from 'node:path';

export interface StreakSummary {
  currentStreak: number;
  longestStreak: number;
  activeToday: boolean;
  totalActiveDays: number;
}

/**
 * Compute current and longest consecutive study streak from ISO YYYY-MM-DD dates.
 */
export function computeStudyStreak(activeDates: string[], todayIso: string): StreakSummary {
  const uniqueSorted = Array.from(
    new Set(activeDates.map((d) => String(d || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
  ).sort();

  if (uniqueSorted.length === 0) {
    return { currentStreak: 0, longestStreak: 0, activeToday: false, totalActiveDays: 0 };
  }

  const dateToDayNum = (iso: string): number => {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  };

  const dayNums = uniqueSorted.map(dateToDayNum);
  const daySet = new Set(dayNums);
  const todayNum = dateToDayNum(todayIso.slice(0, 10));
  const activeToday = daySet.has(todayNum);

  // Longest streak scan
  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < dayNums.length; i += 1) {
    if (dayNums[i] === dayNums[i - 1] + 1) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 1;
    }
  }

  // Current streak counts backwards from today if active today, else yesterday (grace window)
  let currentStreak = 0;
  let cursor = activeToday ? todayNum : daySet.has(todayNum - 1) ? todayNum - 1 : -1;
  while (cursor >= 0 && daySet.has(cursor)) {
    currentStreak += 1;
    cursor -= 1;
  }

  return {
    currentStreak,
    longestStreak,
    activeToday,
    totalActiveDays: uniqueSorted.length,
  };
}

export interface SubjectPerfInput {
  subject_id?: number;
  subject_name_en: string;
  subject_name_hi?: string;
  accuracy: number;
  attempted?: number;
  correct?: number;
  incorrect?: number;
}

export interface PlannerItem {
  subject_name_en: string;
  subject_name_hi: string;
  accuracy: number;
  priority: 'high' | 'medium' | 'low';
  recommended_minutes: number;
  recommended_questions: number;
  action_en: string;
  action_hi: string;
}

/**
 * Turn real test subject breakdowns into an actionable daily weak-topic revision plan.
 */
export function buildWeakTopicPlan(
  subjectStats: SubjectPerfInput[],
  dailyMinutesGoal: number
): PlannerItem[] {
  const safeGoal = Math.max(20, Math.min(360, Number(dailyMinutesGoal) || 60));
  const valid = subjectStats
    .filter((s) => s.subject_name_en && Number.isFinite(Number(s.accuracy)))
    .sort((a, b) => Number(a.accuracy) - Number(b.accuracy))
    .slice(0, 4);

  if (valid.length === 0) return [];

  const share = Math.max(15, Math.round(safeGoal / valid.length));
  return valid.map((s) => {
    const acc = Math.round(Number(s.accuracy) * 10) / 10;
    const priority: 'high' | 'medium' | 'low' = acc < 50 ? 'high' : acc < 75 ? 'medium' : 'low';
    const recQ = priority === 'high' ? 15 : priority === 'medium' ? 10 : 5;
    return {
      subject_name_en: s.subject_name_en,
      subject_name_hi: s.subject_name_hi || s.subject_name_en,
      accuracy: acc,
      priority,
      recommended_minutes: share,
      recommended_questions: recQ,
      action_en:
        priority === 'high'
          ? `Revise core concepts & retry ${recQ} missed questions`
          : priority === 'medium'
          ? `Timed drill: ${recQ} mixed-difficulty questions`
          : `Maintain accuracy with ${recQ} quick revision items`,
      action_hi:
        priority === 'high'
          ? `मुख्य अवधारणाएँ दोहराएँ और ${recQ} गलत प्रश्न हल करें`
          : priority === 'medium'
          ? `समयबद्ध अभ्यास: ${recQ} मिश्रित प्रश्न`
          : `सटीकता बनाए रखने के लिए ${recQ} त्वरित प्रश्न`,
    };
  });
}


export type Base64DecodeResult =
  | { ok: true; buffer: Buffer }
  | { ok: false; error: string };

/** Strictly decode a base64 or base64 data-URL payload before allocating file buffers. */
export function decodeBase64Upload(raw: unknown, maxSizeBytes: number): Base64DecodeResult {
  if (typeof raw !== 'string' || !Number.isSafeInteger(maxSizeBytes) || maxSizeBytes <= 0) {
    return { ok: false, error: 'Invalid upload payload.' };
  }
  const value = raw.trim();
  if (!value) return { ok: false, error: 'File data is required.' };
  const dataUrl = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(value);
  const encoded = dataUrl ? value.slice(dataUrl[0].length) : value;
  if (!encoded || encoded.length > Math.ceil(maxSizeBytes * 4 / 3) + 8) {
    return { ok: false, error: 'File exceeds the allowed size.' };
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    return { ok: false, error: 'File data is not valid base64.' };
  }
  const buffer = Buffer.from(encoded, 'base64');
  const canonical = buffer.toString('base64');
  if (canonical.replace(/=+$/, '') !== encoded.replace(/=+$/, '')) {
    return { ok: false, error: 'File data is not valid base64.' };
  }
  if (buffer.length === 0) return { ok: false, error: 'File is empty.' };
  if (buffer.length > maxSizeBytes) return { ok: false, error: 'File exceeds the allowed size.' };
  return { ok: true, buffer };
}

export interface DetectedMedia {
  ok: boolean;
  kind?: 'image' | 'pdf';
  ext?: '.png' | '.jpg' | '.webp' | '.pdf';
  mime?: string;
  reason?: string;
}

/**
 * Strict magic-byte validation for uploaded images (PNG, JPEG, WebP) and PDFs.
 * Rejects SVG, HTML, JavaScript, and spoofed extensions.
 */
export function detectMediaMagicBytes(
  buffer: Buffer,
  allowedKinds: Array<'image' | 'pdf'>
): DetectedMedia {
  if (!buffer || buffer.length < 12) {
    return { ok: false, reason: 'File is empty or too small.' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    allowedKinds.includes('image') &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ok: true, kind: 'image', ext: '.png', mime: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (
    allowedKinds.includes('image') &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ok: true, kind: 'image', ext: '.jpg', mime: 'image/jpeg' };
  }

  // WebP: RIFF....WEBP
  if (
    allowedKinds.includes('image') &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ok: true, kind: 'image', ext: '.webp', mime: 'image/webp' };
  }

  // PDF: %PDF-
  if (allowedKinds.includes('pdf') && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { ok: true, kind: 'pdf', ext: '.pdf', mime: 'application/pdf' };
  }

  return {
    ok: false,
    reason:
      allowedKinds.includes('image') && allowedKinds.includes('pdf')
        ? 'Unsupported or invalid file content. Only PNG, JPG, WebP, and PDF files are accepted.'
        : allowedKinds.includes('image')
        ? 'Invalid image content. Only PNG, JPG, and WebP images are accepted (SVG is blocked).'
        : 'Invalid PDF content. File header must match %PDF-.',
  };
}

export function sanitizeUploadedStorageName(rawName: string, ext: string): string {
  const base = path
    .basename(String(rawName || 'upload'))
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'file';
  const rand = crypto.randomBytes(6).toString('hex');
  return `${base}-${rand}${ext}`;
}

export function isGeminiKeyConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 10);
}

export function gradeCurrentAffairsQuiz(
  questions: Array<{ id?: number; correct_answer: string }>,
  submittedAnswers: Record<string, string>
): { score: number; total: number; details: Array<{ index: number; selected: string; correct: string; isCorrect: boolean }> } {
  let score = 0;
  const details = questions.map((q, idx) => {
    const selected = String(submittedAnswers[String(idx)] ?? submittedAnswers[String(q.id ?? idx)] ?? '')
      .trim()
      .toUpperCase();
    const correct = String(q.correct_answer || '').trim().toUpperCase();
    const isCorrect = selected.length > 0 && selected === correct;
    if (isCorrect) score += 1;
    return { index: idx, selected, correct, isCorrect };
  });
  return { score, total: questions.length, details };
}
