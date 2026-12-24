import crypto from 'node:crypto';
import path from 'node:path';

export type EnrollmentStatus =
  | 'active'
  | 'expired'
  | 'suspended'
  | 'completed'
  | 'cancelled'
  | 'refunded';

export type LessonType =
  | 'video'
  | 'youtube'
  | 'pdf'
  | 'text'
  | 'audio'
  | 'live'
  | 'external'
  | 'assignment'
  | 'practice_test'
  | 'downloadable'
  | 'download';

export interface EnrollmentRecord {
  status: EnrollmentStatus | string;
  starts_at?: string | null;
  expires_at?: string | null;
}

export interface ProgressLessonRef {
  id: number;
  chapter_id: number;
  module_id: number;
  subject_id: number;
  is_mandatory: number;
  sort_order: number;
}

export interface LessonProgressRecord {
  lesson_id: number;
  status: 'not_started' | 'in_progress' | 'completed' | string;
  watched_seconds: number;
  watch_position_seconds: number;
  completion_percent: number;
  last_accessed_at?: string | null;
}

export interface CourseCompletionSummary {
  totalLessons: number;
  completedLessons: number;
  requiredLessons: number;
  completedRequiredLessons: number;
  completionPercent: number;
  isCourseCompleted: boolean;
  nextRecommendedLessonId: number | null;
}

/**
 * Authoritative server-side enrollment access check.
 * Never trusts client flags or payment redirect query parameters.
 */
export function isEnrollmentAccessible(
  enrollment: EnrollmentRecord | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!enrollment) return false;
  if (enrollment.status !== 'active' && enrollment.status !== 'completed') {
    return false;
  }
  if (enrollment.starts_at) {
    const startMs = Date.parse(enrollment.starts_at);
    if (!Number.isNaN(startMs) && startMs > nowMs) {
      return false;
    }
  }
  if (enrollment.expires_at) {
    const expMs = Date.parse(enrollment.expires_at);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return false;
    }
  }
  return true;
}

/**
 * Determine whether a user can open a specific lesson, enforcing preview/enrollment and drip release dates.
 */
export function canAccessLesson(params: {
  lessonIsPreview: number | boolean;
  lessonIsFree: number | boolean;
  enrollment: EnrollmentRecord | null | undefined;
  isPrivilegedStaff: boolean;
  dripReleaseAtIso?: string | null;
  nowMs?: number;
}): { allowed: boolean; reason: 'staff' | 'preview' | 'enrolled' | 'enrollment_required' | 'drip_locked'; unlockAt?: string | null } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.isPrivilegedStaff) {
    return { allowed: true, reason: 'staff' };
  }
  if (params.dripReleaseAtIso) {
    const dripMs = Date.parse(params.dripReleaseAtIso);
    if (!Number.isNaN(dripMs) && dripMs > nowMs) {
      return { allowed: false, reason: 'drip_locked', unlockAt: params.dripReleaseAtIso };
    }
  }
  if (Boolean(params.lessonIsPreview) || Boolean(params.lessonIsFree)) {
    return { allowed: true, reason: 'preview' };
  }
  if (isEnrollmentAccessible(params.enrollment, nowMs)) {
    return { allowed: true, reason: 'enrolled' };
  }
  return { allowed: false, reason: 'enrollment_required' };
}

export function canAcceptNewEnrollment(capacity: number | null | undefined, currentActiveCount: number): boolean {
  if (capacity === null || capacity === undefined || capacity <= 0) return true;
  return currentActiveCount < capacity;
}

export function isScheduledCourseLive(
  status: string,
  scheduledPublishAtIso?: string | null,
  nowMs = Date.now()
): boolean {
  if (status !== 'published') return false;
  if (!scheduledPublishAtIso) return true;
  const pubMs = Date.parse(scheduledPublishAtIso);
  if (Number.isNaN(pubMs)) return true;
  return pubMs <= nowMs;
}

/**
 * Anti-inflation watch-time delta clamping.
 * Prevents repeated page refreshes or spoofed client heartbeats from inflating study time.
 */
export function clampWatchDeltaSeconds(params: {
  reportedDeltaSec: number;
  lastHeartbeatAtIso?: string | null;
  nowMs?: number;
  maxSingleHeartbeatSec?: number;
}): number {
  const nowMs = params.nowMs ?? Date.now();
  const maxSingle = Math.max(5, params.maxSingleHeartbeatSec ?? 90);
  const raw = Number.isFinite(params.reportedDeltaSec) ? Math.floor(params.reportedDeltaSec) : 0;
  if (raw <= 0) return 0;

  let upperBound = maxSingle;
  if (params.lastHeartbeatAtIso) {
    const lastMs = Date.parse(params.lastHeartbeatAtIso);
    if (!Number.isNaN(lastMs)) {
      const elapsedSec = Math.floor((nowMs - lastMs) / 1000);
      if (elapsedSec <= 1) {
        // Ignore rapid refresh / duplicate burst within 1 second
        return 0;
      }
      // Allow actual elapsed time + 5s network jitter, capped at maxSingle
      upperBound = Math.min(maxSingle, Math.max(0, elapsedSec + 5));
    }
  }

  return Math.max(0, Math.min(raw, upperBound));
}

/**
 * Evaluate lesson completion using the configured server-side rule.
 * Client-reported playback position is a resume hint, never proof of watched time.
 */
export function evaluateLessonCompletion(params: {
  completionRule: string;
  durationSeconds: number;
  watchedSeconds: number;
  maxPositionSeconds: number;
  markCompleted: boolean;
  assignmentSubmitted: boolean;
  testPassed: boolean;
  previouslyCompleted?: boolean;
  previousCompletionPercent?: number;
}): { completionPercent: number; completed: boolean } {
  if (params.previouslyCompleted) return { completionPercent: 100, completed: true };

  const duration = Math.max(1, Number.isFinite(params.durationSeconds) ? params.durationSeconds : 1);
  const watched = Math.max(0, Number.isFinite(params.watchedSeconds) ? params.watchedSeconds : 0);
  const position = Math.max(0, Number.isFinite(params.maxPositionSeconds) ? params.maxPositionSeconds : 0);
  const watchedPercent = Math.min(100, Math.round((watched / duration) * 1000) / 10);
  const positionPercent = Math.min(100, Math.round((position / duration) * 1000) / 10);

  switch (params.completionRule) {
    case 'watch_80':
      return { completionPercent: watchedPercent, completed: watchedPercent >= 80 };
    case 'submit_assignment':
      return { completionPercent: params.assignmentSubmitted ? 100 : 0, completed: params.assignmentSubmitted };
    case 'pass_test':
      return { completionPercent: params.testPassed ? 100 : 0, completed: params.testPassed };
    case 'view_or_complete':
    default: {
      const effectivePercent = Math.max(0, Math.min(100, Number.isFinite(params.previousCompletionPercent) ? Number(params.previousCompletionPercent) : 0), positionPercent);
      const completed = params.markCompleted || effectivePercent >= 95;
      return { completionPercent: completed ? 100 : effectivePercent, completed };
    }
  }
}

/**
 * Deterministic course completion & resume pointer rollup.
 */
export function computeCourseCompletion(
  lessons: ProgressLessonRef[],
  progressByLessonId: Map<number, LessonProgressRecord>
): CourseCompletionSummary {
  const totalLessons = lessons.length;
  if (totalLessons === 0) {
    return {
      totalLessons: 0,
      completedLessons: 0,
      requiredLessons: 0,
      completedRequiredLessons: 0,
      completionPercent: 0,
      isCourseCompleted: false,
      nextRecommendedLessonId: null,
    };
  }

  let completedLessons = 0;
  let requiredLessons = 0;
  let completedRequiredLessons = 0;
  let firstIncompleteId: number | null = null;
  let mostRecentIncomplete: { id: number; ts: number } | null = null;

  for (const lesson of lessons) {
    const prog = progressByLessonId.get(lesson.id);
    const isCompleted = prog?.status === 'completed';
    const isMandatory = lesson.is_mandatory !== 0;

    if (isMandatory) requiredLessons += 1;
    if (isCompleted) {
      completedLessons += 1;
      if (isMandatory) completedRequiredLessons += 1;
    } else {
      if (firstIncompleteId === null) {
        firstIncompleteId = lesson.id;
      }
      if (prog?.last_accessed_at) {
        const ts = Date.parse(prog.last_accessed_at);
        if (!Number.isNaN(ts) && (!mostRecentIncomplete || ts > mostRecentIncomplete.ts)) {
          mostRecentIncomplete = { id: lesson.id, ts };
        }
      }
    }
  }

  const denominator = requiredLessons > 0 ? requiredLessons : totalLessons;
  const numerator = requiredLessons > 0 ? completedRequiredLessons : completedLessons;
  const completionPercent = Math.min(
    100,
    Math.max(0, Math.round((numerator / denominator) * 1000) / 10)
  );
  const isCourseCompleted = denominator > 0 && numerator >= denominator;

  return {
    totalLessons,
    completedLessons,
    requiredLessons,
    completedRequiredLessons,
    completionPercent,
    isCourseCompleted,
    nextRecommendedLessonId: mostRecentIncomplete?.id ?? firstIncompleteId ?? lessons[0].id,
  };
}

/**
 * Parse standard YouTube / unlisted YouTube URLs into privacy-enhanced embed URLs.
 */
export function extractYouTubeEmbedUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let videoId = '';

    if (host === 'youtu.be') {
      videoId = parsed.pathname.slice(1).split('/')[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v') || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/live/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      }
    }

    if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Validate safe upload metadata + magic bytes for private PDF / assignment vault.
 */
export function validateProtectedFileUpload(params: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  maxSizeBytes: number;
  allowedExtensions: string[];
}): { valid: boolean; error?: string; safeExtension?: string } {
  const rawName = String(params.fileName || '').trim();
  if (!rawName || rawName.length > 180) {
    return { valid: false, error: 'Invalid file name.' };
  }
  if (rawName.includes('\0') || rawName.includes('..') || rawName.includes('/') || rawName.includes('\\')) {
    return { valid: false, error: 'File name contains unsafe path characters.' };
  }
  const ext = path.extname(rawName).toLowerCase();
  if (!params.allowedExtensions.includes(ext)) {
    return {
      valid: false,
      error: `Unsupported file extension (${ext || 'none'}). Allowed: ${params.allowedExtensions.join(', ')}`,
    };
  }
  if (!params.buffer || params.buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (params.buffer.length > params.maxSizeBytes) {
    const maxMb = Math.round((params.maxSizeBytes / (1024 * 1024)) * 10) / 10;
    return { valid: false, error: `File exceeds the maximum allowed size of ${maxMb} MB.` };
  }

  const normalizedMime = String(params.mimeType || '').toLowerCase().trim();
  if (ext === '.pdf') {
    const header = params.buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return { valid: false, error: 'Uploaded file does not have a valid PDF file signature.' };
    }
    if (normalizedMime && !normalizedMime.includes('pdf') && normalizedMime !== 'application/octet-stream') {
      return { valid: false, error: 'MIME type does not match PDF file format.' };
    }
  }

  return { valid: true, safeExtension: ext };
}

/**
 * Strict path confinement helper ensuring resolved private vault file never escapes vault root.
 */
export function resolveSafeVaultPath(vaultRootDir: string, storedKey: string): string | null {
  const key = String(storedKey || '').trim();
  if (!key || key.includes('\0') || key.includes('..') || path.isAbsolute(key)) {
    return null;
  }
  if (!/^[a-zA-Z0-9._/-]+$/.test(key)) {
    return null;
  }
  const resolvedRoot = path.resolve(vaultRootDir);
  const candidate = path.resolve(resolvedRoot, key);
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    return null;
  }
  return candidate;
}

/**
 * Compute assignment status from due date and student submission state.
 */
export function computeAssignmentStatus(params: {
  dueAtIso?: string | null;
  submissionStatus?: string | null;
  nowMs?: number;
}): 'reviewed' | 'submitted' | 'overdue' | 'pending' {
  if (params.submissionStatus === 'reviewed') return 'reviewed';
  if (params.submissionStatus === 'submitted') return 'submitted';
  if (params.dueAtIso) {
    const dueMs = Date.parse(params.dueAtIso);
    if (!Number.isNaN(dueMs) && dueMs < (params.nowMs ?? Date.now())) {
      return 'overdue';
    }
  }
  return 'pending';
}

/**
 * Validate certificate issuance rules strictly on the server.
 */
export function checkCertificateEligibility(params: {
  enrollment: EnrollmentRecord | null | undefined;
  completionPercent: number;
  isCourseCompleted: boolean;
  courseCertificateEnabled: boolean;
  minCompletionPercent: number;
  nowMs?: number;
}): { eligible: boolean; reason?: string } {
  if (!params.courseCertificateEnabled) {
    return { eligible: false, reason: 'Certificates are not enabled for this course.' };
  }
  if (!isEnrollmentAccessible(params.enrollment, params.nowMs)) {
    return { eligible: false, reason: 'An active or completed enrollment is required.' };
  }
  const threshold = Math.min(100, Math.max(1, params.minCompletionPercent || 100));
  if (params.completionPercent < threshold || (threshold >= 100 && !params.isCourseCompleted)) {
    return {
      eligible: false,
      reason: `Complete at least ${threshold}% of mandatory lessons to unlock your certificate (current: ${params.completionPercent}%).`,
    };
  }
  return { eligible: true };
}

/**
 * Generate a unique human-readable certificate serial number.
 */
export function generateCertificateNumber(courseCode: string, userId: number, nowDate = new Date()): string {
  const year = nowDate.getUTCFullYear();
  const cleanCode = String(courseCode || 'LMS')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'LMS';
  const paddedUser = String(userId).padStart(5, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `TD-${year}-${cleanCode}-${paddedUser}-${suffix}`;
}

function escapePdfText(input: string): string {
  return String(input || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Build a valid, standards-compliant single-page PDF 1.4 binary buffer in pure Node/TS.
 */
function buildSinglePagePdf(lines: Array<{ text: string; size: number; x: number; y: number; bold?: boolean }>): Buffer {
  const streamParts: string[] = [
    '0.07 0.14 0.32 rg',
    '36 742 540 50 re f',
    '0.85 0.47 0.02 RG',
    '2 w',
    '36 44 540 698 re S',
    '0.92 0.94 0.97 RG',
    '1 w',
    '46 54 520 678 re S',
  ];

  for (const line of lines) {
    const fontKey = line.bold ? '/F2' : '/F1';
    const isHeader = line.y >= 742;
    streamParts.push(isHeader ? '1 1 1 rg' : '0.06 0.09 0.16 rg');
    streamParts.push(`BT ${fontKey} ${line.size} Tf ${line.x} ${line.y} Td (${escapePdfText(line.text)}) Tj ET`);
  }

  const streamContent = streamParts.join('\n') + '\n';
  const streamLen = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 820] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export function generateCertificatePdf(params: {
  certificateNumber: string;
  studentName: string;
  courseTitle: string;
  issuedDate: string;
  verifyUrl: string;
  headerText?: string;
  subtitleText?: string;
  signatureName?: string;
  signatureTitle?: string;
}): Buffer {
  return buildSinglePagePdf([
    { text: params.headerText || 'TAIYARIDESK  |  LEARN . PREPARE . SUCCEED', size: 15, x: 56, y: 762, bold: true },
    { text: params.subtitleText || 'CERTIFICATE OF COURSE COMPLETION', size: 22, x: 64, y: 675, bold: true },
    { text: 'This certifies that', size: 12, x: 64, y: 632 },
    { text: params.studentName, size: 24, x: 64, y: 598, bold: true },
    { text: 'has successfully completed all required modules and assessments for', size: 12, x: 64, y: 558 },
    { text: params.courseTitle.slice(0, 68), size: 16, x: 64, y: 526, bold: true },
    { text: `Certificate Serial Number: ${params.certificateNumber}`, size: 11, x: 64, y: 465, bold: true },
    { text: `Date of Issue: ${params.issuedDate}`, size: 11, x: 64, y: 444 },
    { text: `Public Verification URL: ${params.verifyUrl}`, size: 10, x: 64, y: 422 },
    { text: params.signatureName || 'Academic Director, TaiyariDesk', size: 12, x: 64, y: 155, bold: true },
    { text: params.signatureTitle || 'TaiyariDesk Competitive Examination Portal (taiyaridesk.in)', size: 10, x: 64, y: 138 },
    { text: 'Verify authenticity online using the Certificate Serial Number above.', size: 9, x: 64, y: 76 },
  ]);
}

export function generateStudyNotePdf(params: {
  title: string;
  examLabel: string;
  subjectLabel: string;
  keyPoints: string[];
}): Buffer {
  const lines: Array<{ text: string; size: number; x: number; y: number; bold?: boolean }> = [
    { text: 'TAIYARIDESK PROTECTED STUDY HANDBOOK', size: 14, x: 56, y: 762, bold: true },
    { text: params.title.slice(0, 65), size: 18, x: 60, y: 688, bold: true },
    { text: `Exam: ${params.examLabel}   |   Subject: ${params.subjectLabel}`, size: 11, x: 60, y: 660 },
    { text: 'High-Yield Revision Summary & Formula Reference:', size: 12, x: 60, y: 620, bold: true },
  ];

  let y = 590;
  for (const pt of params.keyPoints.slice(0, 14)) {
    lines.push({ text: `- ${pt.slice(0, 82)}`, size: 10, x: 64, y });
    y -= 26;
  }

  lines.push({
    text: 'Licensed exclusively for enrolled TaiyariDesk learners. Do not redistribute.',
    size: 9,
    x: 60,
    y: 78,
  });

  return buildSinglePagePdf(lines);
}

/**
 * Build Schema.org Course JSON-LD metadata for public SEO pages.
 */
export function buildCourseJsonLd(params: {
  title: string;
  description: string;
  slug: string;
  courseType: string;
  priceInr: number;
  discountPriceInr: number;
  instructorName: string;
  language: string;
  siteUrl: string;
}): Record<string, unknown> {
  const base = params.siteUrl.replace(/\/+$/, '');
  const effectivePrice =
    params.courseType === 'free'
      ? 0
      : params.discountPriceInr > 0 && params.discountPriceInr < params.priceInr
      ? params.discountPriceInr
      : params.priceInr;

  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: params.title,
    description: params.description,
    url: `${base}/courses/${params.slug}`,
    inLanguage: params.language === 'bilingual' ? ['en', 'hi'] : [params.language],
    provider: {
      '@type': 'Organization',
      name: 'TaiyariDesk',
      sameAs: base,
    },
    offers: {
      '@type': 'Offer',
      category: params.courseType === 'free' ? 'Free' : 'Paid',
      priceCurrency: 'INR',
      price: effectivePrice,
      availability: 'https://schema.org/InStock',
    },
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: 'online',
      instructor: {
        '@type': 'Person',
        name: params.instructorName,
      },
    },
  };
}

export function buildTestSeriesJsonLd(params: {
  title: string;
  description: string;
  slug: string;
  isPaid: boolean;
  priceInr: number;
  discountPriceInr?: number;
  examName: string;
  siteUrl?: string;
  testCount?: number;
}): Record<string, unknown> {
  const base = (params.siteUrl || 'https://taiyaridesk.in').replace(/\/+$/, '');
  const disc = params.discountPriceInr ?? 0;
  const effectivePrice = !params.isPaid
    ? 0
    : disc > 0 && disc < params.priceInr
    ? disc
    : params.priceInr;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: params.title,
    description: params.description,
    url: `${base}/test-series/${params.slug}`,
    category: params.examName,
    brand: { '@type': 'Organization', name: 'TaiyariDesk' },
    offers: {
      '@type': 'Offer',
      priceCurrency: 'INR',
      price: effectivePrice,
      availability: 'https://schema.org/InStock',
    },
  };
}

export function buildExamJsonLd(params: {
  title: string;
  description: string;
  slug: string;
  conductingBody: string;
  siteUrl: string;
}): Record<string, unknown> {
  const base = params.siteUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: params.title,
    description: params.description,
    url: `${base}/exams/${params.slug}`,
    about: {
      '@type': 'EducationalOccupationalCredential',
      name: params.title,
      recognizedBy: { '@type': 'Organization', name: params.conductingBody || 'Examination Board' },
    },
  };
}

export function buildSubjectJsonLd(params: {
  title: string;
  description: string;
  slug: string;
  siteUrl: string;
}): Record<string, unknown> {
  const base = params.siteUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: params.title,
    description: params.description,
    url: `${base}/subjects/${params.slug}`,
  };
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(
  entries: Array<{ loc: string; lastmod?: string; changefreq?: string; priority?: string }>
): string {
  const items = entries
    .map(
      (u) =>
        `<url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''}<changefreq>${escapeXml(
          u.changefreq || 'weekly'
        )}</changefreq><priority>${escapeXml(u.priority || '0.8')}</priority></url>`
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</urlset>`;
}

