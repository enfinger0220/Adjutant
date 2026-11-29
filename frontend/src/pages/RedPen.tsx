import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, BookOpen, CheckCircle2, Download, FileText, Info, Loader2, ShieldAlert, Upload, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MemberGate, PageHeader } from "@/components/AppShell";
import { apiGet, apiPost, apiUpload, downloadBlob, errorMessage, rawFetch } from "@/lib/api";
import { editPath, parseText, sensitiveScan, TYPE_META } from "@/lib/engine";
import { saveDraft, useAccess } from "@/lib/store";
import type { Doc, RedPenFinding, RedPenReport } from "@/lib/types";
import { strip } from "@/pages/Decision";
import { cn } from "@/lib/utils";

const SEV = {
  error: { icon: AlertCircle, label: "Must fix", cls: "border-destructive/40 bg-destructive/5", text: "text-destructive" },
  warning: { icon: AlertTriangle, label: "Should fix", cls: "border-warn/40 bg-warn/5", text: "text-warn" },
  info: { icon: Info, label: "Note", cls: "border-border bg-muted/30", text: "text-muted-foreground" },
} as const;
const LETTERS = ["naval_letter", "memo_mfr", "memo_from_to", "endorsement", "loa", "appointment"];
const SAMPLE = `UNITED STATES MARINE CORPS
TRAINING COMPANY (FICTIONAL EXAMPLE)

1500
S-3
05 January 2026

From: Lance Corporal A. Example

To: Commanding Officer, Training Company
Via: Platoon Commander

Subj: request for change of school date.

Ref: (a) MCO 1500.52D

1. I request that my school seat be moved from January to March.
  a. The current date conflicts with a previously scheduled commitment.
2. This request is submitted through my chain of command.

Very respectfully,
LCpl A. Example`;

function Score({ r }: { r: RedPenReport }) {
  const s = r.summary;
  const clean = s.errors === 0 && s.warnings === 0;
  return (
    <div className="flex flex-wrap items-center gap-5 rounded-xl border bg-card p-5" data-testid="redpen-summary">
      <div className={cn("grid size-20 place-items-center rounded-full border-4 text-2xl font-semibold tabular-nums", clean ? "border-ok text-ok" : s.errors ? "border-destructive text-destructive" : "border-warn text-warn")} data-testid="redpen-score">{s.score}</div>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">{clean ? "Meets every implemented check" : `${s.errors} must fix · ${s.warnings} should fix · ${s.info} notes`}</p>
        <p className="text-xs text-muted-foreground">{s.checks_run} checks against {r.manual.title}, {r.manual.edition}.{!r.layout_checked && " Pasted text has no page layout, so margins, fonts and positions were not checked. Upload the Word file to check those."}</p>
        <p className="text-xs text-muted-foreground">{r.marine_supplement_loaded ? "Marine Corps supplement applied." : "Marine Corps supplement (MCO 5216.20B) not yet loaded: only SECNAV M-5216.5 rules are applied."}</p>
      </div>
    </div>
  );
}

function FindingCard({ f, active, onClick }: { f: RedPenFinding; active: boolean; onClick: () => void }) {
  const S = SEV[f.severity];
  return (
    <li>
      <button onClick={onClick} className={cn("w-full rounded-md border p-3 text-left text-sm transition-colors", S.cls, active && "ring-2 ring-gold")} data-testid={`redpen-finding-${f.id}`}>
        <div className="flex items-start gap-2"><S.icon className={cn("mt-0.5 size-4 shrink-0", S.text)} aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{f.title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{f.detail}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs"><span className="font-mono text-gold">{f.cite}</span>{f.fixable && <Badge variant="outline" className="text-ok">Auto-fix</Badge>}</p>
          </div></div>
      </button>
    </li>
  );
}

/** Report: findings on the left, the document's own lines on the right with flagged lines marked. */
export function RedPenReportView({ r }: { r: RedPenReport }) {
  const [active, setActive] = useState<string | null>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const flagged = useMemo(() => {
    const m: Record<number, RedPenFinding["severity"]> = {};
    for (const f of r.findings) if (f.paragraph != null && (m[f.paragraph] !== "error")) m[f.paragraph] = f.severity === "error" ? "error" : (m[f.paragraph] ?? f.severity);
    return m;
  }, [r]);
  const activeP = r.findings.find((f) => f.id === active)?.paragraph;
  const order = { error: 0, warning: 1, info: 2 };
  return (
    <div className="space-y-4">
      <Score r={r} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ul className="max-h-[640px] space-y-2 overflow-y-auto pr-1" data-testid="redpen-findings">
          {r.findings.length === 0 && <li className="flex items-center gap-2 rounded-md border border-ok/40 bg-ok/5 p-3 text-sm text-ok" data-testid="redpen-clean"><CheckCircle2 className="size-4" /> No findings. Every implemented check passed.</li>}
          {[...r.findings].sort((a, b) => order[a.severity] - order[b.severity]).map((f) => (
            <FindingCard key={f.id} f={f} active={active === f.id} onClick={() => { setActive(f.id); if (f.paragraph != null) lineRefs.current[f.paragraph]?.scrollIntoView({ block: "center", behavior: "smooth" }); }} />
          ))}
        </ul>
        <div className="max-h-[640px] overflow-y-auto rounded-xl border bg-white p-6 font-serif text-[13px] leading-snug text-neutral-900" data-testid="redpen-document">
          {r.paragraphs.map((p) => (
            <div key={p.i} ref={(el) => { lineRefs.current[p.i] = el; }} data-testid={`redpen-line-${p.i}`}
              style={{ paddingLeft: `calc(0.5rem + ${(p.start / 6.5) * 100}%)`, textAlign: p.align === "justify" ? "justify" : (p.align as "left" | "center" | "right") }}
              className={cn("min-h-[1.2em] whitespace-pre-wrap border-l-2 transition-colors", flagged[p.i] === "error" ? "border-red-600" : flagged[p.i] === "warning" ? "border-amber-500" : flagged[p.i] ? "border-neutral-300" : "border-transparent", activeP === p.i && "bg-amber-100")}>
              {p.text.replace(/\t/g, "    ")}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Ack({ ack, setAck }: { ack: boolean; setAck: (v: boolean) => void }) {
  return (
    <div className="space-y-2">
      <p className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/5 p-3 text-xs"><ShieldAlert className="size-4 shrink-0 text-warn" /> Do not upload classified information, CUI, SSNs, EDIPIs, medical or personnel records. Files are checked in memory and never stored.</p>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={ack} onCheckedChange={(c) => setAck(!!c)} data-testid="redpen-ack" /> This document contains no sensitive or restricted information.</label>
    </div>
  );
}

function WordTab() {
  const [ack, setAck] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: (f: File) => { const fd = new FormData(); fd.append("file", f); return apiUpload<RedPenReport>("/redpen/docx", fd); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const pick = (f?: File) => {
    if (!f) return;
    if (!ack) return toast.error("Confirm the document contains no sensitive information first.");
    if (!f.name.toLowerCase().endsWith(".docx")) return toast.error("Upload a Word .docx file. For an older .doc, open it in Word and Save As .docx.");
    setFile(f); check.mutate(f);
  };
  const download = async (mode: "comments" | "fix") => {
    if (!file) return;
    setBusy(mode);
    try {
      const fd = new FormData(); fd.append("file", file);
      const res = await rawFetch("POST", `/redpen/docx/markup?mode=${mode}`, { form: fd });
      downloadBlob(await res.blob(), `${file.name.replace(/\.docx$/i, "")}_${mode === "fix" ? "corrected" : "red-pen"}.docx`);
      toast.success(mode === "fix" ? "Corrected copy downloaded. Remaining findings are Word comments." : "Marked-up copy downloaded. Open it in Word to see the comments.");
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  const r = check.data;
  const fixable = r?.findings.filter((f) => f.fixable).length ?? 0;
  return (
    <div className="space-y-5">
      <Ack ack={ack} setAck={setAck} />
      <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-10 text-center transition-colors hover:border-gold/60", !ack && "opacity-60")} data-testid="redpen-drop"
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}>
        {check.isPending ? <Loader2 className="size-6 animate-spin text-gold" /> : <Upload className="size-6 text-gold" />}
        <span className="font-medium">{file ? file.name : "Drop a Word .docx here or choose a file"}</span>
        <span className="text-xs text-muted-foreground">The Red Pen reads the real file: margins, fonts, indents, spacing and positions, up to 5 MB.</span>
        <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" data-testid="redpen-upload" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {r && (
        <>
          <MemberGate feature="Downloading marked-up and corrected Word files">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4" data-testid="redpen-downloads">
              <Button disabled={!!busy} onClick={() => download("comments")} data-testid="redpen-download-comments">{busy === "comments" ? <Loader2 className="animate-spin" /> : <Download />} Word file with Red Pen comments</Button>
              <Button variant="outline" disabled={!!busy || fixable === 0} onClick={() => download("fix")} data-testid="redpen-download-fixed">{busy === "fix" ? <Loader2 className="animate-spin" /> : <Wand2 />} Corrected Word file ({fixable} auto-fix{fixable === 1 ? "" : "es"})</Button>
              <p className="w-full text-xs text-muted-foreground">Both downloads are your own file with only the flagged items changed or commented. Styles, headers, tables and images are kept exactly as they were.</p>
            </div>
          </MemberGate>
          <RedPenReportView r={r} />
        </>
      )}
    </div>
  );
}

function PasteTab() {
  const nav = useNavigate();
  const [ack, setAck] = useState(false);
  const [text, setText] = useState("");
  const check = useMutation({ mutationFn: (t: string) => apiPost<RedPenReport>("/redpen/text", { text: t }), onError: (e) => toast.error(errorMessage(e)) });
  const run = (t: string) => {
    const hits = sensitiveScan(t);
    if (hits.length) return toast.error(`Possible sensitive information (${hits.join(", ")}). Remove it first.`);
    check.mutate(t);
  };
  return (
    <div className="space-y-5">
      <Ack ack={ack} setAck={setAck} />
      <Textarea rows={14} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a letter here, keeping its blank lines..." data-testid="redpen-text" />
      <div className="flex flex-wrap gap-2">
        <Button disabled={!text.trim() || check.isPending} onClick={() => (ack ? run(text) : toast.error("Confirm the document contains no sensitive information first."))} data-testid="redpen-run-text">{check.isPending && <Loader2 className="animate-spin" />} Check text</Button>
        <Button variant="outline" onClick={() => { setText(SAMPLE); setAck(true); run(SAMPLE); }} data-testid="redpen-sample">Try a training example</Button>
        {check.data && <Button variant="ghost" onClick={() => { saveDraft(parseText(text)); nav("/editor"); }} data-testid="redpen-open-editor"><FileText /> Rebuild it in the editor</Button>}
      </div>
      {check.data && <RedPenReportView r={check.data} />}
    </div>
  );
}

function DocsTab() {
  const access = useAccess();
  const docs = useQuery({ queryKey: ["documents"], queryFn: () => apiGet<Doc[]>("/documents"), enabled: access.paid });
  const check = useMutation({ mutationFn: (d: Doc) => apiPost<RedPenReport>("/redpen/document", strip(d)), onError: (e) => toast.error(errorMessage(e)) });
  const [picked, setPicked] = useState<Doc | null>(null);
  const letters = (docs.data ?? []).filter((d) => LETTERS.includes(d.doc_type) && !d.archived);
  return (
    <MemberGate feature="Checking saved documents">
      <div className="space-y-5">
        <p className="text-sm text-muted-foreground">Checks the exact Word file the document exports to.</p>
        {letters.length === 0 ? <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">No saved letters or memorandums yet. <Link to="/create" className="text-gold underline">Create one</Link>.</p> : (
          <div className="flex flex-wrap gap-2" data-testid="redpen-doc-list">
            {letters.map((d) => <Button key={d.id} size="sm" variant={picked?.id === d.id ? "default" : "outline"} onClick={() => { setPicked(d); check.mutate(d); }} data-testid={`redpen-doc-${d.id}`}>{d.title} <span className="text-xs opacity-70">· {TYPE_META[d.doc_type].short}</span></Button>)}
          </div>
        )}
        {check.isPending && <div className="h-40 animate-pulse rounded-xl bg-muted" />}
        {check.data && picked && (
          <>
            <Link to={editPath(picked)} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="redpen-doc-open">Open in editor to fix</Link>
            <RedPenReportView r={check.data} />
          </>
        )}
      </div>
    </MemberGate>
  );
}

export default function RedPenPage() {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="The Red Pen" title="Check correspondence against the manual"
        sub="Every finding cites the SECNAV M-5216.5 paragraph and page it enforces. Upload the Word file for a full layout check, then download it with comments or with safe corrections applied." />
      <a href="https://www.secnav.navy.mil/doni/SECNAV%20Manuals1/5216.5%20%20CH-1.pdf" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-gold underline" data-testid="redpen-manual-link"><BookOpen className="size-3.5" /> SECNAV M-5216.5 (June 2015, CH-1), official copy</a>
      <Tabs defaultValue="word">
        <TabsList><TabsTrigger value="word" data-testid="redpen-tab-word">Word file</TabsTrigger><TabsTrigger value="paste" data-testid="redpen-tab-paste">Paste text</TabsTrigger><TabsTrigger value="docs" data-testid="redpen-tab-docs">My documents</TabsTrigger></TabsList>
        <TabsContent value="word" className="mt-5"><WordTab /></TabsContent>
        <TabsContent value="paste" className="mt-5"><PasteTab /></TabsContent>
        <TabsContent value="docs" className="mt-5"><DocsTab /></TabsContent>
      </Tabs>
    </div>
  );
}
