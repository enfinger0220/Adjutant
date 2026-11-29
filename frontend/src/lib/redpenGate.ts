import { apiPost } from "@/lib/api";
import type { DocType, DocumentIn, RedPenReport } from "@/lib/types";

const LETTER_TYPES: DocType[] = ["naval_letter", "memo_mfr", "memo_from_to", "endorsement", "loa", "appointment"];

/**
 * Runs the Red Pen on the exact Word file a letter exports to. If it finds must-fix items, the user sees
 * them with their manual citations and decides whether to export anyway. Returns true to continue.
 */
export async function redPenGate(doc: DocumentIn): Promise<boolean> {
  if (!LETTER_TYPES.includes(doc.doc_type)) return true;
  let report: RedPenReport;
  try {
    report = await apiPost<RedPenReport>("/redpen/document", doc);
  } catch {
    return true; // the check must never block an export because it could not run
  }
  const errors = report.findings.filter((f) => f.severity === "error");
  if (errors.length === 0) return true;
  const list = errors.slice(0, 6).map((f) => `- ${f.title} (${f.cite})`).join("\n");
  const more = errors.length > 6 ? `\n...and ${errors.length - 6} more` : "";
  return window.confirm(`The Red Pen found ${errors.length} must-fix item${errors.length === 1 ? "" : "s"} against SECNAV M-5216.5:\n\n${list}${more}\n\nExport anyway?`);
}
