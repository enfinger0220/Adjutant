// System B (client side): deterministic formatting engine + Red Pen inspector.
// No generative AI is used anywhere in this file - it runs fully in the browser.
import type { AwardInfo, AwardKind, DecisionPaper, DocType, DocumentIn, InfoPaper, Paragraph, PointPaper, Profile } from "./types";

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const militaryDate = (d = new Date()) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
export const ORDINALS = ["FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "TENTH"];

export interface TypeMeta {
  label: string; short: string; subject: string; ssic: string; authority: string;
  addressed: boolean; letterhead: boolean; endorsement: boolean; heading?: string; blurb: string;
  starter: { level: number; text: string }[];
}

export const TYPE_META: Record<DocType, TypeMeta> = {
  naval_letter: { label: "Standard Naval Letter", short: "Naval Letter", subject: "", ssic: "", authority: "SECNAV M-5216.5 Ch 2; MCO 5216.20B",
    addressed: true, letterhead: true, endorsement: false, blurb: "Official correspondence between activities or from an individual to higher authority.",
    starter: [{ level: 0, text: "[STATE THE PURPOSE OF THE LETTER IN ONE SENTENCE]" }, { level: 0, text: "[ADD VERIFIED SUPPORTING FACTS]" }, { level: 0, text: "The point of contact for this matter is [CONFIRM POINT OF CONTACT]." }] },
  loa: { label: "Letter of Appreciation", short: "LOA", subject: "LETTER OF APPRECIATION", ssic: "1650", authority: "SECNAV M-5216.5 (letter format); command awards policy",
    addressed: true, letterhead: true, endorsement: false, blurb: "Recognize an individual or group for a verified contribution.",
    starter: [{ level: 0, text: "It is with sincere appreciation that I recognize your [DESCRIBE VERIFIED CONTRIBUTION] during [EVENT AND DATE]." }, { level: 0, text: "[ADD VERIFIED IMPACT OF THE CONTRIBUTION]" }, { level: 0, text: "Your efforts reflect credit upon yourself and are in keeping with the highest traditions of the [NAVAL SERVICE / MARINE CORPS]." }] },
  appointment: { label: "Letter of Appointment", short: "Appointment", subject: "APPOINTMENT AS [POSITION TITLE]", ssic: "", authority: "SECNAV M-5216.5 (letter format); program-specific order",
    addressed: true, letterhead: true, endorsement: false, blurb: "Appoint or designate a person to a command additional duty. Never invents authority.",
    starter: [{ level: 0, text: "Per reference (a), you are appointed as the [POSITION TITLE] for [ORGANIZATION], effective [VERIFY DATE]." }, { level: 0, text: "You will familiarize yourself with reference (a) and perform the duties described therein. [CONFIRM SCOPE OF RESPONSIBILITY]" }, { level: 0, text: "This appointment remains in effect until [DURATION OR \"rescinded in writing\"]. [CONFIRM SUPERSESSION LANGUAGE, IF ANY]" }] },
  memo_mfr: { label: "Memorandum for the Record", short: "MFR", subject: "", ssic: "", authority: "SECNAV M-5216.5 (memoranda)",
    addressed: false, letterhead: false, endorsement: false, heading: "MEMORANDUM FOR THE RECORD", blurb: "Document an event, conversation or decision for the file.",
    starter: [{ level: 0, text: "[DESCRIBE WHAT HAPPENED, WHEN AND WHO WAS INVOLVED]" }, { level: 0, text: "[RECORD ANY DECISIONS OR FOLLOW-UP ACTIONS]" }] },
  memo_from_to: { label: "From-To Memorandum", short: "Memorandum", subject: "", ssic: "", authority: "SECNAV M-5216.5 (memoranda)",
    addressed: true, letterhead: true, endorsement: false, heading: "MEMORANDUM", blurb: "Informal correspondence within an activity.",
    starter: [{ level: 0, text: "[STATE THE PURPOSE]" }, { level: 0, text: "[ADD DETAILS]" }] },
  endorsement: { label: "Endorsement (new-page)", short: "Endorsement", subject: "", ssic: "", authority: "SECNAV M-5216.5 Ch 2 (endorsements)",
    addressed: true, letterhead: true, endorsement: true, blurb: "Forward correspondence with a recommendation. The recommendation is left for the endorser to choose.",
    starter: [{ level: 0, text: "Forwarded, [SELECT: recommending approval / recommending disapproval / with comments / for appropriate action]." }] },
  decision_paper: { label: "Decision Paper", short: "Decision Paper", subject: "", ssic: "", authority: "Command-specific format - verify with your staff secretariat",
    addressed: true, letterhead: false, endorsement: false, heading: "DECISION PAPER", blurb: "Ask a decision-maker to choose among alternatives. The decision block is always left unselected.",
    starter: [] },
  info_paper: { label: "Information Paper", short: "Information Paper", subject: "", ssic: "", authority: "Command-specific format - verify with your staff secretariat",
    addressed: true, letterhead: false, endorsement: false, heading: "INFORMATION PAPER", blurb: "Brief a leader on a topic: purpose, key points, discussion and way ahead. No decision requested.",
    starter: [] },
  point_paper: { label: "Point Paper", short: "Point Paper", subject: "", ssic: "", authority: "Command-specific format - verify with your staff secretariat",
    addressed: true, letterhead: false, endorsement: false, heading: "POINT PAPER", blurb: "Bottom line plus short bullet talking points to carry into a brief.",
    starter: [] },
  award: { label: "Award write-up", short: "Award", subject: "", ssic: "", authority: "SECNAV M-1650.1; MARADMIN 093/25; command awards order",
    addressed: false, letterhead: false, endorsement: false, blurb: "Cert Comm, Meritorious Mast, NAM, NCM or MSM: summary of action and citation within length limits.",
    starter: [] },
};

/** Document types built in their own guided page instead of the general builder/editor. */
export const GUIDED_PATH: Partial<Record<DocType, string>> = { decision_paper: "/decision", info_paper: "/info-paper", point_paper: "/point-paper", award: "/awards" };

export function newDoc(type: DocType, profile?: Partial<Profile>): DocumentIn {
  const m = TYPE_META[type];
  return {
    doc_type: type, title: `${m.short} - ${militaryDate()}`, service: profile?.service ?? "USMC",
    letterhead: profile?.letterhead?.length ? profile.letterhead : [profile?.service === "USN" ? "DEPARTMENT OF THE NAVY" : "UNITED STATES MARINE CORPS", "[COMMAND NAME]", "[PUBLIC MAILING ADDRESS]"],
    ssic: m.ssic, originator_code: profile?.originator_code ?? "", serial: "", date: militaryDate(),
    sender: profile?.sender ?? "", recipient: "", via: [], subject: m.subject, references: [], enclosures: [],
    paragraphs: m.starter.map((p) => ({ id: uid(), ...p })),
    signature: { name: profile?.signer_name ?? "", title: profile?.signer_title ?? "", by_direction: false, by_direction_confirmed: false, acting: false },
    copy_to: [], endorsement_number: 1, basic_letter: "", review_status: "draft", tags: [], favorite: false, archived: false,
    decision: type === "decision_paper" ? newDecision() : null,
    info: type === "info_paper" ? newInfo() : null,
    point: type === "point_paper" ? newPoint() : null,
    award: type === "award" ? newAward("nam") : null,
  };
}

const alpha = (n: number) => { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(97 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
export const refLetter = (i: number) => alpha(i + 1);

export function numberParagraphs(paras: Paragraph[]): string[] {
  const c = [0, 0, 0, 0];
  return paras.map((p) => {
    const l = Math.max(0, Math.min(3, p.level));
    c[l] += 1;
    for (let i = l + 1; i < 4; i++) c[i] = 0;
    const n = c[l];
    return [`${n}.`, `${alpha(n)}.`, `(${n})`, `(${alpha(n)})`][l];
  });
}

// ---------------- Red Pen inspector ----------------
export type Severity = "error" | "warning" | "info";
export interface Issue {
  id: string; rule: string; category: "Regulatory" | "Formatting" | "Writing"; severity: Severity;
  title: string; location: string; why: string; fixLabel?: string; apply?: (d: DocumentIn) => DocumentIn; source?: string;
}
export interface Inspection { issues: Issue[]; checks: number; passed: number; score: number; byCategory: Record<string, { checks: number; failed: number }> }

const PLACEHOLDER = /\[[A-Z][A-Z0-9 ,/."'()-]{2,}\]/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/;
const INFORMAL = /\b(gonna|wanna|kinda|stuff|nobody seems|ASAP|ok|okay|guys)\b|!/i;
const PASSIVE = /\b(was|were|is|are|been|being|be)\s+\w+ed\b/gi;

export function sensitiveScan(text: string): string[] {
  const out: string[] = [];
  if (SSN.test(text)) out.push("a Social Security number pattern");
  if (/\b\d{10}\b/.test(text)) out.push("a 10-digit number that may be an EDIPI");
  if (/\b(SECRET|TOP SECRET|CUI|NOFORN|FOUO)\b/.test(text)) out.push("a classification or CUI marking");
  return out;
}

export function inspect(d: DocumentIn): Inspection {
  const meta = TYPE_META[d.doc_type];
  const issues: Issue[] = [];
  const byCategory: Record<string, { checks: number; failed: number }> = {};
  let checks = 0;
  const check = (category: Issue["category"], failed: Issue | Issue[] | null | false) => {
    checks += 1;
    byCategory[category] = byCategory[category] ?? { checks: 0, failed: 0 };
    byCategory[category].checks += 1;
    const list = !failed ? [] : Array.isArray(failed) ? failed : [failed];
    if (list.length) byCategory[category].failed += 1;
    issues.push(...list);
  };
  const body = d.paragraphs.map((p) => p.text).join(" ");

  if (meta.addressed) {
    check("Regulatory", !d.sender.trim() && { id: "from", rule: "R-HDR", category: "Regulatory", severity: "error", title: "From line is empty", location: "Header - From", why: "Every addressed letter identifies the originator.", source: "SECNAV M-5216.5 Ch 2" });
    check("Regulatory", !d.recipient.trim() && { id: "to", rule: "R-HDR", category: "Regulatory", severity: "error", title: "To line is empty", location: "Header - To", why: "The action addressee must be identified.", source: "SECNAV M-5216.5 Ch 2" });
  }
  check("Formatting", !/^\d{4,5}$/.test(d.ssic.trim()) && { id: "ssic", rule: "R-SSIC-01", category: "Formatting", severity: d.ssic.trim() ? "error" : "warning", title: d.ssic.trim() ? "SSIC is not a 4- or 5-digit code" : "No SSIC selected", location: "Identification symbols", why: "The SSIC identifies the subject category for filing and records disposition.", fixLabel: d.ssic.trim() ? "Clear SSIC" : undefined, apply: d.ssic.trim() ? (x) => ({ ...x, ssic: "" }) : undefined, source: "SECNAV M-5210.2" });
  const dateOk = new RegExp(`^\\d{1,2} (${MONTHS.join("|")}) \\d{2}$`).test(d.date.trim());
  check("Formatting", !dateOk && { id: "date", rule: "R-DATE-01", category: "Formatting", severity: "error", title: "Date is not in the standard format (e.g., 5 Jan 26)", location: "Identification symbols - Date", why: "Naval letters use day, abbreviated month and two-digit year.", fixLabel: "Use today's date", apply: (x) => ({ ...x, date: militaryDate() }), source: "SECNAV M-5216.5 Ch 2" });
  check("Regulatory", !d.subject.trim() && { id: "subj", rule: "R-SUBJ-01", category: "Regulatory", severity: "error", title: "Subject line is empty", location: "Subj", why: "The subject tells the reader what the correspondence is about.", source: "SECNAV M-5216.5 Ch 2" });
  check("Formatting", !!d.subject.trim() && d.subject !== d.subject.toUpperCase() && { id: "subjcaps", rule: "R-SUBJ-01", category: "Formatting", severity: "error", title: "Subject is not in ALL CAPS", location: "Subj", why: "Subject lines are typed in capital letters.", fixLabel: "Capitalize subject", apply: (x) => ({ ...x, subject: x.subject.toUpperCase() }), source: "SECNAV M-5216.5 Ch 2" });
  check("Formatting", /[.;:,]\s*$/.test(d.subject.trim()) && { id: "subjpunct", rule: "R-SUBJ-01", category: "Formatting", severity: "warning", title: "Subject ends with punctuation", location: "Subj", why: "Subject lines do not end with punctuation.", fixLabel: "Remove punctuation", apply: (x) => ({ ...x, subject: x.subject.trim().replace(/[.;:,]+$/, "") }) });
  check("Regulatory", d.paragraphs.filter((p) => p.text.trim()).length === 0 && { id: "body", rule: "R-PARA-01", category: "Regulatory", severity: "error", title: "Body has no text", location: "Body", why: "The letter needs at least one paragraph." });
  const emptyIdx = d.paragraphs.map((p, i) => (p.text.trim() ? -1 : i)).filter((i) => i >= 0);
  check("Formatting", emptyIdx.length > 0 && d.paragraphs.some((p) => p.text.trim()) && { id: "emptypara", rule: "R-PARA-01", category: "Formatting", severity: "error", title: `${emptyIdx.length} empty paragraph(s)`, location: `Body - ${emptyIdx.map((i) => numberParagraphs(d.paragraphs)[i]).join(", ")}`, why: "Every numbered paragraph needs text. Remove empty ones or add content.", fixLabel: "Remove empty paragraphs", apply: (x) => ({ ...x, paragraphs: x.paragraphs.filter((p) => p.text.trim()) }) });

  // hierarchy
  const hier: Issue[] = [];
  d.paragraphs.forEach((p, i) => {
    const prev = i === 0 ? -1 : d.paragraphs[i - 1].level;
    if (p.level > prev + 1) hier.push({ id: `hier-${p.id}`, rule: "R-PARA-01", category: "Formatting", severity: "error", title: `Paragraph ${i + 1} skips a level`, location: `Body - paragraph ${i + 1}`, why: "Subparagraphs must follow 1. > a. > (1) > (a) without skipping.", fixLabel: "Correct level", apply: (x) => ({ ...x, paragraphs: x.paragraphs.map((q) => (q.id === p.id ? { ...q, level: prev + 1 } : q)) }), source: "SECNAV M-5216.5 Ch 2" });
  });
  check("Formatting", hier);
  const single: Issue[] = [];
  d.paragraphs.forEach((p, i) => {
    let kids = 0;
    for (let j = i + 1; j < d.paragraphs.length && d.paragraphs[j].level > p.level; j++) if (d.paragraphs[j].level === p.level + 1) kids += 1;
    if (kids === 1) single.push({ id: `single-${p.id}`, rule: "R-PARA-01", category: "Formatting", severity: "error", title: `Paragraph ${numberParagraphs(d.paragraphs)[i]} has only one subparagraph`, location: `Body - paragraph ${i + 1}`, why: "Do not subdivide a paragraph unless there are at least two subparagraphs (an \"a.\" needs a \"b.\").", source: "SECNAV M-5216.5 Ch 2" });
  });
  check("Formatting", single);
  const manual = d.paragraphs.filter((p) => /^\s*(\d+\.|[a-z]\.|\(\d+\)|\([a-z]\))\s+/.test(p.text));
  check("Formatting", manual.map((p) => ({ id: `manual-${p.id}`, rule: "R-PARA-01", category: "Formatting" as const, severity: "warning" as const, title: "Manually typed paragraph number", location: "Body", why: "Numbers are applied automatically; typed numbers duplicate them and break renumbering.", fixLabel: "Remove typed number", apply: (x: DocumentIn) => ({ ...x, paragraphs: x.paragraphs.map((q) => (q.id === p.id ? { ...q, text: q.text.replace(/^\s*(\d+\.|[a-z]\.|\(\d+\)|\([a-z]\))\s+/, "") } : q)) }) })));

  // references / enclosures cross-check
  const cited = (kind: "reference" | "enclosure", key: string) => new RegExp(`\\b(${kind}s?|${kind === "reference" ? "refs?" : "encls?"})\\.?\\s*(\\([a-z0-9]+\\)\\s*(,|and|through|thru)?\\s*)*\\(${key}\\)`, "i").test(body);
  d.references.forEach((r, i) => check("Regulatory", !cited("reference", refLetter(i)) && { id: `refcite-${i}`, rule: "R-REF-01", category: "Regulatory", severity: "warning", title: `Reference (${refLetter(i)}) is listed but not cited in the body`, location: "Ref", why: "Each reference should be cited in the text in the order listed.", source: "SECNAV M-5216.5 Ch 2" }));
  const refMentions = [...body.matchAll(/\breferences?\s*\(([a-z])\)/gi)].map((m) => m[1].toLowerCase());
  check("Regulatory", refMentions.filter((k) => k.charCodeAt(0) - 97 >= d.references.length).map((k) => ({ id: `refmissing-${k}`, rule: "R-REF-01", category: "Regulatory" as const, severity: "error" as const, title: `Body cites reference (${k}) but it is not listed`, location: "Body / Ref", why: "Every cited reference must appear in the Ref line." })));
  d.enclosures.forEach((e, i) => check("Regulatory", !cited("enclosure", String(i + 1)) && { id: `enccite-${i}`, rule: "R-ENCL-01", category: "Regulatory", severity: "warning", title: `Enclosure (${i + 1}) is listed but not cited in the body`, location: "Encl", why: "Each enclosure should be cited in the text.", source: "SECNAV M-5216.5 Ch 2" }));
  const encMentions = [...body.matchAll(/\benclosures?\s*\((\d+)\)/gi)].map((m) => Number(m[1]));
  check("Regulatory", encMentions.filter((n) => n > d.enclosures.length).map((n) => ({ id: `encmissing-${n}`, rule: "R-ENCL-01", category: "Regulatory" as const, severity: "error" as const, title: `Body cites enclosure (${n}) but it is not listed`, location: "Body / Encl", why: "Every cited enclosure must appear in the Encl line." })));

  // placeholders
  const all = [d.sender, d.recipient, d.subject, d.basic_letter, d.signature.name, d.signature.title, ...(meta.letterhead ? d.letterhead : []), ...d.via, ...d.references, ...d.enclosures, body].join(" \n ");
  const ph = [...new Set(all.match(PLACEHOLDER) ?? [])];
  check("Regulatory", ph.length > 0 && { id: "placeholders", rule: "FACT", category: "Regulatory", severity: "warning", title: `${ph.length} unresolved placeholder${ph.length > 1 ? "s" : ""}`, location: ph.slice(0, 4).join(", "), why: "Placeholders mark information you must supply or verify. They are never treated as completed facts." });

  check("Regulatory", !d.signature.name.trim() && { id: "signame", rule: "R-SIG-01", category: "Regulatory", severity: "error", title: "Signature block has no signer name", location: "Signature", why: "The typed signature block identifies who signs. The Adjutant never signs for you." });
  check("Regulatory", d.signature.by_direction && !d.signature.by_direction_confirmed && { id: "bydir", rule: "R-SIG-02", category: "Regulatory", severity: "warning", title: "\"By direction\" selected but authority not confirmed", location: "Signature", why: "\"By direction\" may be used only when written signature authority has been delegated. It is omitted from exports until you confirm.", source: "SECNAV M-5216.5 Ch 2" });
  if (meta.endorsement) check("Regulatory", !d.basic_letter.trim() && { id: "basic", rule: "R-ENDO-01", category: "Regulatory", severity: "error", title: "Endorsement does not identify the basic letter", location: "Endorsement line", why: "An endorsement identifies the correspondence it endorses (originator, SSIC, serial and date)." });
  if (meta.endorsement) check("Regulatory", /\[SELECT:/.test(body) && { id: "disposition", rule: "R-ENDO-01", category: "Regulatory", severity: "warning", title: "Endorsement recommendation not selected", location: "Body", why: "The recommendation must be chosen by the authorized endorser, not generated." });

  if (d.doc_type === "decision_paper" && d.decision) {
    const dp = d.decision;
    check("Regulatory", !dp.recommendation.trim() && { id: "dp-rec", rule: "STAFF", category: "Regulatory", severity: "error", title: "No recommendation stated", location: "Recommendation", why: "A decision paper should state the recommended alternative and why." });
    check("Regulatory", dp.alternatives.filter((a) => a.title.trim()).length < 2 && { id: "dp-alts", rule: "STAFF", category: "Regulatory", severity: "warning", title: "Fewer than two named alternatives", location: "Alternatives", why: "Decision-makers expect at least two options to compare." });
    check("Regulatory", !dp.decision_required.trim() && { id: "dp-decision", rule: "STAFF", category: "Regulatory", severity: "warning", title: "Decision required is not stated", location: "Purpose", why: "State exactly what you need the decision-maker to decide (BLUF)." });
  }
  if (d.doc_type === "point_paper" && d.point) {
    const pp = d.point;
    check("Regulatory", !pp.bottom_line.trim() && { id: "pp-bluf", rule: "STAFF", category: "Regulatory", severity: "error", title: "Bottom line is missing", location: "Bottom line", why: "Lead with the one sentence the leader must take away." });
    check("Regulatory", pp.points.filter((p) => p.text.trim()).length < 2 && { id: "pp-points", rule: "STAFF", category: "Regulatory", severity: "warning", title: "Fewer than two talking points", location: "Talking points", why: "A point paper normally carries two or more talking points." });
    check("Writing", pp.points.some((p) => p.text.split(/\s+/).length > 30) && { id: "pp-long", rule: "STAFF", category: "Writing", severity: "info", title: "A talking point is over 30 words", location: "Talking points", why: "Talking points are short fragments you speak from, not paragraphs." });
  }
  if (d.doc_type === "info_paper" && d.info) {
    const ip = d.info;
    check("Regulatory", !ip.purpose.trim() && { id: "ip-purpose", rule: "STAFF", category: "Regulatory", severity: "error", title: "Purpose is not stated", location: "Purpose", why: "Open with one sentence saying what the leader is being informed about (BLUF)." });
    check("Regulatory", !ip.key_points.some((k) => k.trim()) && { id: "ip-points", rule: "STAFF", category: "Regulatory", severity: "warning", title: "No key points listed", location: "Key points", why: "Leaders read the key points first; list the two to five things they must know." });
    check("Writing", /\b(request (your )?(approval|decision)|approve|disapprove|decision required)\b/i.test([ip.purpose, ip.discussion, ip.way_ahead].join(" ")) && { id: "ip-ask", rule: "STAFF", category: "Writing", severity: "info", title: "Wording asks for a decision", location: "Body", why: "An information paper informs only. If you need a decision, use the Decision Paper builder." });
  }
  // writing
  const long = d.paragraphs.filter((p) => p.text.split(/[.!?]\s/).some((s) => s.split(/\s+/).length > 35));
  check("Writing", long.length > 0 && { id: "long", rule: "R-STYLE-01", category: "Writing", severity: "info", title: `${long.length} paragraph(s) contain sentences over 35 words`, location: "Body", why: "Shorter sentences are easier for decision-makers to read." });
  const passive = (body.match(PASSIVE) ?? []).length;
  check("Writing", passive > 1 && { id: "passive", rule: "R-STYLE-01", category: "Writing", severity: "info", title: `Possible passive voice (${passive} instances)`, location: "Body", why: "Active voice makes responsibility and action clear." });
  check("Writing", INFORMAL.test(body) && { id: "informal", rule: "R-STYLE-01", category: "Writing", severity: "warning", title: "Informal or emotional wording", location: "Body", why: "Official correspondence keeps a professional tone; consider the tone tools in the AI panel." });
  check("Writing", (d.paragraphs[0]?.text.split(/\s+/).length ?? 0) > 80 && { id: "bluf", rule: "R-STYLE-01", category: "Writing", severity: "info", title: "Opening paragraph is long - is the purpose up front?", location: "Paragraph 1", why: "Bottom Line Up Front: state the purpose or request in the first paragraph." });
  check("Regulatory", sensitiveScan(all).length > 0 && { id: "sensitive", rule: "OPSEC", category: "Regulatory", severity: "error", title: "Possible sensitive information detected", location: sensitiveScan(all).join(", "), why: "Do not enter SSNs, EDIPIs, classified information or CUI in this platform." });

  const failedChecks = Object.values(byCategory).reduce((a, c) => a + c.failed, 0);
  const passed = checks - failedChecks;
  return { issues, checks, passed, score: checks ? Math.round((passed / checks) * 100) : 0, byCategory };
}

export function applyAllFormatting(d: DocumentIn): DocumentIn {
  let x = d;
  for (let i = 0; i < 6; i++) {
    const fixable = inspect(x).issues.filter((s) => s.apply && s.category === "Formatting");
    if (!fixable.length) break;
    x = fixable[0].apply!(x);
  }
  return x;
}

export function statusFromInspection(r: Inspection): DocumentIn["review_status"] {
  if (r.issues.some((i) => i.id === "placeholders" || i.id === "from" || i.id === "to" || i.id === "signame")) return "missing_info";
  if (r.issues.some((i) => i.severity === "error")) return "corrections_required";
  return "checks_passed";
}

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft", missing_info: "Missing information", corrections_required: "Formatting corrections required",
  checks_passed: "Formatting checks passed", ready_for_review: "Prepared for administrative review", user_reviewed: "User-marked reviewed",
};

// ---------------- Upload & repair: plain text -> structure ----------------
export function parseText(text: string): DocumentIn {
  const d = newDoc("naval_letter");
  d.paragraphs = []; d.letterhead = []; d.ssic = ""; d.date = "";
  const lines = text.replace(/\r/g, "").split("\n");
  let mode: "head" | "via" | "ref" | "encl" | "body" | "copy" = "head";
  let cur: Paragraph | null = null;
  const dateRx = new RegExp(`^\\d{1,2} (${MONTHS.join("|")})[a-z]* \\d{2,4}$`, "i");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { cur = null; if (mode !== "body" && mode !== "head" && mode !== "copy") mode = "head"; continue; }
    const lab = line.match(/^(From|To|Via|Subj|Subject|Ref|Encl|Copy to)\s*:\s*(.*)$/i);
    if (lab) {
      const k = lab[1].toLowerCase(); const v = lab[2].trim();
      if (k === "from") d.sender = v; else if (k === "to") d.recipient = v;
      else if (k === "subj" || k === "subject") d.subject = v;
      else if (k === "via") { mode = "via"; if (v) d.via.push(v.replace(/^\(\d+\)\s*/, "")); }
      else if (k === "ref") { mode = "ref"; if (v) d.references.push(v.replace(/^\([a-z]\)\s*/i, "")); }
      else if (k === "encl") { mode = "encl"; if (v) d.enclosures.push(v.replace(/^\(\d+\)\s*/, "")); }
      else mode = "copy";
      continue;
    }
    if (mode === "via" && /^\(\d+\)/.test(line)) { d.via.push(line.replace(/^\(\d+\)\s*/, "")); continue; }
    if (mode === "ref" && /^\([a-z]\)/i.test(line)) { d.references.push(line.replace(/^\([a-z]\)\s*/i, "")); continue; }
    if (mode === "encl" && /^\(\d+\)/.test(line)) { d.enclosures.push(line.replace(/^\(\d+\)\s*/, "")); continue; }
    if (mode === "copy") { d.copy_to.push(line); continue; }
    if (mode === "head" && !d.subject) {
      if (/^\d{4,5}$/.test(line)) { d.ssic = line; continue; }
      if (/^Ser\b/i.test(line)) { d.serial = line.replace(/^Ser\s*/i, ""); continue; }
      if (dateRx.test(line)) { d.date = line; continue; }
      if (line === line.toUpperCase() && line.length < 70) { d.letterhead.push(line); continue; }
    }
    const num = raw.match(/^\s*(\d+\.|[a-z]\.|\(\d+\)|\([a-z]\))\s+(.*)$/);
    if (num) {
      const tok = num[1];
      const level = /^\d+\.$/.test(tok) ? 0 : /^[a-z]\.$/.test(tok) ? 1 : /^\(\d+\)$/.test(tok) ? 2 : 3;
      cur = { id: uid(), level, text: num[2].trim() };
      d.paragraphs.push(cur); mode = "body"; continue;
    }
    if (d.subject && line === line.toUpperCase() && /^[A-Z. '-]+$/.test(line) && line.length < 40 && mode === "body" && !cur) { d.signature.name = line; continue; }
    if (cur) cur.text += " " + line;
    else if (d.subject) { cur = { id: uid(), level: 0, text: line }; d.paragraphs.push(cur); mode = "body"; }
  }
  if (!d.letterhead.length) d.letterhead = ["UNITED STATES MARINE CORPS"];
  d.title = `Repaired - ${d.subject.slice(0, 40) || "uploaded document"}`;
  return d;
}

// ---------------- Local (non-AI) document recommendation ----------------
export interface LocalRec { type: DocType; reason: string; ambiguous?: { term: string; options: { label: string; type: DocType | null }[] } }
export function classifyLocally(text: string): LocalRec {
  const t = text.toLowerCase();
  if (/\bloa\b/.test(t) && !/appreciat|appoint|authoriz/.test(t))
    return { type: "loa", reason: "\"LOA\" has several meanings.", ambiguous: { term: "LOA", options: [
      { label: "Letter of Appreciation", type: "loa" }, { label: "Letter of Appointment", type: "appointment" },
      { label: "Letter of Authorization", type: "naval_letter" }, { label: "Letter of Agreement", type: "naval_letter" }, { label: "Line of Accounting (not a letter)", type: null }] } };
  if (/\b(nam|ncm|msm|cert ?comm?|certificate of commendation|meritorious mast|achievement medal|commendation medal|meritorious service medal|award write.?up|citation)\b/.test(t)) return { type: "award", reason: "You described writing an award." };
  if (/point paper|talking points/.test(t)) return { type: "point_paper", reason: "You described short talking points for a brief." };
  if (/info(rmation)? paper|inform (my|the) (commander|co|leadership)|update (my|the) (commander|co) on/.test(t)) return { type: "info_paper", reason: "You described briefing a leader without asking for a decision." };
  if (/decision paper|recommend a decision|brief my (commander|co)|need .* to decide/.test(t)) return { type: "decision_paper", reason: "You described asking a leader to decide among options." };
  if (/apprecia|recogni|thank|volunteer/.test(t)) return { type: "loa", reason: "You described recognizing someone's contribution." };
  if (/appoint|designat|assign .* as|custodian|representative|coordinator/.test(t)) return { type: "appointment", reason: "You described assigning someone to a duty or position." };
  if (/endorse|forward/.test(t)) return { type: "endorsement", reason: "You described forwarding correspondence with a recommendation." };
  if (/\bmfr\b|for the record|document what happened|memorandum for/.test(t)) return { type: "memo_mfr", reason: "You described documenting an event or decision." };
  if (/memo/.test(t)) return { type: "memo_from_to", reason: "You asked for a memorandum." };
  return { type: "naval_letter", reason: /request/.test(t) ? "Requests to higher authority are generally prepared as a standard naval letter. Check whether an official form or system is required instead." : "A standard naval letter fits most official correspondence." };
}

// ---------------- Decision paper composition (deterministic) ----------------
export const newDecision = (): DecisionPaper => ({
  decision_required: "", purpose: "", background: "", facts: [""], assumptions: [], personnel: "", risks: "", coordination: "",
  recommendation: "", decision_date: "", options: ["Approve", "Disapprove", "Approve with modifications", "Return for further coordination"],
  alternatives: [{ title: "", description: "", advantages: "", disadvantages: "", cost: "" }, { title: "", description: "", advantages: "", disadvantages: "", cost: "" }],
});

export function composeDecision(dp: DecisionPaper): Paragraph[] {
  const out: Paragraph[] = [];
  const add = (level: number, text: string) => out.push({ id: uid(), level, text });
  const section = (head: string, text: string, items: string[] = []) => {
    const list = items.map((x) => x.trim()).filter(Boolean);
    if (!text.trim() && !list.length) return;
    if (list.length === 1) { add(0, `${head}.  ${[text.trim(), list[0]].filter(Boolean).join(" ")}`); return; }
    add(0, `${head}.  ${text.trim()}`.trim());
    list.forEach((x) => add(1, x));
  };
  section("PURPOSE", [dp.purpose, dp.decision_required && `Decision required: ${dp.decision_required}`].filter(Boolean).join(" "));
  section("BACKGROUND", dp.background);
  section("FACTS", "", dp.facts);
  section("ASSUMPTIONS", dp.assumptions.some((a) => a.trim()) ? "The following are assumptions, not verified facts:" : "", dp.assumptions);
  const alts = dp.alternatives.filter((a) => a.title.trim() || a.description.trim());
  if (alts.length) {
    add(0, "ALTERNATIVES.");
    alts.forEach((a, i) => {
      add(1, `${a.title.trim() || `[TITLE OF ALTERNATIVE ${i + 1}]`}.  ${a.description.trim()}`.trim());
      const subs = [["Advantages", a.advantages], ["Disadvantages", a.disadvantages], ["Cost", a.cost]].filter(([, v]) => v.trim());
      if (subs.length >= 2) subs.forEach(([k, v]) => add(2, `${k}: ${v.trim()}`));
      else if (subs.length === 1) out[out.length - 1].text += `  ${subs[0][0]}: ${subs[0][1].trim()}`;
    });
  }
  section("PERSONNEL IMPLICATIONS", dp.personnel);
  section("RISKS", dp.risks);
  section("COORDINATION", dp.coordination);
  section("RECOMMENDATION", [dp.recommendation.trim() || "[STATE RECOMMENDED ALTERNATIVE AND WHY]", dp.decision_date && `Decision requested by ${dp.decision_date}.`].filter(Boolean).join(" "));
  return out;
}

/** Fill a still-placeholder letterhead (and empty From/code) from the member's saved default unit letterhead. */
export function withDefaultLetterhead(d: DocumentIn, profile?: Profile | null, unit?: { lines: string[]; service: "USMC" | "USN"; sender: string; originator_code: string }): DocumentIn | null {
  if (!d.letterhead.some((l) => l.startsWith("["))) return null;
  if (profile?.letterhead?.length)
    return { ...d, letterhead: profile.letterhead, service: profile.service, sender: d.sender || profile.sender, originator_code: d.originator_code || profile.originator_code };
  if (unit?.lines.length) // a unit's default letterhead fills in for members without a personal default
    return { ...d, letterhead: unit.lines, service: unit.service, sender: d.sender || unit.sender, originator_code: d.originator_code || unit.originator_code };
  return null;
}

// ---------------- Award citation composition (deterministic starter wording) ----------------
export const newAward = (kind: AwardKind): AwardInfo => ({
  kind, rank: "", name: "", pronoun: "he", unit: "", billet: "", period_from: "", period_to: "", occasion: "", accomplishments: ["", ""], impact: "", citation: "",
});

const OPENERS: Record<AwardKind, string> = {
  coc: "For outstanding performance of duty while serving as",
  mast: "For meritorious performance of duty while serving as",
  nam: "For professional achievement in the superior performance of {his} duties while serving as",
  ncm: "For meritorious service while serving as",
  msm: "For outstanding meritorious service while serving as",
};

/** Builds starter citation wording from the member's own entries. Placeholders mark anything missing. */
export function composeCitation(a: AwardInfo, service: "USMC" | "USN"): string {
  const his = a.pronoun === "she" ? "her" : "his";
  const him = a.pronoun === "she" ? "her" : "him";
  const last = a.name.trim().split(/\s+/).pop() || "[LAST NAME]";
  const who = `${a.rank.trim() || "[RANK]"} ${last}`;
  const period = a.period_from || a.period_to ? ` from ${a.period_from || "[START DATE]"} to ${a.period_to || "[END DATE]"}` : " [FROM DATE TO DATE]";
  const facts = a.accomplishments.map((x) => x.trim()).filter(Boolean).map((x) => (/[.!]$/.test(x) ? x : `${x}.`));
  const great = a.kind === "ncm" || a.kind === "msm" ? "great " : "";
  const svc = service === "USMC" ? "the Marine Corps and the United States Naval Service" : "the United States Naval Service";
  return [
    `${OPENERS[a.kind].replace("{his}", his)} ${a.billet.trim() || "[BILLET]"}, ${a.unit.trim() || "[UNIT]"},${period}.`,
    ...(facts.length ? facts : ["[DESCRIBE VERIFIED ACCOMPLISHMENTS AND THEIR IMPACT]"]),
    a.impact.trim() ? (/[.!]$/.test(a.impact.trim()) ? a.impact.trim() : `${a.impact.trim()}.`) : "",
    `${who}'s initiative, perseverance, and total dedication to duty reflected ${great}credit upon ${him}self and upheld the highest traditions of ${svc}.`,
  ].filter(Boolean).join(" ");
}

// ---------------- Point paper composition (deterministic, bulleted) ----------------
export const newPoint = (): PointPaper => ({ bottom_line: "", points: [{ text: "", subs: [] }, { text: "", subs: [] }] });

export function composePoint(pp: PointPaper): Paragraph[] {
  const out: Paragraph[] = [{ id: uid(), level: 0, text: `BOTTOM LINE: ${pp.bottom_line.trim() || "[STATE THE ONE-SENTENCE TAKEAWAY]"}` }];
  pp.points.filter((p) => p.text.trim()).forEach((p) => {
    out.push({ id: uid(), level: 0, text: p.text.trim() });
    p.subs.map((s) => s.trim()).filter(Boolean).forEach((s) => out.push({ id: uid(), level: 1, text: s }));
  });
  return out;
}

const BULLETS = ["\u2022", "\u2013", "o", "-"];
/** Paragraph labels exactly as exported: bullets for point papers, 1. a. (1) (a) otherwise. */
export const paraLabels = (d: Pick<DocumentIn, "doc_type" | "paragraphs">) =>
  d.doc_type === "point_paper" ? d.paragraphs.map((p) => BULLETS[Math.max(0, Math.min(3, p.level))]) : numberParagraphs(d.paragraphs);

// ---------------- Information paper composition (deterministic) ----------------
export const newInfo = (): InfoPaper => ({ purpose: "", key_points: ["", ""], discussion: "", way_ahead: "" });

export function composeInfo(ip: InfoPaper): Paragraph[] {
  const out: Paragraph[] = [];
  const add = (level: number, text: string) => out.push({ id: uid(), level, text });
  add(0, `PURPOSE.  ${ip.purpose.trim() || "[STATE WHAT THE LEADER IS BEING INFORMED ABOUT]"}`);
  const pts = ip.key_points.map((k) => k.trim()).filter(Boolean);
  if (pts.length === 1) add(0, `KEY POINTS.  ${pts[0]}`);
  else if (pts.length) { add(0, "KEY POINTS."); pts.forEach((k) => add(1, k)); }
  if (ip.discussion.trim()) add(0, `DISCUSSION.  ${ip.discussion.trim()}`);
  if (ip.way_ahead.trim()) add(0, `WAY AHEAD.  ${ip.way_ahead.trim()}`);
  return out;
}

export const editPath = (d: { id: string; doc_type: DocType }) => (GUIDED_PATH[d.doc_type] ? `${GUIDED_PATH[d.doc_type]}/${d.id}` : `/editor/${d.id}`);
