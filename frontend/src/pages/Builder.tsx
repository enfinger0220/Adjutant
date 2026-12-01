import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import DocPreview from "@/components/DocPreview";
import { AddressSection, BodySection, HeaderSection, Hint, RefEnclSection, SignatureSection, SubjectSection } from "@/components/DocFields";
import { Readiness } from "@/components/Panels";
import { apiPost, errorMessage } from "@/lib/api";
import { GUIDED_PATH, inspect, newDoc, sensitiveScan, statusFromInspection, TYPE_META, uid, withDefaultLetterhead } from "@/lib/engine";
import { saveDraft, useAccess, usePrefs, useProfile } from "@/lib/store";
import { unitDefault, useUnits } from "@/components/Units";
import type { Doc, DocType, DocumentIn, DraftOut } from "@/lib/types";
import { cn } from "@/lib/utils";

const TONES = ["Concise and direct", "Formal and professional", "Administrative", "Persuasive but respectful", "Executive-level", "Neutral and factual", "Warm"];
const QUESTIONS: Record<DocType, string[]> = {
  naval_letter: ["What are you requesting or reporting?", "Why is it necessary?", "What relevant dates apply?", "Is there a required decision date?", "Who is the point of contact?"],
  loa: ["Who is being recognized (name/rank as you want it printed)?", "What did they do, and when?", "Who benefited?", "What impact can be verified?", "Formal, warm or concise?"],
  appointment: ["Position or additional duty title", "Governing order or reference for the duty", "Effective date", "Scope of responsibility", "Duration / supersession language", "Required acknowledgment or qualifications"],
  memo_mfr: ["What happened, when, and who was involved?", "What was decided?", "What follow-up actions are required?"],
  memo_from_to: ["Purpose of the memorandum", "Key details", "Action requested"],
  endorsement: ["Which letter are you endorsing?", "Comments you want to include (leave the recommendation to the endorser)"],
  decision_paper: [],
  info_paper: [],
  point_paper: [],
  award: [],
};

export default function Builder() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const access = useAccess();
  const prefs = usePrefs();
  const profile = useProfile(access.signedIn);
  const initialType = (params.get("type") as DocType) in TYPE_META && !GUIDED_PATH[params.get("type") as DocType] ? (params.get("type") as DocType) : "naval_letter";
  const [doc, setDoc] = useState<DocumentIn>(() => ({ ...newDoc(initialType), subject: params.get("subject") || TYPE_META[initialType].subject }));
  const [step, setStep] = useState(0);
  const [facts, setFacts] = useState(params.get("q") ?? "");
  const [tone, setTone] = useState(TONES[1]);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState("");
  const patch = (p: Partial<DocumentIn>) => setDoc((d) => ({ ...d, ...p }));
  // the default unit letterhead pre-fills every new letter
  const units = useUnits();
  useEffect(() => { if (profile.data || units.data) setDoc((d) => withDefaultLetterhead(d, profile.data, unitDefault(units.data)) ?? d); }, [profile.data, units.data]);
  const beginner = prefs.mode === "beginner";

  const applyProfile = () => {
    if (!profile.data) return;
    const p = profile.data;
    patch({ service: p.service, letterhead: p.letterhead.length ? p.letterhead : doc.letterhead, sender: p.sender || doc.sender, originator_code: p.originator_code || doc.originator_code,
      signature: { ...doc.signature, name: p.signer_name || doc.signature.name, title: p.signer_title || doc.signature.title } });
    toast.success("Saved profile applied");
  };

  const generate = async () => {
    const hits = sensitiveScan(facts);
    if (hits.length) { toast.error(`Blocked: remove ${hits.join(", ")}.`); return; }
    setBusy(true);
    try {
      const out = await apiPost<DraftOut>("/ai/draft", { doc_type: doc.doc_type, subject: doc.subject, facts: `${facts}\nReferences listed: ${doc.references.join("; ") || "none"}\nEnclosures listed: ${doc.enclosures.join("; ") || "none"}`, tone });
      patch({ subject: out.subject || doc.subject, paragraphs: out.paragraphs.map((p) => ({ id: uid(), ...p })) });
      setNotes(out.notes);
      toast.success("Draft generated from your facts. Review every placeholder.");
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const steps: { title: string; ask: string; body: React.ReactNode }[] = [
    { title: "Document", ask: "What are you writing?", body: (
      <div className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(TYPE_META) as DocType[]).map((t) => (
          <button key={t} data-testid={`builder-type-${t}`} onClick={() => GUIDED_PATH[t] ? nav(GUIDED_PATH[t]!) : setDoc((d) => ({ ...newDoc(t), sender: d.sender, recipient: d.recipient, signature: d.signature, letterhead: d.letterhead }))}
            className={cn("rounded-lg border p-3 text-left transition-colors hover:border-gold/60", doc.doc_type === t && "border-gold bg-gold/10")}>
            <p className="font-medium">{TYPE_META[t].label}</p><p className="mt-1 text-xs text-muted-foreground">{TYPE_META[t].blurb}</p>
          </button>
        ))}
        <Hint>Need an LOI, OPORD format or award citation? Those builders are planned - see Templates. If an official form or system is required (e.g., leave, awards systems), use it instead of a letter.</Hint>
      </div>) },
    { title: "Sender", ask: "Who is submitting this, and from which command?", body: (
      <div className="space-y-4">{profile.data && <Button size="sm" variant="outline" onClick={applyProfile} data-testid="builder-apply-profile">Use my saved command profile</Button>}<HeaderSection doc={doc} patch={patch} beginner={beginner} /></div>) },
    { title: "Recipient & routing", ask: "Who needs to receive or approve this? Does it go through anyone first?", body: <AddressSection doc={doc} patch={patch} beginner={beginner} /> },
    { title: "Subject", ask: "In a few words, what is this about?", body: <SubjectSection doc={doc} patch={patch} beginner={beginner} /> },
    { title: "References & enclosures", ask: "Do any orders, policies or prior letters apply? Are you attaching anything?", body: <RefEnclSection doc={doc} patch={patch} /> },
    { title: "Facts & draft", ask: "Tell us the facts in plain English - we'll organize them.", body: (
      <div className="space-y-3">
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{QUESTIONS[doc.doc_type].map((q) => <li key={q}>{q}</li>)}</ul>
        <Textarea rows={6} data-testid="builder-facts" value={facts} onChange={(e) => setFacts(e.target.value)} placeholder="Only include facts you can verify. No SSNs, EDIPIs, medical or sensitive operational details." />
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Tone</Label>
            <Select value={tone} onValueChange={(v: string) => setTone(v)}><SelectTrigger className="w-56" data-testid="builder-tone"><SelectValue /></SelectTrigger><SelectContent>{TONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select></div>
          {access.paid
            ? <Button onClick={generate} disabled={busy || !facts.trim()} data-testid="builder-generate">{busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Draft with AI</Button>
            : <p className="text-xs text-muted-foreground">AI drafting is for members. Starter paragraphs with placeholders are used below - edit them directly.</p>}
        </div>
        {notes && <p className="rounded-md border border-warn/40 bg-warn/5 p-2 text-xs">Verify: {notes}</p>}
        <BodySection doc={doc} patch={patch} />
      </div>) },
    { title: "Signature", ask: "Who will sign it?", body: <SignatureSection doc={doc} patch={patch} beginner={beginner} /> },
    { title: "Review", ask: "Review the automated checks, then open the full editor to finish.", body: <Readiness r={inspect(doc)} /> },
  ];

  const finish = async () => {
    const body = { ...doc, review_status: statusFromInspection(inspect(doc)) };
    if (access.paid) {
      try { const d = await apiPost<Doc>("/documents", body); nav(`/editor/${d.id}`); return; }
      catch (e) { toast.error(errorMessage(e)); }
    }
    saveDraft(body);
    nav("/editor");
  };

  const s = steps[step];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_minmax(0,560px)]">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-gold">Guided builder · {TYPE_META[doc.doc_type].label}</p>
        <ol className="mt-4 flex flex-wrap gap-1" aria-label="Progress">
          {steps.map((x, i) => (
            <li key={x.title}><button onClick={() => setStep(i)} data-testid={`builder-step-${i}`} className={cn("flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors", i === step ? "border-gold text-gold" : i < step ? "text-ok" : "text-muted-foreground")}>
              {i < step ? <Check className="size-3" /> : <span>{i + 1}</span>} {x.title}</button></li>
          ))}
        </ol>
        <div className="mt-6 rounded-xl border bg-card p-6 rise-in" key={step}>
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="builder-question">{s.ask}</h1>
          <div className="mt-5">{s.body}</div>
        </div>
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)} data-testid="builder-back"><ArrowLeft /> Back</Button>
          {step < steps.length - 1
            ? <Button onClick={() => setStep(step + 1)} data-testid="builder-next">Next <ArrowRight /></Button>
            : <Button onClick={finish} data-testid="builder-finish">Open in editor <ArrowRight /></Button>}
        </div>
      </div>
      <div className="hidden lg:block">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Live preview</p>
        <div className="h-[calc(100vh-200px)] overflow-hidden rounded-xl border bg-surface p-4"><div style={{ zoom: 0.62 }}><DocPreview doc={doc} /></div></div>
      </div>
    </div>
  );
}
