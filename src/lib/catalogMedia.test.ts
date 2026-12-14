import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CATALOG_BACKGROUND_IMAGE_URL,
  CATEGORY_IMAGE_MAP,
  isValidImageUrl,
  resolveCatalogImage,
  resolveCategoryAccent,
} from './catalogMedia';

test('resolveCatalogImage prefers valid custom thumbnailUrl and rejects unsafe schemes', () => {
  assert.equal(
    resolveCatalogImage({ thumbnailUrl: '/uploads/custom-course.jpg', categorySlug: 'ssc' }),
    '/uploads/custom-course.jpg'
  );
  assert.equal(
    resolveCatalogImage({ thumbnailUrl: 'javascript:alert(1)', categorySlug: 'railway' }),
    CATEGORY_IMAGE_MAP.railway
  );
  assert.equal(isValidImageUrl('https://cdn.example.com/card.jpg'), true);
  assert.equal(isValidImageUrl('data:text/html,boom'), false);
});

test('resolveCatalogImage maps all core exam categories and exam slugs accurately', () => {
  assert.equal(resolveCatalogImage({ categorySlug: 'ssc' }), CATEGORY_IMAGE_MAP.ssc);
  assert.equal(resolveCatalogImage({ categorySlug: 'railway' }), CATEGORY_IMAGE_MAP.railway);
  assert.equal(resolveCatalogImage({ categorySlug: 'teaching' }), CATEGORY_IMAGE_MAP.teaching);
  assert.equal(resolveCatalogImage({ categorySlug: 'jharkhand' }), CATEGORY_IMAGE_MAP.jharkhand);
  assert.equal(resolveCatalogImage({ categorySlug: 'other-exams' }), CATEGORY_IMAGE_MAP['other-exams']);

  // Slug fallback when categorySlug omitted
  assert.equal(resolveCatalogImage({ slug: 'jssc-cgl' }), CATEGORY_IMAGE_MAP.jharkhand);
  assert.equal(resolveCatalogImage({ slug: 'rrb-ntpc' }), CATEGORY_IMAGE_MAP.railway);
  assert.equal(resolveCatalogImage({ slug: 'ctet-paper-1' }), CATEGORY_IMAGE_MAP.teaching);
  assert.equal(resolveCatalogImage({ slug: 'ssc-chsl' }), CATEGORY_IMAGE_MAP.ssc);
  assert.equal(resolveCatalogImage({ slug: 'unknown-item' }), CATEGORY_IMAGE_MAP.default);
});

test('catalog background and RGB category accents return valid assets and tones', () => {
  assert.ok(CATALOG_BACKGROUND_IMAGE_URL.startsWith('/src/assets/images/'));
  assert.equal(resolveCategoryAccent('ssc'), 'blue');
  assert.equal(resolveCategoryAccent('railway'), 'green');
  assert.equal(resolveCategoryAccent('teaching'), 'red');
});
