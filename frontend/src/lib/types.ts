// Hand-written mirrors of backend Pydantic models (models/document.py, routers/*.py).
export type DocType = "naval_letter" | "loa" | "appointment" | "memo_mfr" | "memo_from_to" | "endorsement" | "decision_paper";
export type ReviewStatus = "draft" | "missing_info" | "corrections_required" | "checks_passed" | "ready_for_review" | "user_reviewed";

export interface Paragraph { id: string; level: number; text: string }
export interface Signature { name: string; title: string; by_direction: boolean; by_direction_confirmed: boolean; acting: boolean }

export interface DocumentIn {
  doc_type: DocType;
  title: string;
  service: "USMC" | "USN";
  letterhead: string[];
  ssic: string;
  originator_code: string;
  serial: string;
  date: string;
  sender: string;
  recipient: string;
  via: string[];
  subject: string;
  references: string[];
  enclosures: string[];
  paragraphs: Paragraph[];
  signature: Signature;
  copy_to: string[];
  endorsement_number: number;
  basic_letter: string;
  review_status: ReviewStatus;
  tags: string[];
  favorite: boolean;
  archived: boolean;
  decision: DecisionPaper | null;
}

export interface Doc extends DocumentIn {
  id: string;
  user_id: string;
  version: number;
  kb_version: string;
  created_at: string;
  updated_at: string;
}

export interface DocumentVersion { version: number; saved_at: string; title: string; subject: string }
export interface ParsedText { filename: string; text: string }

export interface Rule { id: string; element: string; requirement: string; measurement: string; unit: string; source: string; kind: string; status: string; note: string }
export interface Publication { id: string; number: string; title: string; service: string; role: string; url: string; status: string }
export interface DocTypeInfo { id: string; label: string; category: string; authority: string; available: boolean }
export interface GlossaryEntry { term: string; meanings: string[] }
export interface FAQ { q: string; a: string }
export interface KB { version: string; publications: Publication[]; rules: Rule[]; doc_types: DocTypeInfo[]; glossary: GlossaryEntry[]; tips: string[]; faqs: FAQ[] }
export interface SsicOut { code: string; title: string; series: string; reason: string; status: string }

export interface Me { user_id: string; email: string; role: string; paid: boolean }
export interface Membership { status: string; active: boolean; trial_end: string | null; current_period_end: string | null; cancel_at_period_end: boolean }
export interface CheckoutOut { checkout_url: string; session_id: string }
export interface StatusOut { session_id: string; status: string; payment_status: string }
export interface Profile { greeting: string; service: "USMC" | "USN"; letterhead: string[]; sender: string; originator_code: string; signer_name: string; signer_title: string; tone: string }

export interface Recommendation {
  recommended_type: string; label: string; reason: string; alternatives: string[]; authority: string;
  official_form_note: string; complexity: string; needed_info: string[]; clarification: string | null; suggested_subject: string;
}
export interface DraftOut { subject: string; paragraphs: { level: number; text: string }[]; placeholders: string[]; notes: string }
export interface RewriteOut { revised: string; explanation: string }
export interface ChatMsg { role: string; content: string; created_at: string }

export interface AdminUser { user_id: string; email: string; role: string; sub_status: string | null }
export interface AdminUsers { roles: string[]; users: AdminUser[] }
export interface AuditRow { actor: string; action: string; target: string; at: string }
export interface CorrectionRow { topic: string; detail: string; source: string; status: string; created_at: string }

export interface Alternative { title: string; description: string; advantages: string; disadvantages: string; cost: string }
export interface DecisionPaper {
  decision_required: string; purpose: string; background: string; facts: string[]; assumptions: string[]; alternatives: Alternative[];
  personnel: string; risks: string; coordination: string; recommendation: string; decision_date: string; options: string[];
}
export interface ChallengeStatement { id: string; text: string }
export interface Challenge { id: string; day: string; title: string; lines: string[]; statements: ChallengeStatement[] }
export interface ChallengeFeedback { id: string; text: string; is_error: boolean; selected: boolean; explanation: string; rule: string }
export interface Badge { name: string; requirement: string; earned: boolean }
export interface Progress { tracked: boolean; streak: number; best_streak: number; total: number; perfect: number; today_done: boolean; badges: Badge[] }
export interface ChallengeResult { score: number; total: number; perfect: boolean; feedback: ChallengeFeedback[]; progress: Progress }
