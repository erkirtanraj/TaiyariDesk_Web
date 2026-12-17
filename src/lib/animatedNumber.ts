export interface ParsedNumericSegment {
  rawMatch: string;
  startIndex: number;
  endIndex: number;
  target: number;
  decimals: number;
  useGrouping: boolean;
  isIndianGrouping: boolean;
}

export interface ParsedFastForwardText {
  original: string;
  segments: ParsedNumericSegment[];
}

const MONTH_NAME_RE =
  /\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\b/i;

const DATE_PATTERN_RE =
  /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/;

const TIME_PATTERN_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;

const PHONE_PATTERN_RE = /\+\d{1,3}[\s-]?\d|\b\d{5}[\s-]\d{5}\b|\b\d{10,}\b/;

const CODE_ID_PATTERN_RE = /\b[A-Z]{2,6}[-_]\d{2,}|\b#\d{4,}\b/;

const HINDI_DATE_RE = /(जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)/;

/**
 * Determines whether a string represents a non-countable identifier/date/phone/timer
 * that should NOT be animated with a fast-forward counter.
 */
export function shouldSkipNumericText(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return true;
  if (trimmed.length > 48) return true;
  if (trimmed.split(/\s+/).length > 6) return true;
  if (/\b\d+\+\d+\b/.test(trimmed)) return true;
  if (DATE_PATTERN_RE.test(trimmed)) return true;
  if (TIME_PATTERN_RE.test(trimmed)) return true;
  if (PHONE_PATTERN_RE.test(trimmed)) return true;
  if (MONTH_NAME_RE.test(trimmed) || HINDI_DATE_RE.test(trimmed)) return true;
  if (CODE_ID_PATTERN_RE.test(trimmed)) return true;
  return false;
}

/**
 * Extracts countable numeric tokens from a short display string (KPI values, prices,
 * counts, percentages, durations) while skipping dates, times, phones, and IDs.
 */
export function parseFastForwardNumber(rawText: string): ParsedFastForwardText | null {
  if (shouldSkipNumericText(rawText)) return null;

  const tokenRe = /(^|[^\w.-])(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\w-])/g;
  const segments: ParsedNumericSegment[] = [];
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(rawText)) !== null) {
    const leading = match[1] ?? '';
    const numStr = match[2];
    const startIndex = match.index + leading.length;
    const endIndex = startIndex + numStr.length;

    // Skip standalone 4-digit calendar years (1900–2099) unless preceded by currency symbol
    const prevChar = startIndex > 0 ? rawText[startIndex - 1] : '';
    const isCurrency = prevChar === '₹' || prevChar === '$' || prevChar === '€' || prevChar === '£';
    const numericClean = numStr.replace(/,/g, '');
    const target = Number(numericClean);

    if (!Number.isFinite(target) || target <= 0) continue;
    if (!isCurrency && /^\d{4}$/.test(numStr) && target >= 1900 && target <= 2099) {
      continue;
    }

    const dotIdx = numericClean.indexOf('.');
    const decimals = dotIdx >= 0 ? numericClean.length - dotIdx - 1 : 0;
    const useGrouping = numStr.includes(',');
    // Detect Indian comma grouping (e.g. 1,25,000) or ₹ currency
    const isIndianGrouping = isCurrency || /^\d{1,2},\d{2},\d{3}/.test(numStr);

    segments.push({
      rawMatch: numStr,
      startIndex,
      endIndex,
      target,
      decimals,
      useGrouping,
      isIndianGrouping,
    });
  }

  if (segments.length === 0) return null;
  return { original: rawText, segments };
}

/**
 * Snappy fast-forward easing curve: accelerates immediately and smoothly lands on target.
 */
export function easeFastForward(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped === 0) return 0;
  if (clamped === 1) return 1;
  return 1 - Math.pow(1 - clamped, 3.4);
}

/**
 * Formats a single animated numeric value preserving grouping and decimal precision.
 */
export function formatNumericSegment(
  value: number,
  options: { decimals: number; useGrouping: boolean; isIndianGrouping?: boolean }
): string {
  const safeVal = Math.max(0, value);
  if (options.useGrouping) {
    const locale = options.isIndianGrouping ? 'en-IN' : 'en-US';
    return safeVal.toLocaleString(locale, {
      minimumFractionDigits: options.decimals,
      maximumFractionDigits: options.decimals,
    });
  }
  if (options.decimals > 0) {
    return safeVal.toFixed(options.decimals);
  }
  return String(Math.round(safeVal));
}

/**
 * Renders the full string at normalized progress t in [0, 1].
 * At progress >= 1, returns the exact original string with zero drift.
 */
export function formatFastForwardFrame(parsed: ParsedFastForwardText, progress: number): string {
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped >= 1) return parsed.original;

  const eased = easeFastForward(clamped);
  let out = '';
  let cursor = 0;

  for (const seg of parsed.segments) {
    out += parsed.original.slice(cursor, seg.startIndex);
    const current = seg.target * eased;
    out += formatNumericSegment(current, {
      decimals: seg.decimals,
      useGrouping: seg.useGrouping,
      isIndianGrouping: seg.isIndianGrouping,
    });
    cursor = seg.endIndex;
  }

  out += parsed.original.slice(cursor);
  return out;
}

export type NumberCountupSpeed = 'fast' | 'normal' | 'cinematic';

/**
 * Computes a snappy fast-forward animation duration (ms) scaled lightly to number magnitude and admin speed.
 */
export function computeFastForwardDuration(target: number, speed: NumberCountupSpeed = 'fast'): number {
  const abs = Math.abs(target);
  const base = abs <= 10 ? 420 : abs <= 100 ? 540 : abs <= 1000 ? 650 : 760;
  if (speed === 'normal') return Math.round(base * 1.45);
  if (speed === 'cinematic') return Math.round(base * 2.1);
  return base;
}
