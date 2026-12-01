// Hand-written mirrors of backend Pydantic models (models/document.py, routers/*.py).
export type DocType = "naval_letter" | "loa" | "appointment" | "memo_mfr" | "memo_from_to" | "endorsement" | "decision_paper" | "info_paper" | "point_paper" | "award";
export type AwardKind = "coc" | "mast" | "nam" | "ncm" | "msm";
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
  info: InfoPaper | null;
  point: PointPaper | null;
  award: AwardInfo | null;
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

export interface LetterheadIn { name: string; service: "USMC" | "USN"; lines: string[]; sender: string; originator_code: string }
export interface Letterhead extends LetterheadIn { id: string }
export interface LetterheadList { items: Letterhead[]; default_id: string }
export interface UnitLetterhead extends LetterheadIn { id: string; published_by: string }
export interface Unit { id: string; name: string; is_admin: boolean; admin_email: string; member_emails: string[]; letterheads: UnitLetterhead[]; default_letterhead_id: string }
export interface SignerIn { label: string; name: string; title: string; by_direction: boolean; acting: boolean }
export interface Signer extends SignerIn { id: string }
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
export interface AwardInfo {
  kind: AwardKind; rank: string; name: string; pronoun: "he" | "she"; unit: string; billet: string;
  period_from: string; period_to: string; occasion: string; accomplishments: string[]; impact: string; citation: string;
}
export interface AwardLimit {
  kind: AwardKind; label: string; heading: string; chars: number | null; lines: number | null; caps: boolean; landscape: boolean;
  soa: boolean; soa_pages: number | null; rule: string; source: string;
}
export interface AwardCheck { chars: number; lines: number; soa_pages: number; ok: boolean; problems: string[] }
export type TrackedAward = "loa" | AwardKind;
export interface TrackedMarineIn { rank: string; name: string; unit: string; award: TrackedAward; end_of_tour: string; notes: string; status: "pending" | "submitted" }
export interface DueItem extends TrackedMarineIn { id: string; doc_id: string; due_date: string; days_left: number; bucket: "overdue" | "due_soon" | "upcoming" | "submitted" }
export interface TrackerSettings { lead_days: Record<TrackedAward, number>; weekly_email: boolean }
export interface TrackerList { today: string; items: DueItem[]; settings: TrackerSettings }
export interface TestEmailOut { sent: boolean; detail: string }
export interface RedPenFinding { id: string; rule: string; severity: "error" | "warning" | "info"; title: string; detail: string; cite: string; paragraph: number | null; fixable: boolean; fix: string | null }
export interface RedPenParagraph { i: number; text: string; role: string; start: number; align: string }
export interface RedPenSummary { errors: number; warnings: number; info: number; checks_run: number; score: number }
export interface RedPenReport {
  findings: RedPenFinding[]; paragraphs: RedPenParagraph[]; summary: RedPenSummary;
  manual: { title: string; edition: string; url: string }; marine_supplement_loaded: boolean; layout_checked: boolean;
}
export interface TalkingPoint { text: string; subs: string[] }
export interface PointPaper { bottom_line: string; points: TalkingPoint[] }
export interface PageCount { pages: number }
export interface DriveStatus { configured: boolean; connected: boolean; email: string; folder: string; redirect_uri: string }
export interface DriveConnect { authorization_url: string }
export interface DriveUpload { file_id: string; name: string; web_link: string; folder: string }
export interface InfoPaper { purpose: string; key_points: string[]; discussion: string; way_ahead: string }
export interface DecisionPaper {
  decision_required: string; purpose: string; background: string; facts: string[]; assumptions: string[]; alternatives: Alternative[];
  personnel: string; risks: string; coordination: string; recommendation: string; decision_date: string; options: string[];
}
