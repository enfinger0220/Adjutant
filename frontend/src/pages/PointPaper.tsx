import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Download, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import DocPreview from "@/components/DocPreview";
import { Hint, SignatureSection, SsicPicker } from "@/components/DocFields";
import { RedPen } from "@/components/Panels";
import { MemberGate } from "@/components/AppShell";
import { confirmLength, DriveSave, OnePageNotice, usePageCount } from "@/components/StaffPaper";
import { Area, Lines, strip } from "@/pages/Decision";
import { apiBlob, apiGet, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { composePoint, inspect, newDoc, newPoint, statusFromInspection } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { Doc, DocumentIn, PointPaper, TalkingPoint } from "@/lib/types";
import { cn } from "@/lib/utils";

const fresh = (): DocumentIn => {
  const d = { ...newDoc("point_paper"), title: "Point Paper - draft" };
  return { ...d, paragraphs: composePoint(d.point!) };
};

export default function PointPaperPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const access = useAccess();
  const remote = useQuery({ queryKey: ["doc", id], queryFn: () => apiGet<Doc>(`/documents/${id}`), enabled: !!id && access.paid });
  const [doc, setDoc] = useState<DocumentIn>(fresh);
  const [step, setStep] = useState(0);
  useEffect(() => { if (remote.data) setDoc(strip(remote.data)); }, [remote.data]);

  const pp = doc.point ?? newPoint();
  const setPp = (p: Partial<PointPaper>) => { const next = { ...pp, ...p }; setDoc((d) => ({ ...d, point: next, paragraphs: composePoint(next) })); };
  const setPt = (i: number, p: Partial<TalkingPoint>) => setPp({ points: pp.points.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const patch = (p: Partial<DocumentIn>) => setDoc((d) => ({ ...d, ...p }));
  const report = inspect(doc);
  const last = 5;
  const pages = usePageCount(doc, step === last).data?.pages;

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...doc, paragraphs: composePoint(pp), review_status: statusFromInspection(report) };
      return id ? apiPut<Doc>(`/documents/${id}`, body) : apiPost<Doc>("/documents", body);
    },
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: ["documents"] }); toast.success("Point paper saved"); if (!id) nav(`/point-paper/${d.id}`, { replace: true }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const exportAs = async (fmt: string) => {
    if (!confirmLength(pages)) return;
    try {
      const d = await save.mutateAsync();
      downloadBlob(await apiBlob(`/documents/${d.id}/export/${fmt}`), `${doc.title.replace(/[^A-Za-z0-9_-]+/g, "_")}.${fmt}`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const field = (label: string, key: "title" | "subject" | "recipient" | "sender" | "date", placeholder = "") => (
    <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label>
      <Input value={doc[key]} placeholder={placeholder} onChange={(e) => patch({ [key]: e.target.value })} data-testid={`pp-${key}`} /></div>
  );

  const steps: { title: string; ask: string; body: React.ReactNode }[] = [
    { title: "Header", ask: "Who is the brief for, and on what?", body: (
      <div className="space-y-3">
        {field("File title", "title")}
        {field("Subject", "subject", "QUARTERLY TRAINING READINESS")}
        {field("For (leader being briefed)", "recipient", "Commanding Officer")}
        {field("From", "sender")}
        <div className="flex items-end gap-2"><div className="flex-1 space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">SSIC (optional)</Label><Input value={doc.ssic} onChange={(e) => patch({ ssic: e.target.value })} data-testid="pp-ssic" /></div><SsicPicker onPick={(c) => patch({ ssic: c })} /></div>
        {field("Date", "date")}
        <Hint>Point papers have no single universal format. This follows common staff practice: a bottom line, then short bullets, on one page. Confirm your command's format.</Hint>
      </div>) },
    { title: "Bottom line", ask: "What is the one sentence the leader must take away?", body: (
      <Area id="pp-bluf" label="Bottom line" value={pp.bottom_line} onChange={(v) => setPp({ bottom_line: v })} rows={2}
        hint="Example: The battalion is on track to complete annual training requirements by 30 Sep; two ranges remain a risk." />) },
    { title: "Talking points", ask: "What will you say? Keep each point short.", body: (
      <div className="space-y-4">
        {pp.points.map((p, i) => (
          <div key={i} className="space-y-2 rounded-lg border p-3" data-testid={`pp-point-${i}`}>
            <div className="flex items-center gap-2"><span className="text-gold">&bull;</span>
              <Input value={p.text} placeholder="Talking point (a fragment is fine)" onChange={(e) => setPt(i, { text: e.target.value })} data-testid={`pp-point-text-${i}`} />
              <Button size="icon-sm" variant="ghost" aria-label="Remove talking point" onClick={() => setPp({ points: pp.points.filter((_, k) => k !== i) })}><Trash2 /></Button></div>
            <div className="pl-5"><Lines id={`pp-sub-${i}`} label="Supporting sub-points" items={p.subs} onChange={(v) => setPt(i, { subs: v })} placeholder="Supporting detail" /></div>
          </div>
        ))}
        <Button size="sm" variant="outline" data-testid="pp-point-add" onClick={() => setPp({ points: [...pp.points, { text: "", subs: [] }] })}><Plus /> Add talking point</Button>
        <Hint>Use only facts you can verify. Two to six points usually fit on one page.</Hint>
      </div>) },
    { title: "Prepared by", ask: "Who prepared the paper?", body: <SignatureSection doc={doc} patch={patch} /> },
    { title: "Checks", ask: "Fix anything the Red Pen flags.", body: <RedPen doc={doc} onChange={setDoc} /> },
    { title: "Export", ask: "Save, export or send to Google Drive.", body: (
      <div className="space-y-4">
        <OnePageNotice pages={pages} />
        <MemberGate feature="Saving and exporting point papers">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="pp-save"><Save /> Save</Button>
              <Button variant="outline" onClick={() => exportAs("docx")} data-testid="pp-export-docx"><Download /> Word (.docx)</Button>
              <Button variant="outline" onClick={() => exportAs("pdf")} data-testid="pp-export-pdf"><Download /> PDF</Button>
            </div>
            <DriveSave save={() => save.mutateAsync()} pages={pages} testid="pp" />
          </div>
        </MemberGate>
      </div>) },
  ];
  const s = steps[step];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_minmax(0,560px)]">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-gold">Staff Officer Center · Point paper</p>
        <ol className="mt-4 flex flex-wrap gap-1" aria-label="Steps">
          {steps.map((x, i) => (
            <li key={x.title}><button onClick={() => setStep(i)} data-testid={`pp-step-${i}`} className={cn("flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors", i === step ? "border-gold text-gold" : i < step ? "text-ok" : "text-muted-foreground")}>
              {i < step ? <Check className="size-3" /> : <span>{i + 1}</span>} {x.title}</button></li>
          ))}
        </ol>
        <div className="mt-6 rounded-xl border bg-card p-6" key={step}>
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="pp-question">{s.ask}</h1>
          <div className="mt-5">{s.body}</div>
        </div>
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)} data-testid="pp-back"><ArrowLeft /> Back</Button>
          {step < steps.length - 1 && <Button onClick={() => setStep(step + 1)} data-testid="pp-next">Next <ArrowRight /></Button>}
        </div>
      </div>
      <div className="hidden lg:block">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Live preview</p>
        <div className="h-[calc(100vh-200px)] overflow-y-auto rounded-xl border bg-surface p-4"><div style={{ zoom: 0.62 }}><DocPreview doc={doc} /></div></div>
      </div>
    </div>
  );
}
