import { isValidImageUrl, resolveCatalogImage } from './catalogMedia';
import type { TestimonialItem } from '../types';

export function wrapSlideIndex(index: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const safeTotal = Math.floor(total);
  const safeIndex = Math.trunc(Number.isFinite(index) ? index : 0);
  return ((safeIndex % safeTotal) + safeTotal) % safeTotal;
}

export function stepSlideIndex(currentIndex: number, delta: number, total: number): number {
  return wrapSlideIndex(currentIndex + delta, total);
}

export function getStudentInitials(name?: string | null): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function sanitizeTestimonialPhotoUrl(url?: string | null): string {
  if (!isValidImageUrl(url)) return '';
  return url!.trim();
}

export function resolveStoryCourseImage(story: Pick<TestimonialItem, 'course_image_url' | 'course_slug' | 'exam_cleared'>): string {
  return resolveCatalogImage({
    thumbnailUrl: story.course_image_url,
    slug: story.course_slug || story.exam_cleared,
  });
}

export function formatSlideCounter(index: number, total: number): string {
  if (total <= 0) return '00 / 00';
  const cur = String(wrapSlideIndex(index, total) + 1).padStart(2, '0');
  const max = String(total).padStart(2, '0');
  return `${cur} / ${max}`;
}
