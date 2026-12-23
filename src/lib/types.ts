export type QuestionType = 'card' | 'tf' | 'mcq' | 'multi' | 'cmp' | 'sc' | 'ord' | 'dia';
export type StaffRole = 'owner' | 'general_supervisor' | 'class_supervisor' | 'teacher' | 'assistant';
export type UserRole = 'student' | StaffRole;

export interface AuthProfile {
  role: UserRole;
  name: string;
  seat?: number;
  class_id?: string;
  teacher_id?: string;
  is_coordinator?: boolean;
}

export interface StaffAssignment {
  id?: number;
  teacher_id: string;
  class_id: string;
  subject_id: string;
  role: StaffRole;
}

export interface ClassRow {
  class_id: string;
  name: string;
  is_active: boolean;
  allow_free_search?: boolean;
  sort_order: number;
}

export type CuratedBookTier = 'primary' | 'supplementary';

export interface CuratedLibraryBookRow {
  id: string;
  turath_book_id: string;
  title: string;
  author: string;
  class_id: string;
  subject_id: string | null;
  tier: CuratedBookTier;
  director_note: string;
  sort_order: number;
  created_by: string;
  created_at: string;
}

export interface MockBlueprintSection {
  key: string;
  title: string;
  parts: { type: QuestionType; count: number; marks: number }[];
}

export interface MockBlueprint {
  total: number;
  minutes: number;
  sections: MockBlueprintSection[];
}

export interface SubjectRow {
  subject_id: string;
  class_id: string;
  name: string;
  short_name: string;
  kind: 'علمي' | 'تلاوة';
  term: string;
  is_active: boolean;
  daily_size: number;
  mastery_goal: number;
  mock_blueprint: MockBlueprint | null;
  book_url: string;
  youtube_playlist_url?: string;
  notebooklm_url?: string;
  sort_order: number;
}

export interface LessonRow {
  subject_id: string;
  lesson_no: number;
  name: string;
  is_unlocked: boolean;
  unlock_at: string | null;
  audio_url: string;
  pdf_url: string;
  is_next_prep?: boolean;
  prep_marked_at?: string | null;
  prep_marked_by?: string | null;
  assigned_week_start?: string | null;
}

export interface TreeNode {
  t: string;
  d?: string;
  k?: string;
  p?: string[];
  c?: TreeNode[];
}

export interface MindMapRow {
  id: string;
  subject_id: string;
  lesson_no: number | null;
  title: string;
  tree_json: TreeNode;
}

export interface DiagramRow {
  key: string;
  width: number;
  height: number;
  svg_data: string;
}

export interface QuestionRow {
  id: string;
  subject_id: string;
  lesson_no: number;
  type: QuestionType;
  question: string;
  answer: string;
  correction: string;
  wrong_options: string;
  explanation: string;
  source_codes: string[];
  is_trap: boolean;
  is_active: boolean;
  is_exam_only: boolean;
  is_reserve: boolean;
  data_json: Record<string, unknown>;
  added_by?: string;
  source_meta?: string;
}

export interface StudentRow {
  seat: number;
  name: string;
  class_id: string;
  phone: string;
  email?: string;
  is_active: boolean;
  is_coordinator?: boolean;
  chat_muted_until?: string | null;
  added_by: string;
  last_login_at: string | null;
  login_count: number;
  created_at: string;
}

export interface CoordinatorRosterRow {
  seat: number;
  name: string;
  phone: string;
  class_id: string;
}

export interface ReminderTemplateRow {
  id: string;
  class_id: string | null;
  title: string;
  body: string;
  is_default: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface StudyReminderRow {
  id?: string;
  class_id: string;
  target_study_date: string;
  student_seat: number;
  whatsapp_reminded_at: string | null;
  whatsapp_reminded_by: number | null;
  called_at: string | null;
  called_by: number | null;
  contact_status: 'pending' | 'reminded' | 'called' | 'both' | 'no_answer';
  note: string;
  updated_at?: string;
}

export interface StaffUserRow {
  teacher_id: string;
  name: string;
  phone: string;
  email?: string;
  role: StaffRole;
  is_active: boolean;
  last_login_at: string | null;
  login_count: number;
}

export interface RegistrationRequestRow {
  id: string;
  request_type: 'student' | 'teacher';
  name: string;
  phone: string;
  email?: string;
  class_id: string | null;
  subject_note: string;
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  assigned_seat: number | null;
  assigned_teacher_id: string | null;
  created_at: string;
}

export interface StudentProgressRow {
  seat: number;
  question_id: string;
  subject_id: string;
  lesson_no: number;
  box: number;
  due_day: number;
  attempts: number;
  score_sum: number;
  last_day: number;
  last_score: number;
}

export interface StudentLessonNoteRow {
  seat: number;
  subject_id: string;
  lesson_no: number;
  content: string;
  audio_pos_sec: number;
  updated_at?: string;
}

export interface ExamRow {
  id: string;
  title: string;
  class_id: string;
  subject_id: string;
  question_ids: string[];
  duration_min: number;
  publish_at: string | null;
  deadline_at: string | null;
  reveal_mode: 'now' | 'after';
  is_active: boolean;
  is_deleted?: boolean;
  created_by: string;
  created_at: string;
}

export interface ExamAttemptRow {
  id: string;
  exam_id: string;
  seat: number;
  student_name: string;
  is_preview: boolean;
  status: 'started' | 'submitted' | 'submitted_late';
  started_at: string;
  submitted_at: string | null;
  score: number;
  max_score: number;
  pct: number;
  minutes: number;
  is_late: boolean;
  details_json: number[];
  answers_json: Record<string, unknown>;
}

export interface ManualGradeRow {
  id: string;
  grade_date: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  kind: 'تحريري' | 'شفوي' | 'تطبيق عملي';
  title: string;
  max_score: number;
  seat: number;
  score: number;
  note: string;
  file_path: string;
  created_at: string;
}

export interface AttendanceSessionRow {
  id: string;
  session_date: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  note: string;
  created_at: string;
}

export interface AttendanceRecordRow {
  id?: string;
  session_id: string;
  seat: number;
  status: 'present' | 'excused' | 'absent';
  portion: string;
  tajweed_grade: number | null;
  hifz_grade: number | null;
  note: string;
  voice_media_path: string;
}

export type ChannelType = 'private_teacher_student' | 'subject' | 'cohort' | 'admin_broadcast';

export interface MessageRow {
  id: string;
  class_id: string;
  subject_id: string;
  sender_role: 'staff' | 'student';
  sender_id: string;
  sender_name: string;
  recipient_seat: number | null;
  kind: 'pin' | 'msg' | 'reply' | 'exam';
  body: string;
  reply_to: string | null;
  reply_to_id?: string | null;
  media_path: string;
  read_by_teacher: boolean;
  is_preview: boolean;
  is_deleted?: boolean;
  channel_type?: ChannelType;
  channel_key?: string;
  is_pinned?: boolean;
  is_resolved?: boolean;
  linked_lesson_no?: number | null;
  linked_question_id?: string | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  created_at: string;
}

export interface ChannelSettingsRow {
  channel_key: string;
  is_locked: boolean;
  locked_reason: string;
  locked_by: string | null;
  locked_at: string | null;
  slow_mode_sec: number;
  student_hourly_limit: number;
  pinned_welcome: string;
  quick_replies_json: string[];
  updated_at?: string;
}

export interface ChatQuestionDraft {
  subjectId: string;
  lessonNo: number;
  questionId: string;
  questionText: string;
}

export interface NotificationRow {
  id: string;
  recipient_type: 'student' | 'staff' | 'class' | 'all';
  recipient_id: string;
  class_id: string | null;
  subject_id: string | null;
  kind: string;
  title: string;
  body: string;
  target_tab: string;
  is_read: boolean;
  created_at: string;
}

export interface GlobalBannerRow {
  id: string;
  title: string;
  body: string;
  tone: 'info' | 'success' | 'warning' | 'urgent';
  target_class_id: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_by: string;
  created_at: string;
}

export interface AuditLogRow {
  id: number;
  actor_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface LeaderboardEntry {
  rank_no: number;
  display_name: string;
  mastered_count: number;
  streak_days: number;
  overall_pct: number;
  is_me: boolean;
}
