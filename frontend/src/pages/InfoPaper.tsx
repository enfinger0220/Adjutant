import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Download, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import DocPreview from "@/components/DocPreview";
import { Hint, SignatureSection, SsicPicker } from "@/components/DocFields";
import { RedPen } from "@/components/Panels";
import { MemberGate } from "@/components/AppShell";
import { Area, Lines, strip } from "@/pages/Decision";
import { confirmLength, DriveSave, OnePageNotice, usePageCount } from "@/components/StaffPaper";
import { apiBlob, apiGet, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { composeInfo, inspect, newDoc, newInfo, statusFromInspection } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { Doc, DocumentIn, InfoPaper } from "@/lib/types";
import { cn } from "@/lib/utils";

const fresh = (): DocumentIn => {
  const d = { ...newDoc("info_paper"), title: "Information Paper - draft" };
  return { ...d, paragraphs: composeInfo(d.info!) };
};

export default function InfoPaperPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const access = useAccess();
  const remote = useQuery({ queryKey: ["doc", id], queryFn: () => apiGet<Doc>(`/documents/${id}`), enabled: !!id && access.paid });
  const [doc, setDoc] = useState<DocumentIn>(fresh);
  const [step, setStep] = useState(0);
  useEffect(() => { if (remote.data) setDoc(strip(remote.data)); }, [remote.data]);

  const ip = doc.info ?? newInfo();
  const setIp = (p: Partial<InfoPaper>) => { const next = { ...ip, ...p }; setDoc((d) => ({ ...d, info: next, paragraphs: composeInfo(next) })); };
  const patch = (p: Partial<DocumentIn>) => setDoc((d) => ({ ...d, ...p }));
  const report = inspect(doc);
  const pages = usePageCount(doc, step === 6).data?.pages;

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...doc, paragraphs: composeInfo(ip), review_status: statusFromInspection(report) };
      return id ? apiPut<Doc>(`/documents/${id}`, body) : apiPost<Doc>("/documents", body);
    },
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: ["documents"] }); toast.success("Information paper saved"); if (!id) nav(`/info-paper/${d.id}`, { replace: true }); },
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
      <Input value={doc[key]} placeholder={placeholder} onChange={(e) => patch({ [key]: e.target.value })} data-testid={`ip-${key}`} /></div>
  );

  const steps: { title: string; ask: string; body: React.ReactNode }[] = [
    { title: "Header", ask: "Who are you briefing, and on what?", body: (
      <div className="space-y-3">
        {field("File title", "title")}
        {field("Subject", "subject", "STATUS OF BARRACKS RENOVATION PROJECT")}
        {field("For (leader being informed)", "recipient", "Commanding Officer")}
        {field("From", "sender")}
        <div className="flex items-end gap-2"><div className="flex-1 space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">SSIC (optional)</Label><Input value={doc.ssic} onChange={(e) => patch({ ssic: e.target.value })} data-testid="ip-ssic" /></div><SsicPicker onPick={(c) => patch({ ssic: c })} /></div>
        {field("Date", "date")}
        <Hint>There is no single universal information paper format. This structure follows common staff practice. Confirm your command's required format and page limit, which is often one page.</Hint>
      </div>) },
    { title: "Purpose", ask: "In one sentence, what is the leader being informed about?", body: (
      <Area id="ip-purpose" label="Purpose" value={ip.purpose} onChange={(v) => setIp({ purpose: v })} rows={2}
        hint="Example: To inform the Commanding Officer of the status of the barracks renovation project. No decision is requested." />) },
    { title: "Key points", ask: "What must the leader know if they read nothing else?", body: (
      <div className="space-y-3">
        <Lines id="ip-point" label="Key points (verified facts)" items={ip.key_points} onChange={(v) => setIp({ key_points: v })} placeholder="A key fact or status" />
        <Hint>Aim for two to five short points. Use only facts you can verify.</Hint>
      </div>) },
    { title: "Discussion", ask: "What background or detail supports the key points?", body: (
      <Area id="ip-discussion" label="Discussion" value={ip.discussion} onChange={(v) => setIp({ discussion: v })} rows={6} />) },
    { title: "Way ahead", ask: "What happens next, and when?", body: (
      <div className="space-y-3">
        <Area id="ip-way-ahead" label="Way ahead" value={ip.way_ahead} onChange={(v) => setIp({ way_ahead: v })} rows={3} hint="Next steps, milestones and who owns them. No decision is requested in an information paper." />
        <Hint>Need the leader to choose something? <button className="underline text-gold" onClick={() => nav("/decision")} data-testid="ip-to-decision">Use the Decision Paper builder instead.</button></Hint>
      </div>) },
    { title: "Prepared by", ask: "Who prepared the paper?", body: <SignatureSection doc={doc} patch={patch} /> },
    { title: "Review & export", ask: "Review the checks, then save or export.", body: (
      <div className="space-y-4">
        <OnePageNotice pages={pages} />
        <RedPen doc={doc} onChange={setDoc} />
        <MemberGate feature="Saving and exporting information papers">
          <div className="space-y-3"><div className="flex flex-wrap gap-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="ip-save"><Save /> Save</Button>
            <Button variant="outline" onClick={() => exportAs("docx")} data-testid="ip-export-docx"><Download /> Word (.docx)</Button>
            <Button variant="outline" onClick={() => exportAs("pdf")} data-testid="ip-export-pdf"><Download /> PDF</Button>
          </div>
          <DriveSave save={() => save.mutateAsync()} pages={pages} testid="ip" /></div>
        </MemberGate>
      </div>) },
  ];
  const s = steps[step];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_minmax(0,560px)]">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-gold">Staff Officer Center · Information paper</p>
        <ol className="mt-4 flex flex-wrap gap-1" aria-label="Steps">
          {steps.map((x, i) => (
            <li key={x.title}><button onClick={() => setStep(i)} data-testid={`ip-step-${i}`} className={cn("flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors", i === step ? "border-gold text-gold" : i < step ? "text-ok" : "text-muted-foreground")}>
              {i < step ? <Check className="size-3" /> : <span>{i + 1}</span>} {x.title}</button></li>
          ))}
        </ol>
        <div className="mt-6 rounded-xl border bg-card p-6" key={step}>
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="ip-question">{s.ask}</h1>
          <div className="mt-5">{s.body}</div>
        </div>
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)} data-testid="ip-back"><ArrowLeft /> Back</Button>
          {step < steps.length - 1 && <Button onClick={() => setStep(step + 1)} data-testid="ip-next">Next <ArrowRight /></Button>}
        </div>
      </div>
      <div className="hidden lg:block">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Live preview</p>
        <div className="h-[calc(100vh-200px)] overflow-y-auto rounded-xl border bg-surface p-4"><div style={{ zoom: 0.62 }}><DocPreview doc={doc} /></div></div>
      </div>
    </div>
  );
}
