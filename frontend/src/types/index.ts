export type Direction = "en_ko" | "ko_en";
export type Verdict = "correct" | "partial" | "wrong" | "dont_know";

export interface DirectionProgress {
  level: number;
  stage: number;
  total_tests: number;
  correct_count: number;
  partial_count: number;
  wrong_count: number;
  dont_know_count: number;
  streak: number;
  last_result: Verdict | null;
  last_tested_date: string | null;
  last_wrong_date: string | null;
  next_review_date: string | null;
}

export interface WordStatus {
  en_ko: DirectionProgress | null;
  ko_en: DirectionProgress | null;
  level: number;
  level_label: string;
  manual_review: boolean;
  first_studied_date: string | null;
  last_studied_at: string | null;
  next_review_date: string | null;
  total_tests: number;
  correct_count: number;
  wrong_count: number;
  partial_count: number;
  streak: number;
  last_tested_date: string | null;
  last_result: Verdict | null;
  last_wrong_date: string | null;
  review_target: boolean;
  categories: string[];
}

export interface Meaning {
  pos: string;
  pos_ko: string;
  meaning: string;
  answers: string[];
}

export interface WordBrief {
  id: number;
  number: number | null;
  word: string;
  phonetic: string | null;
  day: number | null;
  category: string | null;
  is_sample: boolean;
  archived: boolean;
  memo: string | null;
  meanings: Meaning[];
  collocations: { phrase: string; meaning: string | null }[];
  relations: { word: string; type: string; note: string | null }[];
  status: WordStatus;
}

export interface WordFull extends WordBrief {
  spellings: { spelling: string; origin: string }[];
  examples: { sentence: string; translation: string | null }[];
  source: string | null;
  created_at: string;
  updated_at: string;
  user_answers: string[];
  history: {
    session_id: number;
    date: string;
    direction: Direction;
    prompt: string;
    user_answer: string | null;
    verdict: Verdict;
    verdict_source: string;
  }[];
}

export type ScopeType =
  | "study_set"
  | "day"
  | "category"
  | "today"
  | "all_studied"
  | "review_due"
  | "wrong"
  | "weak"
  | "range"
  | "ids"
  | "session";

export interface Scope {
  type: ScopeType;
  day?: number;
  set_index?: number;
  category?: string;
  start?: number;
  end?: number;
  word_ids?: number[];
  session_id?: number;
  verdicts?: Verdict[];
}

export interface TestConfig {
  scope: Scope;
  count: number;
  direction: "en_ko" | "ko_en" | "mixed";
  en_ko_ratio: number;
  prioritize_weak: boolean;
  prioritize_recent_wrong: boolean;
  exclude_mastered: boolean;
  shuffle: boolean;
  time_limit_minutes: number | null;
  first_letter_hint: boolean;
  require_all_meanings: boolean;
  mode: "batch" | "focus";
}

export interface Question {
  id: number;
  position: number;
  part: "A" | "B";
  direction: Direction;
  prompt: string;
  prompt_detail: string | null;
  user_answer: string | null;
  category: string | null;
  word_id: number;
  expected?: string;
  verdict?: Verdict | null;
  auto_verdict?: Verdict | null;
  verdict_source?: string | null;
  needs_review?: boolean;
  note?: string | null;
}

export interface RateInfo {
  total: number;
  correct: number;
  rate: number | null;
}

export interface TestResult {
  score: number;
  accuracy: number;
  counts: Record<Verdict, number>;
  elapsed_seconds: number;
  by_direction: Record<Direction, RateInfo>;
  by_category: (RateInfo & { category: string })[];
  needs_review_count: number;
  recommendation: { code: string; text: string; notes: string[]; partial_coverage: boolean };
  next_study_set: { day: number; set_index: number } | null;
  review_flags: Record<string, boolean>;
}

export interface TestSessionBrief {
  id: number;
  status: "in_progress" | "submitted" | "abandoned";
  scope_label: string;
  mode: "batch" | "focus";
  total_questions: number;
  answered: number;
  score: number | null;
  created_at: string;
  submitted_at: string | null;
  submitted_date: string | null;
  elapsed_seconds: number;
  parent_id: number | null;
}

export interface TestSession extends TestSessionBrief {
  config: TestConfig;
  scope_total: number;
  time_limit_seconds: number | null;
  current_index: number;
  questions: Question[];
  result?: TestResult;
  already_submitted?: boolean;
}

export interface StudySetInfo {
  day: number;
  set_index: number;
  title: string;
  word_count: number;
  studied_count: number;
  completed: boolean;
  id?: number;
}

export interface AppSettings {
  target_words: number;
  daily_new_words: number;
  batch_size: number;
  default_question_count: number;
  en_ko_ratio: number;
  target_accuracy: number;
  review_offsets: number[];
  speech_rate: number;
  speech_voice: string | null;
  theme: "system" | "light" | "dark";
}

export interface StudyPosition {
  scope: Scope;
  label?: string;
  index: number;
  saved_at?: string;
}

export interface Dashboard {
  today: string;
  current_day: number | null;
  daily_goal: number;
  today_new: number;
  target_words: number;
  studied_words: number;
  registered_words: number;
  sample_words: number;
  due_count: number;
  focus_count: number;
  recent_accuracy: number | null;
  recent_avg: number | null;
  streak: number;
  recent_logs: {
    date: string;
    kind: "study" | "test";
    word_count: number;
    new_word_count: number;
    duration_seconds: number;
    detail: string | null;
    ref_id: number | null;
  }[];
  recent_tests: TestSessionBrief[];
  in_progress_tests: TestSessionBrief[];
  today_sets: StudySetInfo[];
  next_set: StudySetInfo | null;
  position: StudyPosition | null;
}

export interface ReviewItem extends WordBrief {
  wrong_history: { date: string; direction: Direction; user_answer: string | null; verdict: Verdict; session_id: number }[];
}

export interface ReviewList {
  category: string | null;
  labels: Record<string, string>;
  counts: Record<string, number>;
  items: ReviewItem[];
}

export interface ImportPreviewItem {
  index: number;
  word: string | null;
  status: "new" | "update" | "unchanged" | "invalid";
  errors: string[];
  existing_id?: number;
}

export interface ImportPreview {
  total: number;
  new: number;
  duplicates: number;
  updates: number;
  unchanged: number;
  invalid: number;
  missing_required: number;
  items: ImportPreviewItem[];
  format?: "json" | "csv" | "markdown";
  text?: string;
}

export interface WordsMeta {
  days: number[];
  categories: string[];
  parts_of_speech: string[];
  number_min: number | null;
  number_max: number | null;
  active_count: number;
  sample_count: number;
}
