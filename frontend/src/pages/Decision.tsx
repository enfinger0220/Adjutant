import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Download, Loader2, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import DocPreview from "@/components/DocPreview";
import { Hint, SignatureSection, SsicPicker } from "@/components/DocFields";
import { RedPen } from "@/components/Panels";
import { MemberGate } from "@/components/AppShell";
import { DriveSave } from "@/components/StaffPaper";
import { apiBlob, apiGet, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { composeDecision, inspect, newDoc, sensitiveScan, statusFromInspection } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { Alternative, DecisionPaper, Doc, DocumentIn, RewriteOut } from "@/lib/types";
import { cn } from "@/lib/utils";

function Polish({ value, onChange, id, mode }: { value: string; onChange: (v: string) => void; id: string; mode?: string }) {
  const access = useAccess();
  const [busy, setBusy] = useState(false);
  if (!access.paid || !value.trim()) return null;
  return (
    <Button size="xs" variant="ghost" disabled={busy} data-testid={`dp-polish-${id}`} onClick={async () => {
      if (sensitiveScan(value).length) { toast.error("Remove sensitive information first."); return; }
      setBusy(true);
      try {
        const r = await apiPost<RewriteOut>("/ai/rewrite", { text: value, mode: mode ?? "Concise, professional staff-paper wording. Keep every fact, number and name; add nothing." });
        if (window.confirm(`Proposed wording:\n\n${r.revised}\n\n${r.explanation}\n\nAccept this change?`)) onChange(r.revised);
      } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
    }}>{busy ? <Loader2 className="animate-spin" /> : <Wand2 />} Polish wording</Button>
  );
}

export function Area({ label, id, value, onChange, hint, rows = 3, mode }: { label: string; id: string; value: string; onChange: (v: string) => void; hint?: string; rows?: number; mode?: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between"><Label htmlFor={id} className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label><Polish id={id} value={value} onChange={onChange} mode={mode} /></div>
      <Textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} data-testid={`dp-${id}`} />
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

export function Lines({ label, items, onChange, id, placeholder }: { label: string; items: string[]; onChange: (v: string[]) => void; id: string; placeholder: string }) {
  return (
    <div className="space-y-2">
      <Label className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label>
      {items.map((x, i) => (
        <div key={i} className="flex gap-1">
          <Input value={x} placeholder={placeholder} onChange={(e) => onChange(items.map((y, k) => (k === i ? e.target.value : y)))} data-testid={`dp-${id}-${i}`} />
          <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => onChange(items.filter((_, k) => k !== i))}><Trash2 /></Button>
        </div>
      ))}
      <Button size="sm" variant="outline" onClick={() => onChange([...items, ""])} data-testid={`dp-${id}-add`}><Plus /> Add</Button>
    </div>
  );
}

export const strip = (d: Doc): DocumentIn => {
  const { id: _i, user_id: _u, version: _v, kb_version: _k, created_at: _c, updated_at: _up, ...rest } = d;
  return rest;
};

export default function Decision() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const access = useAccess();
  const remote = useQuery({ queryKey: ["doc", id], queryFn: () => apiGet<Doc>(`/documents/${id}`), enabled: !!id && access.paid });
  const [doc, setDoc] = useState<DocumentIn>(() => ({ ...newDoc("decision_paper"), title: "Decision Paper - draft" }));
  const [step, setStep] = useState(0);
  useEffect(() => { if (remote.data) setDoc(strip(remote.data)); }, [remote.data]);

  const dp = doc.decision ?? newDoc("decision_paper").decision!;
  const setDp = (p: Partial<DecisionPaper>) => { const next = { ...dp, ...p }; setDoc((d) => ({ ...d, decision: next, paragraphs: composeDecision(next) })); };
  const patch = (p: Partial<DocumentIn>) => setDoc((d) => ({ ...d, ...p }));
  const setAlt = (i: number, p: Partial<Alternative>) => setDp({ alternatives: dp.alternatives.map((a, k) => (k === i ? { ...a, ...p } : a)) });
  const report = inspect(doc);

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...doc, paragraphs: composeDecision(dp), review_status: statusFromInspection(report) };
      return id ? apiPut<Doc>(`/documents/${id}`, body) : apiPost<Doc>("/documents", body);
    },
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: ["documents"] }); toast.success("Decision paper saved"); if (!id) nav(`/decision/${d.id}`, { replace: true }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const exportAs = async (fmt: string) => {
    try {
      const d = await save.mutateAsync();
      downloadBlob(await apiBlob(`/documents/${d.id}/export/${fmt}`), `${doc.title.replace(/[^A-Za-z0-9_-]+/g, "_")}.${fmt}`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const steps: { title: string; ask: string; body: React.ReactNode }[] = [
    { title: "Header", ask: "Who is this for, and what is it about?", body: (
      <div className="space-y-3">
        <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">File title</Label><Input value={doc.title} onChange={(e) => patch({ title: e.target.value })} data-testid="dp-title" /></div>
        <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Subject</Label><Input value={doc.subject} onChange={(e) => patch({ subject: e.target.value })} data-testid="dp-subject" placeholder="PROPOSED ADMINISTRATIVE INITIATIVE" /></div>
        <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">For (decision-maker)</Label><Input value={doc.recipient} onChange={(e) => patch({ recipient: e.target.value })} data-testid="dp-for" placeholder="Commanding Officer" /></div>
        <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">From</Label><Input value={doc.sender} onChange={(e) => patch({ sender: e.target.value })} data-testid="dp-from" /></div>
        <div className="flex items-end gap-2"><div className="flex-1 space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">SSIC (optional)</Label><Input value={doc.ssic} onChange={(e) => patch({ ssic: e.target.value })} data-testid="dp-ssic" /></div><SsicPicker onPick={(c) => patch({ ssic: c })} /></div>
        <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Date</Label><Input value={doc.date} onChange={(e) => patch({ date: e.target.value })} data-testid="dp-date" /></div>
        <Hint>There is no single universal decision paper format. This structure follows common staff practice - confirm your command's required format.</Hint>
      </div>) },
    { title: "Decision", ask: "What exactly do you need decided, and why now?", body: (
      <div className="space-y-4">
        <Area id="decision-required" label="Decision required" value={dp.decision_required} onChange={(v) => setDp({ decision_required: v })} hint="One sentence. Example: Approve a pilot of a monthly administrative inspection." rows={2} />
        <Area id="purpose" label="Purpose" value={dp.purpose} onChange={(v) => setDp({ purpose: v })} />
        <Area id="background" label="Background" value={dp.background} onChange={(v) => setDp({ background: v })} rows={4} />
      </div>) },
    { title: "Facts", ask: "What facts support the decision? What are you assuming?", body: (
      <div className="space-y-5">
        <Lines id="fact" label="Relevant facts (verified)" items={dp.facts} onChange={(v) => setDp({ facts: v })} placeholder="A fact you can verify" />
        <Lines id="assumption" label="Assumptions (clearly labeled, not facts)" items={dp.assumptions} onChange={(v) => setDp({ assumptions: v })} placeholder="An assumption" />
      </div>) },
    { title: "Alternatives", ask: "What options does the decision-maker have?", body: (
      <div className="space-y-4">
        {dp.alternatives.map((a, i) => (
          <div key={i} className="space-y-2 rounded-lg border p-3" data-testid={`dp-alt-${i}`}>
            <div className="flex items-center gap-2"><span className="font-mono text-sm text-gold">COA {i + 1}</span>
              <Input value={a.title} placeholder="Short title" onChange={(e) => setAlt(i, { title: e.target.value })} data-testid={`dp-alt-title-${i}`} />
              <Button size="icon-sm" variant="ghost" aria-label="Remove alternative" onClick={() => setDp({ alternatives: dp.alternatives.filter((_, k) => k !== i) })}><Trash2 /></Button></div>
            <Area id={`alt-desc-${i}`} label="Description" value={a.description} onChange={(v) => setAlt(i, { description: v })} rows={2} />
            <div className="grid gap-2 md:grid-cols-3">
              <Area id={`alt-adv-${i}`} label="Advantages" value={a.advantages} onChange={(v) => setAlt(i, { advantages: v })} rows={2} />
              <Area id={`alt-dis-${i}`} label="Disadvantages" value={a.disadvantages} onChange={(v) => setAlt(i, { disadvantages: v })} rows={2} />
              <Area id={`alt-cost-${i}`} label="Cost" value={a.cost} onChange={(v) => setAlt(i, { cost: v })} rows={2} />
            </div>
          </div>
        ))}
        <Button size="sm" variant="outline" data-testid="dp-alt-add" onClick={() => setDp({ alternatives: [...dp.alternatives, { title: "", description: "", advantages: "", disadvantages: "", cost: "" }] })}><Plus /> Add alternative</Button>
      </div>) },
    { title: "Risks", ask: "What are the people, risk and coordination implications?", body: (
      <div className="space-y-4">
        <Area id="personnel" label="Personnel implications" value={dp.personnel} onChange={(v) => setDp({ personnel: v })} />
        <Area id="risks" label="Risks" value={dp.risks} onChange={(v) => setDp({ risks: v })} />
        <Area id="coordination" label="Coordination (offices consulted and their positions)" value={dp.coordination} onChange={(v) => setDp({ coordination: v })} />
      </div>) },
    { title: "Recommendation", ask: "What do you recommend, and by when is a decision needed?", body: (
      <div className="space-y-4">
        <Area id="recommendation" label="Recommendation" value={dp.recommendation} onChange={(v) => setDp({ recommendation: v })} hint="Name the recommended alternative and the main reason." />
        <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Decision requested by</Label><Input value={dp.decision_date} onChange={(e) => setDp({ decision_date: e.target.value })} data-testid="dp-decision-date" placeholder="e.g. 15 Feb 26" /></div>
        <Lines id="option" label="Decision block options (printed unselected)" items={dp.options} onChange={(v) => setDp({ options: v })} placeholder="Option label" />
        <Hint>The Adjutant never marks a decision. Only the decision-maker selects an option, through your authorized process.</Hint>
      </div>) },
    { title: "Prepared by", ask: "Who prepared the paper?", body: <SignatureSection doc={doc} patch={patch} /> },
    { title: "Review & export", ask: "Review the checks, then save or export.", body: (
      <div className="space-y-4">
        <RedPen doc={doc} onChange={setDoc} />
        <MemberGate feature="Saving and exporting decision papers">
          <div className="space-y-3"><div className="flex flex-wrap gap-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="dp-save"><Save /> Save</Button>
            <Button variant="outline" onClick={() => exportAs("docx")} data-testid="dp-export-docx"><Download /> Word (.docx)</Button>
            <Button variant="outline" onClick={() => exportAs("pdf")} data-testid="dp-export-pdf"><Download /> PDF</Button>
          </div>
          <DriveSave save={() => save.mutateAsync()} testid="dp" /></div>
        </MemberGate>
      </div>) },
  ];
  const s = steps[step];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_minmax(0,560px)]">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-gold">Staff Officer Center · Decision paper</p>
        <ol className="mt-4 flex flex-wrap gap-1" aria-label="Progress">
          {steps.map((x, i) => (
            <li key={x.title}><button onClick={() => setStep(i)} data-testid={`dp-step-${i}`} className={cn("flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors", i === step ? "border-gold text-gold" : i < step ? "text-ok" : "text-muted-foreground")}>
              {i < step ? <Check className="size-3" /> : <span>{i + 1}</span>} {x.title}</button></li>
          ))}
        </ol>
        <div className="mt-6 rounded-xl border bg-card p-6" key={step}>
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="dp-question">{s.ask}</h1>
          <div className="mt-5">{s.body}</div>
        </div>
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)} data-testid="dp-back"><ArrowLeft /> Back</Button>
          {step < steps.length - 1 && <Button onClick={() => setStep(step + 1)} data-testid="dp-next">Next <ArrowRight /></Button>}
        </div>
      </div>
      <div className="hidden lg:block">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Live preview</p>
        <div className="h-[calc(100vh-200px)] overflow-y-auto rounded-xl border bg-surface p-4"><div style={{ zoom: 0.62 }}><DocPreview doc={doc} /></div></div>
      </div>
    </div>
  );
}
