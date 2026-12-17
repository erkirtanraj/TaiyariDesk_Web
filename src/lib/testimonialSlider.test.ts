import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSlideCounter,
  getStudentInitials,
  resolveStoryCourseImage,
  sanitizeTestimonialPhotoUrl,
  stepSlideIndex,
  wrapSlideIndex,
} from './testimonialSlider.ts';

test('wrapSlideIndex and stepSlideIndex wrap cleanly across bounds', () => {
  assert.equal(wrapSlideIndex(0, 4), 0);
  assert.equal(wrapSlideIndex(-1, 4), 3);
  assert.equal(wrapSlideIndex(4, 4), 0);
  assert.equal(wrapSlideIndex(7, 4), 3);
  assert.equal(wrapSlideIndex(2, 0), 0);

  assert.equal(stepSlideIndex(0, -1, 4), 3);
  assert.equal(stepSlideIndex(3, 1, 4), 0);
  assert.equal(stepSlideIndex(1, 1, 4), 2);
});

test('getStudentInitials extracts 1-2 uppercase initials safely', () => {
  assert.equal(getStudentInitials('Saurabh Kumar Mahto'), 'SM');
  assert.equal(getStudentInitials('Priya Kumari'), 'PK');
  assert.equal(getStudentInitials('Anita'), 'AN');
  assert.equal(getStudentInitials(''), 'TD');
});

test('sanitizeTestimonialPhotoUrl permits safe relative/http URLs and blocks unsafe schemes', () => {
  assert.equal(
    sanitizeTestimonialPhotoUrl(' /src/assets/images/student_topper_saurabh_1797510910446.jpg '),
    '/src/assets/images/student_topper_saurabh_1797510910446.jpg'
  );
  assert.equal(sanitizeTestimonialPhotoUrl('https://cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg');
  assert.equal(sanitizeTestimonialPhotoUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeTestimonialPhotoUrl('data:text/html,<script>'), '');
});

test('resolveStoryCourseImage prefers valid course_image_url and falls back to matching category artwork', () => {
  assert.equal(
    resolveStoryCourseImage({
      course_image_url: '/src/assets/images/exam_ssc_prep_1797252798240.jpg',
      course_slug: 'ssc-cgl-2027-foundation-starter',
      exam_cleared: 'SSC CGL',
    }),
    '/src/assets/images/exam_ssc_prep_1797252798240.jpg'
  );
  assert.ok(
    resolveStoryCourseImage({
      course_image_url: '',
      course_slug: 'rrb-ntpc-cbt-master-batch',
      exam_cleared: 'RRB NTPC',
    }).includes('railway')
  );
});

test('formatSlideCounter formats two-digit slide telemetry accurately', () => {
  assert.equal(formatSlideCounter(0, 4), '01 / 04');
  assert.equal(formatSlideCounter(3, 4), '04 / 04');
  assert.equal(formatSlideCounter(0, 0), '00 / 00');
});
