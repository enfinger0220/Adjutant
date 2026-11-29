import { Fragment } from "react";
import { ORDINALS, paraLabels, refLetter, TYPE_META } from "@/lib/engine";
import type { DocumentIn } from "@/lib/types";

// Letterhead typography mirrors backend/lib/docgen.py (LH_TOP_IN, LH_SIZES, LH_LEADING).
const LH_TOP_IN = 0.625;
const lhSize = (i: number): [number, number] => (i === 0 ? [10, 12] : i === 1 ? [8, 8] : [6, 7.5]);

// Highlights unresolved [PLACEHOLDERS] so they are never mistaken for completed facts.
function T({ text }: { text: string }) {
  const parts = text.split(/(\[[A-Z][A-Z0-9 ,/."'()-]{2,}\])/g);
  return <>{parts.map((p, i) => (/^\[[A-Z]/.test(p) ? <span key={i} className="ph">{p}</span> : <Fragment key={i}>{p}</Fragment>))}</>;
}

function Labeled({ label, lines }: { label: string; lines: string[] }) {
  return (
    <>{lines.map((l, i) => (
      <div key={i} className="grid grid-cols-[0.75in_1fr]"><span>{i === 0 ? label : ""}</span><span><T text={l} /></span></div>
    ))}</>
  );
}

// Center panel: on-screen render of the same block order the server engine (lib/docgen.py) exports.
export default function DocPreview({ doc, scale = 1 }: { doc: DocumentIn; scale?: number }) {
  const meta = TYPE_META[doc.doc_type];
  const nums = paraLabels(doc);
  const letterhead = doc.letterhead.filter((l) => l.trim());
  const ident = ["memo_mfr", "decision_paper", "info_paper", "point_paper"].includes(doc.doc_type) ? [doc.ssic, doc.date] : [doc.ssic, doc.originator_code, doc.serial ? `Ser ${doc.serial}` : "", doc.date];
  const vias = doc.via.filter((v) => v.trim());
  const refs = doc.references.filter((r) => r.trim());
  const encl = doc.enclosures.filter((e) => e.trim());
  const s = doc.signature;
  const sig = [(s.name || "[SIGNER NAME]").toUpperCase(), s.acting ? "Acting" : "", s.title, s.by_direction && s.by_direction_confirmed ? "By direction" : ""].filter(Boolean);
  const lhLines = letterhead.length ? letterhead : [doc.service === "USMC" ? "UNITED STATES MARINE CORPS" : "DEPARTMENT OF THE NAVY"];
  const lhBottom = LH_TOP_IN + lhLines.reduce((s, _, i) => s + lhSize(i)[1], 0) / 72;
  return (
    <div style={{ transform: `scale(${scale})`, transformOrigin: "top center" }} className="mx-auto w-fit">
      <article className="paper relative" data-testid="document-preview" aria-label="Document page preview">
        {meta.letterhead && (
          /* 1-inch seal, 1/2 inch from the upper-left and top edges of the sheet (SECNAV M-5216.5 ch 2 para 12b(1); App C para 1b) */
          <img src="/dow-seal.png" alt="Department of War seal" data-testid="preview-seal" className="pointer-events-none absolute select-none" style={{ left: "0.5in", top: "0.5in", width: "1in", height: "1in" }} />
        )}
        {meta.letterhead && (
          /* App C para 1d: first line centered 5/8 in from the top edge (10 pt), activity name 8 pt, address 6 pt capitals */
          <div className="absolute inset-x-0 text-center" style={{ top: `${LH_TOP_IN}in`, fontFamily: "Arial, Helvetica, sans-serif" }} data-testid="preview-letterhead">
            {lhLines.map((l, i) => (
              <div key={i} style={{ fontSize: `${lhSize(i)[0]}pt`, lineHeight: `${lhSize(i)[1]}pt`, fontWeight: i === 0 ? 700 : 400 }}><T text={l.toUpperCase()} /></div>
            ))}
          </div>
        )}
        {/* Starts 2 in from the right edge of the page (SECNAV M-5216.5); a long line pushes the block left so it ends at the margin. */}
        <div style={{ marginLeft: "auto", width: "fit-content", minWidth: "1in", marginTop: meta.letterhead ? `calc(${Math.max(0, lhBottom - 1)}in + 1.15em)` : 0 }} data-testid="preview-ident">
          {ident.filter(Boolean).map((l, i) => <div key={i}>{l}</div>)}
        </div>
        {meta.endorsement && <p className="mt-[1.15em]"><T text={`${ORDINALS[doc.endorsement_number - 1]} ENDORSEMENT on ${doc.basic_letter || "[IDENTIFY BASIC LETTER]"}`} /></p>}
        {meta.heading && <p className="mt-[1.15em]">{meta.heading}</p>}
        {meta.addressed && (
          <div className="mt-[1.15em]">
            <Labeled label="From:" lines={[doc.sender || "[CONFIRM ORIGINATOR]"]} />
            <Labeled label={["decision_paper", "info_paper", "point_paper"].includes(doc.doc_type) ? "For:" : "To:"} lines={[doc.recipient || "[CONFIRM RECIPIENT]"]} />
            {vias.length > 0 && <Labeled label="Via:" lines={vias.map((v, i) => (vias.length > 1 ? `(${i + 1}) ${v}` : v))} />}
          </div>
        )}
        <div className="mt-[1.15em]" data-testid="preview-subject"><Labeled label="Subj:" lines={[(doc.subject || "[INSERT SUBJECT]").toUpperCase()]} /></div>
        {/* Ref: second line below Subj (para 7-2.10c); Encl: second line below the previous heading (para 7-2.11b) */}
        {refs.length > 0 && <div className="mt-[1.15em]"><Labeled label="Ref:" lines={refs.map((r, i) => `(${refLetter(i)}) ${r}`)} /></div>}
        {encl.length > 0 && <div className="mt-[1.15em]"><Labeled label="Encl:" lines={encl.map((e, i) => `(${i + 1}) ${e}`)} /></div>}
        <div className="mt-[1.15em]">
          {doc.paragraphs.map((p, i) => (
            <p key={p.id} style={{ textIndent: `${p.level * 0.25}in`, marginBottom: "1.15em" }} data-testid={`preview-paragraph-${i}`}>
              {nums[i]}&nbsp;&nbsp;<T text={p.text} />
            </p>
          ))}
        </div>
        <div style={{ marginLeft: "3.25in", marginTop: "3.45em" }} data-testid="preview-signature">
          {sig.map((l, i) => <div key={i}><T text={l} /></div>)}
        </div>
        {doc.doc_type === "decision_paper" && (
          <div data-testid="preview-decision-block">{(doc.decision?.options ?? []).filter((o) => o.trim()).length > 0 && <p className="mt-[1.15em]">DECISION:</p>}
            {(doc.decision?.options ?? []).filter((o) => o.trim()).map((o) => <p key={o} className="mt-[1.15em]">{o}&nbsp;&nbsp;______________</p>)}</div>
        )}
        {doc.copy_to.filter((c) => c.trim()).length > 0 && (
          <div className="mt-[1.15em]"><div>Copy to:</div>{doc.copy_to.filter((c) => c.trim()).map((c, i) => <div key={i}>{c}</div>)}</div>
        )}
      </article>
    </div>
  );
}
