export type Locale = 'en' | 'hi';

export interface RoleLabel {
  slug: string;
  name_en: string;
  name_hi: string;
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  preferred_locale: Locale;
  status: string;
  email_verified_at: string | null;
  roles: string[];
  roleLabels: RoleLabel[];
  permissions: string[];
}

export interface HomepageSection {
  id: number;
  section_key: string;
  title_en: string;
  title_hi: string;
  subtitle_en: string;
  subtitle_hi: string;
  cta_label_en: string;
  cta_label_hi: string;
  sort_order: number;
  is_active: number;
}

export interface ExamCategory {
  id: number;
  slug: string;
  name_en: string;
  name_hi: string;
  description_en: string;
  description_hi: string;
  sort_order: number;
  is_active: number;
  exam_count?: number;
}

export interface ExamItem {
  id: number;
  category_id: number;
  category_slug?: string;
  category_name_en?: string;
  category_name_hi?: string;
  slug: string;
  name_en: string;
  name_hi: string;
  short_code: string;
  description_en: string;
  description_hi: string;
  conducting_body: string;
  exam_level: string;
  upcoming_date: string | null;
  is_popular: number;
  is_active: number;
  thumbnail_url?: string | null;
  subject_count?: number;
  topic_count?: number;
}

export interface TopicItem {
  id: number;
  subject_id: number;
  slug: string;
  name_en: string;
  name_hi: string;
  weightage_note: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  sort_order: number;
  subject_name_en?: string;
  exam_name_en?: string;
}

export interface SubjectItem {
  id: number;
  exam_id: number;
  slug: string;
  subject_code?: string;
  icon_name?: string;
  image_url?: string;
  name_en: string;
  name_hi: string;
  description_en: string;
  description_hi: string;
  sort_order: number;
  is_active?: number;
  exam_name_en?: string;
  exam_slug?: string;
  topic_count?: number;
  course_count?: number;
  test_series_count?: number;
  topics?: TopicItem[];
}

export interface SubjectDetailPayload {
  subject: SubjectItem;
  exams: Array<{ id: number; slug: string; name_en: string; name_hi: string }>;
  topics: TopicItem[];
  linkedCourses: CourseSummaryItem[];
  linkedTestSeries: TestSeriesItem[];
  seo: {
    title: string;
    description: string;
    canonical: string;
    jsonLd: Record<string, unknown>;
  };
}

export interface InstructorItem {
  id: number;
  name_en: string;
  name_hi: string;
  specialization_en: string;
  specialization_hi: string;
  experience_years: number;
  qualification: string;
  bio_en: string;
  bio_hi: string;
  avatar_url: string;
}

export interface TestimonialItem {
  id: number;
  student_name: string;
  exam_cleared: string;
  rank_or_result: string;
  exam_score?: string;
  state_ranking?: string;
  location: string;
  photo_url?: string;
  course_slug?: string;
  course_title_en?: string;
  course_title_hi?: string;
  course_image_url?: string;
  batch_year?: string;
  quote_en: string;
  quote_hi: string;
  sort_order?: number;
  is_active?: number;
}

export interface FaqItem {
  id: number;
  question_en: string;
  question_hi: string;
  answer_en: string;
  answer_hi: string;
}

export interface CatalogPreview {
  id: number;
  item_type: 'test_series' | 'course' | 'free_mock' | 'study_material';
  exam_slug: string;
  title_en: string;
  title_hi: string;
  meta_en: string;
  meta_hi: string;
  access_type: string;
  phase_tag: string;
}

export interface CmsPage {
  id?: number;
  slug: string;
  page_type: string;
  title_en: string;
  title_hi: string;
  excerpt_en: string;
  excerpt_hi: string;
  body_en?: string;
  body_hi?: string;
  is_published?: number;
  updated_at?: string;
}

export interface PublicBootstrap {
  settings: Record<string, string>;
  sections: HomepageSection[];
  categories: ExamCategory[];
  popularExams: ExamItem[];
  upcomingExams: ExamItem[];
  instructors: InstructorItem[];
  testimonials: TestimonialItem[];
  faqs: FaqItem[];
  catalogPreviews: CatalogPreview[];
  pages: CmsPage[];
  stats: {
    categories: number;
    exams: number;
    subjects: number;
    topics: number;
    instructors: number;
    students: number;
  };
}

// ---------------------------------------------------------------------------
// Phase 2: Online Examination & Test Series Types
// ---------------------------------------------------------------------------

export type QuestionType =
  | 'single_mcq'
  | 'multi_mcq'
  | 'true_false'
  | 'numerical'
  | 'assertion_reason'
  | 'match'
  | 'passage';

export type PaletteStatus =
  | 'not_visited'
  | 'not_answered'
  | 'answered'
  | 'marked_review'
  | 'answered_marked';

export interface PublicTestSummary {
  id: number;
  test_series_id: number | null;
  exam_id: number;
  slug: string;
  title_en: string;
  title_hi: string;
  test_type: string;
  instructions_en?: string;
  instructions_hi?: string;
  duration_seconds: number;
  total_marks: number;
  passing_marks: number;
  negative_marking: number;
  is_free: number;
  attempt_limit: number;
  leaderboard_public?: number;
  starts_at?: string | null;
  ends_at?: string | null;
  language_mode?: string;
  exam_name_en?: string;
  exam_name_hi?: string;
  question_count: number;
  submission_count: number;
  has_access?: boolean;
  attempts_used?: number;
  max_attempts?: number;
  remaining_attempts?: number;
  best_score?: number | null;
  best_accuracy?: number | null;
  active_attempt_id?: number | null;
}

export interface TestSeriesItem {
  id: number;
  category_id: number;
  exam_id: number;
  subject_id?: number | null;
  slug: string;
  series_code?: string;
  series_type?: string;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  thumbnail_url?: string;
  instructor_name?: string;
  difficulty?: string;
  passing_percentage?: number;
  validity_days?: number;
  language?: string;
  is_paid: number;
  price_inr: number;
  discount_price_inr: number;
  status: string;
  exam_slug: string;
  exam_name_en: string;
  exam_name_hi: string;
  category_slug: string;
  category_name_en: string;
  category_name_hi: string;
  subject_slug?: string | null;
  subject_name_en?: string | null;
  subject_name_hi?: string | null;
  test_count?: number;
  attempt_count?: number;
  has_access?: boolean;
  effective_price_inr?: number;
  tests: PublicTestSummary[];
}

export interface TestSeriesDetailPayload {
  series: TestSeriesItem;
  tests: PublicTestSummary[];
  offers: CourseOfferItem[];
  seo: {
    title: string;
    description: string;
    canonical: string;
    jsonLd: Record<string, unknown>;
  };
}

export interface CbtSection {
  id: number;
  name_en: string;
  name_hi: string;
  section_duration_seconds: number | null;
  sort_order: number;
}

export interface CbtQuestion {
  id: number;
  question_type: QuestionType;
  question_en: string;
  question_hi: string;
  passage_en: string;
  passage_hi: string;
  question_image_url: string;
  option_a_en: string;
  option_a_hi: string;
  option_b_en: string;
  option_b_hi: string;
  option_c_en: string;
  option_c_hi: string;
  option_d_en: string;
  option_d_hi: string;
  marks: number;
  negative_marks: number;
  difficulty: string;
  subject_id: number;
  subject_name_en: string;
  subject_name_hi: string;
  section_id: number | null;
  sort_order: number;
}

export interface CbtSavedAnswer {
  question_id: number;
  selected_answer: string | null;
  palette_status: PaletteStatus;
  time_spent_seconds: number;
}

export interface CbtAttemptPayload {
  expired?: boolean;
  status?: string;
  attemptId?: number;
  attempt?: {
    id: number;
    test_id: number;
    status: string;
    started_at: string;
    server_deadline_at: string;
    server_now: string;
    remaining_seconds: number;
  };
  test?: {
    id: number;
    title_en: string;
    title_hi: string;
    instructions_en: string;
    instructions_hi: string;
    duration_seconds: number;
    total_marks: number;
    negative_marking: number;
    randomize_options: number;
    language_mode: string;
  };
  sections?: CbtSection[];
  questions?: CbtQuestion[];
  savedAnswers?: CbtSavedAnswer[];
}

export interface SubjectBreakdownItem {
  subject_id: number;
  subject_name_en: string;
  subject_name_hi: string;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  score: number;
  max_marks: number;
  accuracy: number;
  time_spent_seconds: number;
}

export interface SolutionItem {
  id: number;
  question_type: QuestionType;
  question_en: string;
  question_hi: string;
  passage_en: string;
  passage_hi: string;
  option_a_en: string;
  option_a_hi: string;
  option_b_en: string;
  option_b_hi: string;
  option_c_en: string;
  option_c_hi: string;
  option_d_en: string;
  option_d_hi: string;
  correct_answer: string;
  selected_answer: string | null;
  status: 'correct' | 'incorrect' | 'unattempted';
  marks_awarded: number;
  marks: number;
  negative_marks: number;
  explanation_en: string;
  explanation_hi: string;
  subject_name_en: string;
  subject_name_hi: string;
  time_spent_seconds?: number;
  pace_tag?: 'fast_correct' | 'slow_correct' | 'rushed_mistake' | 'time_sink' | 'skipped';
}

export interface LeaderboardEntryItem {
  rank_position: number;
  percentile: number;
  final_score: number;
  accuracy: number;
  time_taken_seconds: number;
  display_name: string;
  is_current_user?: boolean;
}

export interface ExamResultPayload {
  pendingRelease: boolean;
  releaseAt?: string;
  answerKeyReleased?: boolean;
  test: {
    id: number;
    title_en: string;
    title_hi: string;
    exam_name_en?: string;
    exam_name_hi?: string;
    passing_marks?: number;
    leaderboard_finalized?: boolean;
  };
  result?: {
    id: number;
    attempt_id: number;
    total_questions: number;
    attempted_questions: number;
    correct_answers: number;
    incorrect_answers: number;
    unattempted_questions: number;
    positive_marks: number;
    negative_marks: number;
    final_score: number;
    max_marks: number;
    accuracy: number;
    time_taken_seconds: number;
    passed: number;
    subject_breakdown: SubjectBreakdownItem[];
    section_breakdown: Array<{
      section_id: number | null;
      section_name_en: string;
      total: number;
      attempted: number;
      correct: number;
      incorrect: number;
      score: number;
      max_marks: number;
      accuracy: number;
    }>;
    strong_subjects: string[];
    weak_subjects: string[];
  };
  ranking?: {
    rank_position: number | null;
    percentile: number | null;
    total_participants: number;
    status: 'Preliminary' | 'Final';
  };
  paceAnalytics?: {
    student_time_seconds: number;
    topper_time_seconds: number;
    cohort_avg_time_seconds: number;
    total_questions: number;
    duration_seconds: number;
    student_avg_per_q: number;
    topper_avg_per_q: number;
    cohort_avg_per_q: number;
    target_per_q: number;
    pace_delta_vs_topper_seconds: number;
    verdict: 'faster_than_topper' | 'on_pace' | 'slightly_slow' | 'needs_speed';
    counts: {
      fast_correct: number;
      slow_correct: number;
      rushed_mistake: number;
      time_sink: number;
      skipped: number;
    };
  };
  leaderboard?: LeaderboardEntryItem[];
  previousAttempts?: Array<{
    attempt_id: number;
    attempt_number: number;
    final_score: number;
    max_marks: number;
    accuracy: number;
    time_taken_seconds: number;
    created_at: string;
  }>;
  solutions?: SolutionItem[];
}

export interface StudentExamsHubPayload {
  ongoingAttempts: Array<{
    attempt_id: number;
    test_id: number;
    server_deadline_at: string;
    started_at: string;
    title_en: string;
    title_hi: string;
    duration_seconds: number;
    total_marks: number;
    remaining_seconds: number;
  }>;
  completedAttempts: Array<{
    attempt_id: number;
    test_id: number;
    title_en: string;
    title_hi: string;
    exam_name_en: string;
    final_score: number;
    max_marks: number;
    accuracy: number;
    time_taken_seconds: number;
    passed: boolean;
    rank_position: number | null;
    percentile: number | null;
    created_at: string;
  }>;
  myTestSeries?: Array<{
    id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    series_type: string;
    thumbnail_url?: string;
    is_paid: number;
    validity_days?: number;
    exam_name_en: string;
    exam_name_hi: string;
    access_source: 'purchased' | 'subscription' | 'attempted';
    access_status: string;
    expires_at: string | null;
    total_tests: number;
    completed_tests: number;
    remaining_attempts_total: number;
  }>;
  analytics: {
    totalAttempts: number;
    overallAccuracy: number;
    totalCorrect: number;
    totalIncorrect: number;
    totalUnattempted: number;
    avgTimeSeconds: number;
    subjectPerformance: Array<{
      name_en: string;
      name_hi: string;
      correct: number;
      attempted: number;
      score: number;
      max_marks: number;
      time_sec: number;
      accuracy: number;
    }>;
    strongSubjects: string[];
    weakSubjects: string[];
    attemptTrend: Array<{
      label: string;
      percentage: number;
      accuracy: number;
      time_taken_seconds: number;
    }>;
  };
}

// ---------------------------------------------------------------------------
// Phase 3: Complete LMS & Online Coaching Types
// ---------------------------------------------------------------------------

export interface CourseCategoryItem {
  id: number;
  slug: string;
  name_en: string;
  name_hi: string;
  description_en: string;
  description_hi: string;
  sort_order: number;
  is_active: number;
  course_count?: number;
}

export interface CourseReviewItem {
  id: number;
  course_id: number;
  user_id: number;
  user_name?: string;
  rating: number;
  title?: string;
  comment?: string;
  status?: string;
  created_at: string;
}

export interface CourseAnnouncementItem {
  id: number;
  course_id: number;
  course_slug?: string;
  course_title_en?: string;
  course_title_hi?: string;
  title_en: string;
  title_hi: string;
  body_en: string;
  body_hi: string;
  is_pinned: number;
  created_at: string;
}

export interface CourseQuestionItem {
  id: number;
  course_id: number;
  lesson_id: number | null;
  user_id: number;
  user_name?: string;
  question_text: string;
  reply_text?: string | null;
  replied_by_name?: string | null;
  replied_at?: string | null;
  status: string;
  created_at: string;
}

export interface CourseOfferItem {
  code: string;
  title_en: string;
  title_hi: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  min_order_paise: number;
  max_discount_paise: number | null;
  expires_at: string | null;
}

export interface StudentBookmarkItem {
  id: number;
  entity_type: 'course' | 'lesson' | 'test_series' | string;
  entity_id: number;
  title_en?: string;
  title_hi?: string;
  slug?: string;
  created_at: string;
}

export interface CourseSummaryItem {
  id: number;
  category_id: number;
  exam_id: number | null;
  slug: string;
  course_code: string;
  title_en: string;
  title_hi: string;
  short_description_en: string;
  short_description_hi: string;
  description_en: string;
  description_hi: string;
  course_type: 'free' | 'paid' | 'subscription';
  course_format?: string;
  price_inr: number;
  discount_price_inr: number;
  duration_label: string;
  validity_days?: number;
  enrollment_capacity?: number;
  scheduled_publish_at?: string | null;
  language: string;
  level: string;
  what_you_learn: string[];
  prerequisites: string[];
  features: string[];
  starts_at: string | null;
  ends_at: string | null;
  status: 'draft' | 'published' | 'unpublished' | 'archived';
  is_featured: number;
  certificate_enabled: number;
  min_completion_percent: number;
  thumbnail_url?: string | null;
  banner_url?: string | null;
  category_slug: string;
  category_name_en: string;
  category_name_hi: string;
  exam_name_en?: string;
  exam_name_hi?: string;
  instructor_name_en: string;
  instructor_name_hi: string;
  instructor_specialization_en?: string;
  instructor_experience_years?: number;
  subject_count?: number;
  module_count?: number;
  chapter_count?: number;
  lesson_count?: number;
  total_video_seconds?: number;
  enrolled_count?: number;
  material_count?: number;
  live_class_count?: number;
  rating_avg?: number;
  review_count?: number;
  is_bookmarked?: boolean;
  is_full?: boolean;
  my_enrollment_status?: string | null;
}

export interface CurriculumLesson {
  id: number;
  chapter_id: number;
  course_id: number;
  slug: string;
  title_en: string;
  title_hi: string;
  lesson_type: string;
  summary_en: string;
  summary_hi: string;
  duration_seconds: number;
  is_preview: number;
  is_free: number;
  is_mandatory: number;
  allow_download?: number;
  completion_rule?: string;
  drip_release_at?: string | null;
  unlock_at?: string | null;
  practice_test_id: number | null;
  sort_order: number;
  can_access?: boolean;
  access_reason?: string;
  progress_status?: string;
  watch_position_seconds?: number;
  completion_percent?: number;
}

export interface CurriculumChapter {
  id: number;
  module_id: number;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  sort_order: number;
  lessons: CurriculumLesson[];
  lesson_count: number;
  completed_count: number;
}

export interface CurriculumModule {
  id: number;
  subject_id: number;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  sort_order: number;
  chapters: CurriculumChapter[];
  lesson_count: number;
  completed_count: number;
}

export interface CurriculumSubject {
  id: number;
  course_id: number;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  sort_order: number;
  modules: CurriculumModule[];
  lesson_count: number;
  completed_count: number;
}

export interface CourseDetailPayload {
  course: CourseSummaryItem;
  curriculum: CurriculumSubject[];
  enrollment: {
    id: number;
    status: string;
    enrollment_type: string;
    enrolled_at: string;
    expires_at: string | null;
  } | null;
  enrollmentAccessible: boolean;
  progress: {
    total_lessons: number;
    completed_lessons: number;
    completion_percent: number;
    total_study_seconds: number;
    last_lesson_id: number | null;
  } | null;
  liveClasses: Array<{
    id: number;
    title_en: string;
    title_hi: string;
    description_en: string;
    description_hi: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    instructor_name: string;
    language: string;
    status: string;
    meeting_url: string;
    recording_url: string;
  }>;
  materials: Array<{
    id: number;
    title_en: string;
    title_hi: string;
    description_en: string;
    description_hi: string;
    subject_name: string;
    chapter_name: string;
    access_type: string;
    file_name: string;
    file_size_bytes: number;
    download_count: number;
  }>;
  certificate: {
    certificate_number: string;
    issued_at: string;
    completion_percent: number;
  } | null;
  reviews?: CourseReviewItem[];
  myReview?: CourseReviewItem | null;
  ratingSummary?: {
    average: number;
    count: number;
  };
  announcements?: CourseAnnouncementItem[];
  linkedSubjects?: Array<{ id: number; slug: string; name_en: string; name_hi: string; subject_code?: string }>;
  offers?: CourseOfferItem[];
  isBookmarked?: boolean;
  seo: {
    canonicalUrl: string;
    metaTitle: string;
    metaDescription: string;
    metaKeywords: string;
    jsonLd: Record<string, unknown>;
    breadcrumbs: Array<{ label: string; path: string }>;
  };
}

export interface LessonPreviewPayload {
  lesson: {
    id: number;
    course_id: number;
    title_en: string;
    title_hi: string;
    lesson_type: string;
    summary_en: string;
    summary_hi: string;
    content_en: string;
    content_hi: string;
    notes_en?: string;
    notes_hi?: string;
    duration_seconds: number;
    allow_download?: number;
    external_url?: string;
    course_slug: string;
    course_title_en: string;
    course_title_hi: string;
  };
  video: {
    provider: string;
    video_url: string;
    embed_url: string;
    duration_seconds: number;
    thumbnail_url?: string;
    security_note?: string;
  } | null;
  attachments: Array<{
    id: number;
    title_en: string;
    title_hi: string;
    material_id: number | null;
    external_url: string;
    file_name?: string;
    file_size_bytes?: number;
  }>;
  isPreviewOnly: boolean;
}

export interface LessonDetailPayload {
  lesson: CurriculumLesson & {
    content_en: string;
    content_hi: string;
    notes_en?: string;
    notes_hi?: string;
    external_url: string;
    course_slug: string;
    course_title_en: string;
    course_title_hi: string;
    chapter_title_en: string;
    chapter_title_hi: string;
    module_title_en: string;
    module_title_hi: string;
    subject_title_en: string;
    subject_title_hi: string;
  };
  questions?: CourseQuestionItem[];
  video: {
    provider: string;
    video_url: string;
    embed_url: string;
    duration_seconds: number;
    security_note: string;
  } | null;
  attachments: Array<{
    id: number;
    title_en: string;
    title_hi: string;
    material_id: number | null;
    external_url: string;
    file_name?: string;
    file_size_bytes?: number;
    access_type?: string;
  }>;
  practiceTest: {
    id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    duration_seconds: number;
    total_marks: number;
    passing_marks: number;
    negative_marking: number;
    question_count: number;
  } | null;
  assignment: {
    id: number;
    title_en: string;
    title_hi: string;
    instructions_en: string;
    instructions_hi: string;
    max_marks: number;
    passing_marks: number;
    due_at: string | null;
    computed_status: 'pending' | 'submitted' | 'reviewed' | 'overdue';
    submissions: Array<{
      id: number;
      submission_text: string;
      file_name: string;
      status: string;
      submitted_at: string;
      marks_awarded?: number | null;
      grade_label?: string | null;
      feedback_text?: string | null;
      reviewed_at?: string | null;
    }>;
  } | null;
  progress: {
    status: string;
    watch_position_seconds: number;
    watched_seconds: number;
    completion_percent: number;
  } | null;
  accessReason: string;
}

export interface StudentLmsHubPayload {
  enrolledCourses: Array<{
    id: number;
    course_id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    category_name_en: string;
    category_name_hi: string;
    course_type: string;
    status: string;
    duration_label: string;
    total_lessons: number;
    completed_lessons: number;
    completion_percent: number;
    total_study_seconds: number;
    last_lesson_id: number | null;
    certificate_enabled: number;
    certificate_number: string | null;
  }>;
  continueLearning: Array<{
    course_id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    completion_percent: number;
    last_lesson_id: number | null;
  }>;
  recentLessons: Array<{
    lesson_id: number;
    course_slug: string;
    course_title_en: string;
    course_title_hi: string;
    title_en: string;
    title_hi: string;
    lesson_type: string;
    status: string;
    completion_percent: number;
    last_accessed_at: string;
  }>;
  upcomingLiveClasses: Array<{
    id: number;
    course_slug: string;
    course_title_en: string;
    course_title_hi: string;
    title_en: string;
    title_hi: string;
    instructor_name: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    meeting_url: string;
    recording_url: string;
    status: string;
  }>;
  assignments: Array<{
    id: number;
    course_id: number;
    course_slug: string;
    course_title_en: string;
    course_title_hi: string;
    lesson_id: number | null;
    title_en: string;
    title_hi: string;
    instructions_en: string;
    instructions_hi: string;
    max_marks: number;
    due_at: string | null;
    computed_status: 'pending' | 'submitted' | 'reviewed' | 'overdue';
    submission_id: number | null;
    marks_awarded: number | null;
    grade_label: string | null;
    feedback_text: string | null;
  }>;
  studyMaterials: Array<{
    id: number;
    course_title_en: string | null;
    course_title_hi: string | null;
    subject_name: string;
    chapter_name: string;
    title_en: string;
    title_hi: string;
    access_type: string;
    file_name: string;
    file_size_bytes: number;
    download_count: number;
  }>;
  completedCourses: Array<{
    course_id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    completion_percent: number;
    certificate_number: string | null;
  }>;
  certificates: Array<{
    id: number;
    certificate_number: string;
    course_id: number;
    course_slug: string;
    course_title_snapshot: string;
    course_title_hi?: string;
    completion_percent: number;
    issued_at: string;
  }>;
  learningStats: {
    activeEnrollments: number;
    totalLessonsCompleted: number;
    completedCoursesCount: number;
    certificatesCount: number;
    totalStudyMinutes: number;
  };
  bookmarks?: StudentBookmarkItem[];
  announcements?: CourseAnnouncementItem[];
  incompleteChapters?: Array<{
    course_id: number;
    course_slug: string;
    course_title_en: string;
    course_title_hi: string;
    chapter_id: number;
    chapter_title_en: string;
    chapter_title_hi: string;
    total_lessons: number;
    completed_lessons: number;
    next_lesson_id: number | null;
  }>;
}

// ---------------------------------------------------------------------------
// Phase 4: Payment Gateway, Subscription & Revenue Management Types
// ---------------------------------------------------------------------------

export type MonetizedProductType =
  | 'course'
  | 'test_series'
  | 'mock_test'
  | 'pdf_material'
  | 'material_bundle'
  | 'subscription_plan'
  | 'course_bundle';

export interface CourseBundleItem {
  id: number;
  slug: string;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  thumbnail_url?: string;
  price_paise: number;
  discount_price_paise: number;
  validity_days: number;
  is_active: number;
  is_featured: number;
  course_ids?: number[];
  test_series_ids?: number[];
  individual_total_inr?: number;
  has_access?: boolean;
  courses?: Array<{ course_id: number; slug: string; title_en: string; title_hi: string; price_inr: number; discount_price_inr: number }>;
  testSeries?: Array<{ test_series_id: number; slug: string; title_en: string; title_hi: string; price_inr: number; discount_price_inr: number }>;
}

export interface PaymentPublicConfig {
  gateway: {
    provider: 'razorpay';
    enabled: boolean;
    mode: 'test' | 'live';
    keyId: string;
    hasRealKeys: boolean;
    simulatorAvailable: boolean;
  };
  tax: {
    gstEnabled: boolean;
    pricingMode: 'inclusive' | 'exclusive';
    defaultGstRateBps: number;
    sellerStateCode: string;
  };
  walletEnabled: boolean;
  referral: {
    enabled: boolean;
    minOrderPaise: number;
    rewardType: 'coupon' | 'wallet' | string;
    rewardPaise: number;
  };
}

export interface SubscriptionPlanItem {
  id: number;
  slug: string;
  name_en: string;
  name_hi: string;
  description_en: string;
  description_hi: string;
  billing_cycle: 'monthly' | 'quarterly' | 'annual' | string;
  duration_days: number;
  price_paise: number;
  discount_price_paise: number;
  includes_all_courses: number;
  includes_all_test_series: number;
  includes_all_pdfs: number;
  attempt_limit_bonus: number;
  is_featured: number;
  is_active: number;
  is_active_for_user?: boolean;
}

export interface PaidMaterialStoreItem {
  id: number;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  subject_name: string;
  chapter_name: string;
  file_name: string;
  file_size_bytes: number;
  download_count: number;
  price_paise: number;
  discount_price_paise: number;
  max_downloads: number;
  validity_days: number;
  has_access: boolean;
}

export interface MaterialBundleItem {
  id: number;
  slug: string;
  title_en: string;
  title_hi: string;
  description_en: string;
  description_hi: string;
  price_paise: number;
  discount_price_paise: number;
  max_downloads_per_pdf: number;
  validity_days: number;
  items: Array<{
    bundle_id: number;
    material_id: number;
    title_en: string;
    title_hi: string;
  }>;
}

export interface CartPricedLineItem {
  cart_item_id?: number;
  product_type: MonetizedProductType;
  product_id: number;
  title_en: string;
  title_hi: string;
  unit_price_paise: number;
  quantity: number;
  original_paise: number;
  discount_paise: number;
  taxable_paise: number;
  tax_rate_bps: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  tax_paise: number;
  final_paise: number;
  validity_days?: number | null;
}

export interface AvailableCouponItem {
  id: number;
  code: string;
  title_en: string;
  title_hi: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  min_order_paise: number;
  max_discount_paise: number | null;
  first_purchase_only: number | boolean;
  applicable_product_type: string;
  expires_at: string | null;
  eligible: boolean;
  ineligible_reason?: string | null;
  estimated_discount_paise: number;
}

export interface CartStatePayload {
  cartId: number;
  couponCode: string | null;
  couponId: number | null;
  walletEnabled: boolean;
  walletBalancePaise: number;
  itemsWithIds: CartPricedLineItem[];
  availableCoupons?: AvailableCouponItem[];
  summary: {
    items: CartPricedLineItem[];
    original_paise: number;
    discount_paise: number;
    taxable_paise: number;
    cgst_paise: number;
    sgst_paise: number;
    igst_paise: number;
    tax_paise: number;
    wallet_applied_paise: number;
    final_payable_paise: number;
    tax_type?: 'none' | 'cgst_sgst' | 'igst';
    is_intra_state: boolean;
    applied_coupon_code: string | null;
    coupon_error: string | null;
  };
}

export interface FinanceOrderItemRow {
  id: number;
  order_id: number;
  product_type: MonetizedProductType;
  product_id: number;
  title_en: string;
  title_hi: string;
  quantity: number;
  original_paise: number;
  discount_paise: number;
  tax_paise: number;
  final_paise: number;
}

export interface FinanceOrderRow {
  id: number;
  order_number: string;
  user_id: number;
  student_name?: string;
  student_email?: string;
  status: string;
  currency: string;
  original_paise: number;
  discount_paise: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  tax_paise: number;
  wallet_applied_paise: number;
  final_paise: number;
  refunded_paise: number;
  coupon_code: string | null;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  paid_at: string | null;
  created_at: string;
  items?: FinanceOrderItemRow[];
}

export interface StudentFinanceHubPayload {
  orders: FinanceOrderRow[];
  payments: Array<{
    id: number;
    order_id: number;
    gateway_order_id: string;
    gateway_payment_id: string | null;
    amount_paise: number;
    method: string;
    status: string;
    created_at: string;
  }>;
  invoices: Array<{
    id: number;
    invoice_number: string;
    order_id: number;
    order_number: string;
    order_status: string;
    final_paise: number;
    tax_paise: number;
    issued_at: string;
  }>;
  subscriptions: Array<{
    id: number;
    plan_id: number;
    name_en: string;
    name_hi: string;
    billing_cycle: string;
    duration_days: number;
    status: string;
    starts_at: string;
    expires_at: string;
    cancel_renewal_requested: number;
    includes_all_courses: number;
    includes_all_test_series: number;
    includes_all_pdfs: number;
  }>;
  entitlements: Array<{
    id: number;
    product_type: MonetizedProductType;
    product_id: number;
    title_en: string;
    title_hi: string;
    status: string;
    downloads_used: number;
    max_downloads: number | null;
    starts_at: string;
    expires_at: string | null;
  }>;
  refundRequests: Array<{
    id: number;
    order_id: number;
    order_number: string;
    order_final_paise: number;
    requested_paise: number;
    reason: string;
    status: string;
    admin_note: string;
    gateway_refund_id: string | null;
    gateway_refund_status: string | null;
    refunded_amount_paise: number | null;
    created_at: string;
  }>;
  couponHistory: Array<{
    id: number;
    code: string;
    title_en: string;
    title_hi: string;
    order_number: string;
    discount_paise: number;
    status: string;
    created_at: string;
  }>;
  referral: {
    enabled: boolean;
    code: string;
    minOrderPaise: number;
    rewardPaise: number;
    rewardType: string;
    history: Array<{
      id: number;
      referred_name: string;
      status: string;
      created_at: string;
      qualified_at: string | null;
      reward_type: string | null;
      reward_paise: number | null;
      reward_coupon_code: string | null;
      reward_status: string | null;
    }>;
  };
  wallet: {
    enabled: boolean;
    balance_paise: number;
    transactions: Array<{
      id: number;
      txn_type: string;
      source_type: string;
      amount_paise: number;
      balance_after_paise: number;
      description: string;
      created_at: string;
    }>;
  };
}

export interface AdminFinanceOverviewPayload {
  kpis: {
    total_orders: number;
    paid_orders: number;
    pending_orders: number;
    failed_orders: number;
    gross_sales_paise: number;
    total_discounts_paise: number;
    total_tax_paise: number;
    captured_revenue_paise: number;
    total_refunded_paise: number;
    net_revenue_paise: number;
    pending_refunds: number;
    coupon_redemptions: number;
  };
  revenueByProduct: Array<{
    product_type: string;
    units_sold: number;
    revenue_paise: number;
  }>;
  orders: FinanceOrderRow[];
  plans: SubscriptionPlanItem[];
  courseBundles?: CourseBundleItem[];
  coupons: Array<{
    id: number;
    code: string;
    title_en: string;
    title_hi: string;
    discount_type: 'percentage' | 'fixed';
    discount_value: number;
    min_order_paise: number;
    max_discount_paise: number | null;
    first_purchase_only: number;
    applicable_product_type: string;
    expires_at: string | null;
    total_usage_limit: number | null;
    per_user_limit: number | null;
    is_active: number;
    redemptions_count: number;
  }>;
  refundRequests: Array<{
    id: number;
    order_id: number;
    order_number: string;
    student_name: string;
    student_email: string;
    final_paise: number;
    refunded_paise: number;
    requested_paise: number;
    reason: string;
    status: string;
    admin_note: string;
    gateway_refund_id: string | null;
    refund_status: string | null;
    refunded_amount_paise: number | null;
    created_at: string;
  }>;
  referralRewards: Array<{
    id: number;
    referral_id: number;
    referral_code: string;
    referrer_name: string;
    referrer_email: string;
    referred_name: string;
    order_number: string | null;
    qualifying_order_paise: number | null;
    reward_type: string;
    reward_paise: number;
    reward_coupon_code: string;
    status: string;
    admin_note: string;
    created_at: string;
  }>;
  webhookLogs: Array<{
    id: number;
    gateway_event_id: string;
    event_type: string;
    signature_valid: number;
    status: string;
    error_message: string;
    received_at: string;
  }>;
  reconciliationLogs: Array<{
    id: number;
    order_id: number;
    local_status: string;
    gateway_status: string;
    discrepancy_found: number;
    resolution_note: string;
    created_at: string;
  }>;
  walletTransactions: Array<{
    id: number;
    user_id: number;
    user_name: string;
    user_email: string;
    txn_type: string;
    source_type: string;
    amount_paise: number;
    balance_after_paise: number;
    description: string;
    created_at: string;
  }>;
  settings: {
    razorpay_enabled: boolean;
    razorpay_mode: 'test' | 'live';
    razorpay_key_id?: string;
    has_key_secret?: boolean;
    has_webhook_secret?: boolean;
    has_real_keys: boolean;
    simulator_available: boolean;
    gst_enabled: boolean;
    gst_pricing_mode: 'inclusive' | 'exclusive';
    gst_default_rate_bps: number;
    seller_legal_name: string;
    seller_address: string;
    seller_state_code: string;
    seller_gstin: string;
    wallet_enabled: boolean;
    referral_enabled: boolean;
    referral_min_order_paise: number;
    referral_reward_type: 'coupon' | 'wallet' | string;
    referral_reward_paise: number;
    refund_window_days: number;
  };
}



