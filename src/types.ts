export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'long_text'
  | 'fill_blank'
  | 'multiple_select'
  | 'ordering'
  | 'image_question'
  | 'code_question'
  | 'custom';

export interface PublicExamCard {
  id: number;
  slug: string;
  title: string;
  description: string;
  cover_image: string | null;
  review_pdf_url: string | null;
  duration_minutes: number;
  pass_percentage: number;
  question_count: number;
  total_points: number;
  participant_count: number;
  completed_attempts: number;
  show_leaderboard: boolean;
  leaderboard_mode: 'best_attempt' | 'all_attempts';
  instant_feedback: boolean;
  status: 'open' | 'upcoming' | 'closed' | 'inactive';
}

export interface ExamDetail extends PublicExamCard {
  instructions: string;
  pass_mode: 'auto' | 'manual';
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  allow_multiple_attempts: boolean;
  max_attempts: number;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  show_explanations: boolean;
  neutral_mode: boolean;
  results_visible: boolean;
}

export interface NotificationItem {
  id: number;
  title: string;
  description: string;
  link_url: string | null;
  link_label: string;
  tone: 'info' | 'success' | 'warning';
}

export interface StudentOption {
  id: number;
  option_text: string;
  is_correct?: boolean;
}

export interface StudentQuestion {
  id: number;
  order_index: number;
  question_type: QuestionType;
  prompt: string;
  points: number;
  image_url: string | null;
  code_snippet: string | null;
  code_language: string | null;
  blanks: Array<{ index: number; label: string }>;
  ordering_items: string[];
  config: {
    input_mode?: 'mcq' | 'text';
    partial_credit?: boolean;
    label?: string | null;
  };
  options: StudentOption[];
  // Only populated in review mode when show_explanations is enabled
  explanation?: string;
  correct_order?: string[];
  accepted_answers?: string[];
  blanks_answers?: string[];
  keywords?: string[];
}

export interface LeaderboardEntry {
  rank: number;
  attempt_id: number;
  student_id: number;
  student_uid: string;
  full_name: string;
  avatar_url: string | null;
  earned_points: number;
  total_points: number;
  percentage: number;
  attempts_count: number;
  duration_seconds: number;
  submitted_at: string;
}

export interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  created_at: string;
  last_login_at: string | null;
}

export interface QuestionFeedback {
  is_correct: number | null;
  awarded_points: number;
  explanation?: string;
}
