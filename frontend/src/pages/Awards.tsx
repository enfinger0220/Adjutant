import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertOctagon, ArrowLeft, ArrowRight, Award, CalendarClock, Check, CheckCircle2, Download, Layers, Medal, Save, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Hint, SignatureSection } from "@/components/DocFields";
import { MemberGate, PageHeader } from "@/components/AppShell";
import { DriveSave } from "@/components/StaffPaper";
import { Area, Lines, strip } from "@/pages/Decision";
import { apiBlob, apiGet, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { composeCitation, editPath, newAward, newDoc, sensitiveScan, STATUS_LABEL } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { AwardCheck, AwardInfo, AwardKind, AwardLimit, Doc, DocumentIn } from "@/lib/types";
import { cn } from "@/lib/utils";

const KINDS: AwardKind[] = ["coc", "mast", "nam", "ncm", "msm"];
const SHORT: Record<AwardKind, string> = { coc: "Cert Comm", mast: "Meritorious Mast", nam: "NAM", ncm: "NCM (NAVCOM)", msm: "MSM" };

function useLimits() {
  return useQuery({ queryKey: ["award-limits"], queryFn: () => apiGet<AwardLimit[]>("/awards/limits"), staleTime: Infinity });
}

/** Live length check from the same server rules that gate export (debounced). */
function useAwardCheck(doc: DocumentIn) {
  const body = JSON.stringify(doc);
  const [key, setKey] = useState(body);
  useEffect(() => { const t = setTimeout(() => setKey(body), 500); return () => clearTimeout(t); }, [body]);
  return useQuery({ queryKey: ["award-check", key], queryFn: () => apiPost<AwardCheck>("/awards/check", JSON.parse(key)), placeholderData: (p) => p });
}

const kindFromParam = (v: string | null): AwardKind => (KINDS.includes(v as AwardKind) ? (v as AwardKind) : "nam");

export function AwardsHub() {
  const access = useAccess();
  const limits = useLimits();
  const docs = useQuery({ queryKey: ["documents"], queryFn: () => apiGet<Doc[]>("/documents"), enabled: access.paid });
  const drafts = (docs.data ?? []).filter((d) => d.doc_type === "award" && !d.archived);
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Awards" title="Write awards that fit the first time" sub="Guided write-ups for common Navy and Marine Corps awards, with the citation length checked against the published limit before you export." />
      <Link to="/awards/tracker" className="flex items-center justify-between gap-4 rounded-xl border border-gold/40 bg-gold/5 p-5 transition-colors hover:border-gold" data-testid="awards-tracker-link">
        <div className="flex items-center gap-3"><CalendarClock className="size-5 text-gold" /><div><p className="font-semibold">Award due dates</p>
          <p className="text-sm text-muted-foreground">Track each Marine's end of tour and see which awards must be submitted soon, with a weekly email reminder.</p></div></div>
        <ArrowRight className="size-4 shrink-0 text-gold" /></Link>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="awards-kinds">
        <Link to="/create?type=loa" className="group rounded-xl border bg-card p-5 transition-colors hover:border-gold/60" data-testid="awards-kind-loa">
          <Medal className="size-5 text-gold" /><p className="mt-3 font-semibold">Letter of Appreciation</p>
          <p className="mt-1 text-sm text-muted-foreground">A naval-letter thank-you for a verified contribution.</p></Link>
        <Link to="/bulk" className="group rounded-xl border bg-card p-5 transition-colors hover:border-gold/60" data-testid="awards-kind-bulk">
          <Layers className="size-5 text-gold" /><p className="mt-3 font-semibold">Bulk Letters of Appreciation</p>
          <p className="mt-1 text-sm text-muted-foreground">Upload a CSV and get one Word LOA per Marine in a ZIP.</p></Link>
        {(limits.data ?? []).map((l) => (
          <Link key={l.kind} to={`/awards/new?kind=${l.kind}`} className="group rounded-xl border bg-card p-5 transition-colors hover:border-gold/60" data-testid={`awards-kind-${l.kind}`}>
            <Award className="size-5 text-gold" /><p className="mt-3 font-semibold">{l.label} <span className="text-xs font-normal text-muted-foreground">· {SHORT[l.kind]}</span></p>
            <p className="mt-1 text-sm text-muted-foreground">{l.rule}</p>
            <p className="mt-2 text-xs text-muted-foreground">{l.source}</p></Link>
        ))}
        {limits.isLoading && [0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-muted" />)}
      </section>
      <section className="rounded-xl border bg-card p-6" data-testid="awards-guidance">
        <h2 className="font-semibold">Before you write</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Use only accomplishments you can verify. Quantify impact (numbers, dollars, hours, readiness).</li>
          <li>Personal decorations (NAM, NCM, MSM) are routed and approved in iAPS. This tool prepares the wording; it does not submit or approve an award.</li>
          <li>Limits shown are published guidance. Your command's awards order may be stricter.</li>
          <li>Never enter SSNs, EDIPIs or other sensitive personal data.</li>
        </ul>
      </section>
      {access.paid && (
        <section className="space-y-3" data-testid="awards-drafts">
          <h2 className="font-semibold">Your award drafts</h2>
          {drafts.length === 0 ? <p className="text-sm text-muted-foreground">No award drafts yet.</p> : (
            <div className="divide-y rounded-xl border bg-card">
              {drafts.map((d) => (
                <Link key={d.id} to={editPath(d)} className="flex items-center justify-between gap-3 p-4 hover:bg-muted/40" data-testid={`awards-draft-${d.id}`}>
                  <div className="min-w-0"><p className="truncate font-medium">{d.title}</p>
                    <p className="text-xs text-muted-foreground">{d.award ? SHORT[d.award.kind] : "Award"} · {STATUS_LABEL[d.review_status]} · edited {new Date(d.updated_at).toLocaleDateString()}</p></div>
                  <ArrowRight className="size-4 text-muted-foreground" /></Link>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function AwardPreview({ doc, limit }: { doc: DocumentIn; limit?: AwardLimit }) {
  const a = doc.award!;
  const who = [a.rank, a.name].filter((x) => x.trim()).join(" ") || "[RANK AND FULL NAME]";
  const text = (a.citation || "[CITATION]").replace(/\s+/g, " ").trim();
  const sig = [(doc.signature.name || "[SIGNER NAME]").toUpperCase(), doc.signature.title].filter(Boolean);
  return (
    <div className="space-y-4" data-testid="award-preview">
      {limit?.soa && (
        <article className="paper" aria-label="Summary of action preview">
          <p className="text-center font-bold">SUMMARY OF ACTION</p>
          <div className="mt-4">{[["Recipient:", who], ["Unit:", a.unit || "[UNIT]"], ["Billet:", a.billet || "[BILLET]"], ["Award:", limit.label], ["Period:", [a.period_from, a.period_to].filter(Boolean).join(" to ") || "[INCLUSIVE DATES]"]].map(([k, v]) => <div key={k}><b>{k}</b> {v}</div>)}</div>
          <ul className="mt-4 space-y-1.5">{(a.accomplishments.filter((x) => x.trim()).length ? a.accomplishments.filter((x) => x.trim()) : ["[ADD VERIFIED ACCOMPLISHMENTS]"]).map((x, i) => <li key={i} className="pl-4 -indent-3">&bull;&nbsp;&nbsp;{x}</li>)}</ul>
          {a.impact.trim() && <p className="mt-2"><b>Impact:</b> {a.impact}</p>}
        </article>
      )}
      <article className={cn("paper", limit?.landscape && "!aspect-[11/8.5]")} style={{ fontFamily: "'Courier New', Courier, monospace" }} aria-label="Citation preview" data-testid="award-preview-citation">
        <p className="text-center font-bold">{limit?.heading}</p>
        <p className="mt-4 text-center font-bold">{limit?.caps ? who.toUpperCase() : who}</p>
        <p className="mt-4">{limit?.caps ? text.toUpperCase() : text}</p>
        <div className="mt-10" style={{ marginLeft: limit?.landscape ? "50%" : "3.25in" }}>{sig.map((l, i) => <div key={i}>{l}</div>)}</div>
      </article>
    </div>
  );
}

export function AwardWriter() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const access = useAccess();
  const limits = useLimits();
  const remote = useQuery({ queryKey: ["doc", id], queryFn: () => apiGet<Doc>(`/documents/${id}`), enabled: !!id && access.paid });
  const [doc, setDoc] = useState<DocumentIn>(() => {
    const k = kindFromParam(params.get("kind"));
    const pre = { rank: params.get("rank") ?? "", name: params.get("name") ?? "", unit: params.get("unit") ?? "", period_to: params.get("to") ?? "" };
    return { ...newDoc("award"), title: `${SHORT[k]} - ${pre.name || "draft"}`, award: { ...newAward(k), ...pre } };
  });
  const [step, setStep] = useState(0);
  useEffect(() => { if (remote.data) setDoc(strip(remote.data)); }, [remote.data]);

  const a = doc.award ?? newAward("nam");
  const limit = limits.data?.find((l) => l.kind === a.kind);
  const setA = (p: Partial<AwardInfo>) => setDoc((d) => ({ ...d, award: { ...a, ...p } }));
  const patch = (p: Partial<DocumentIn>) => setDoc((d) => ({ ...d, ...p }));
  const check = useAwardCheck(doc);
  const fits = !!check.data?.ok && !check.isFetching;

  const save = useMutation({
    mutationFn: async () => {
      const body: DocumentIn = { ...doc, subject: `${limit?.label ?? "Award"} - ${[a.rank, a.name].filter(Boolean).join(" ")}`, review_status: check.data?.ok ? "checks_passed" : "corrections_required" };
      return id ? apiPut<Doc>(`/documents/${id}`, body) : apiPost<Doc>("/documents", body);
    },
    onSuccess: async (d) => {
      qc.invalidateQueries({ queryKey: ["documents"] }); toast.success("Award draft saved");
      const tracked = params.get("tracker");
      if (!id && tracked) { try { await apiPost(`/tracker/${tracked}/link/${d.id}`); qc.invalidateQueries({ queryKey: ["tracker"] }); } catch { /* tracker link is best effort */ } }
      if (!id) nav(`/awards/${d.id}`, { replace: true });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const exportAs = async (fmt: string) => {
    try {
      const d = await save.mutateAsync();
      downloadBlob(await apiBlob(`/documents/${d.id}/export/${fmt}`), `${doc.title.replace(/[^A-Za-z0-9_-]+/g, "_")}.${fmt}`);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const build = () => {
    if (a.citation.trim() && !window.confirm("Replace the current citation with wording built from your entries?")) return;
    setA({ citation: composeCitation(a, doc.service) });
  };

  const field = (label: string, key: keyof Pick<AwardInfo, "rank" | "name" | "unit" | "billet" | "period_from" | "period_to" | "occasion">, placeholder = "") => (
    <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label>
      <Input value={a[key]} placeholder={placeholder} onChange={(e) => setA({ [key]: e.target.value })} data-testid={`aw-${key}`} /></div>
  );
  const limitText = limit ? [limit.chars && `${limit.chars.toLocaleString()} characters`, limit.lines && `${limit.lines} lines`].filter(Boolean).join(" / ") : "";
  const sensitive = sensitiveScan([a.name, a.citation, a.impact, ...a.accomplishments].join(" "));

  const steps: { title: string; ask: string; body: React.ReactNode }[] = [
    { title: "Award", ask: "Which award, and who is it for?", body: (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" data-testid="aw-kind">
          {KINDS.map((k) => (
            <button key={k} onClick={() => setA({ kind: k })} data-testid={`aw-kind-${k}`}
              className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", a.kind === k ? "border-gold bg-gold/10 text-gold" : "hover:border-gold/60")}>{SHORT[k]}</button>
          ))}
        </div>
        {limit && <Hint>{limit.rule} Source: {limit.source}.</Hint>}
        <div className="grid gap-3 sm:grid-cols-2">
          {field("Rank", "rank", "Sgt")}
          {field("Full name", "name", "John A. Doe")}
          <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Pronoun in citation</Label>
            <div className="flex gap-2">{(["he", "she"] as const).map((p) => <Button key={p} size="sm" variant={a.pronoun === p ? "default" : "outline"} onClick={() => setA({ pronoun: p })} data-testid={`aw-pronoun-${p}`}>{p === "he" ? "He / his" : "She / her"}</Button>)}</div></div>
          <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Service</Label>
            <div className="flex gap-2">{(["USMC", "USN"] as const).map((s) => <Button key={s} size="sm" variant={doc.service === s ? "default" : "outline"} onClick={() => patch({ service: s })} data-testid={`aw-service-${s}`}>{s}</Button>)}</div></div>
          {field("Billet", "billet", "Administrative Chief")}
          {field("Unit", "unit", "Headquarters Company, 1st Battalion, 6th Marines")}
          {field("Period from", "period_from", "1 January 2025")}
          {field("Period to", "period_to", "1 December 2025")}
          {field("Occasion (optional)", "occasion", "End of tour, PCS, achievement")}
          <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">File title</Label><Input value={doc.title} onChange={(e) => patch({ title: e.target.value })} data-testid="aw-title" /></div>
        </div>
      </div>) },
    { title: "Accomplishments", ask: "What did they do, and what difference did it make?", body: (
      <div className="space-y-4">
        <Lines id="aw-acc" label={limit?.soa ? "Summary of Action bullets (verified)" : "Accomplishments (verified)"} items={a.accomplishments} onChange={(v) => setA({ accomplishments: v })} placeholder="Action + result, e.g. Processed 400 award recommendations with zero returns" />
        <Area id="aw-impact" label="Overall impact" value={a.impact} onChange={(v) => setA({ impact: v })} rows={2} hint="One or two sentences on the effect on the unit or mission." />
        <Hint>Quantify where you can. Use only facts you can verify; The Adjutant never invents accomplishments.</Hint>
      </div>) },
    { title: "Citation", ask: "Write the citation within the limit.", body: (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={build} data-testid="aw-build-citation"><Wand2 /> Build from my entries</Button>
          <span className={cn("font-mono text-xs", check.data && !check.data.ok ? "text-destructive" : "text-muted-foreground")} data-testid="aw-counter">
            {check.data ? `${check.data.chars.toLocaleString()} chars · ~${check.data.lines} lines` : "..."}{limitText && ` / limit ${limitText}`}</span>
        </div>
        <div className="space-y-1">
          <Area id="aw-citation" label="Citation" value={a.citation} onChange={(v) => setA({ citation: v })} rows={9}
            mode={`Tighten this military award citation${limit?.chars ? ` to under ${limit.chars} characters` : limit?.lines ? ` to under ${limit.lines * 90} characters` : ""}. Keep the opening and closing sentences, every fact, number and name; add nothing; keep it one paragraph.`} />
        </div>
        <Hint>{limit?.caps ? "Exports in ALL CAPS automatically." : "Exports in normal capitalization."} Starter wording follows common practice; confirm phrasing against your command's awards order.</Hint>
      </div>) },
    { title: "Signed by", ask: "Who signs the award?", body: <SignatureSection doc={doc} patch={patch} /> },
    { title: "Review & export", ask: "Check the limits, then save or export.", body: (
      <div className="space-y-4">
        {check.data && (check.data.ok
          ? <div className="flex gap-2 rounded-lg border border-ok/50 bg-ok/10 p-4 text-sm" data-testid="aw-fits"><CheckCircle2 className="size-4 shrink-0 text-ok" /> Citation{limit?.soa ? " and Summary of Action fit" : " fits"} the published limits.</div>
          : <div className="space-y-1 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm" data-testid="aw-blocked" role="alert">
              <p className="flex items-center gap-2 font-medium"><AlertOctagon className="size-4 text-destructive" /> Export is blocked until it fits</p>
              {check.data.problems.map((p) => <p key={p} className="text-muted-foreground">{p}</p>)}</div>)}
        {sensitive.length > 0 && <p className="text-sm text-destructive" data-testid="aw-sensitive">Remove possible sensitive information: {sensitive.join(", ")}</p>}
        <MemberGate feature="Saving and exporting awards">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="aw-save"><Save /> Save draft</Button>
              <Button variant="outline" disabled={!fits} onClick={() => exportAs("docx")} data-testid="aw-export-docx"><Download /> Word (.docx)</Button>
              <Button variant="outline" disabled={!fits} onClick={() => exportAs("pdf")} data-testid="aw-export-pdf"><Download /> PDF</Button>
            </div>
            {fits ? <DriveSave save={() => save.mutateAsync()} testid="aw" /> : <p className="text-xs text-muted-foreground">You can save a draft any time; export unlocks once the award fits.</p>}
          </div>
        </MemberGate>
      </div>) },
  ];
  const s = steps[step];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_minmax(0,560px)]">
      <div>
        <Link to="/awards" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")} data-testid="aw-back-to-hub"><ArrowLeft /> Awards</Link>
        <p className="mt-2 text-xs uppercase tracking-[0.2em] text-gold">Awards · {limit?.label ?? SHORT[a.kind]}</p>
        <ol className="mt-4 flex flex-wrap gap-1" aria-label="Steps">
          {steps.map((x, i) => (
            <li key={x.title}><button onClick={() => setStep(i)} data-testid={`aw-step-${i}`} className={cn("flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors", i === step ? "border-gold text-gold" : i < step ? "text-ok" : "text-muted-foreground")}>
              {i < step ? <Check className="size-3" /> : <span>{i + 1}</span>} {x.title}</button></li>
          ))}
        </ol>
        <div className="mt-6 rounded-xl border bg-card p-6" key={step}>
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="aw-question">{s.ask}</h1>
          <div className="mt-5">{s.body}</div>
        </div>
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)} data-testid="aw-back"><ArrowLeft /> Back</Button>
          {step < steps.length - 1 && <Button onClick={() => setStep(step + 1)} data-testid="aw-next">Next <ArrowRight /></Button>}
        </div>
      </div>
      <div className="hidden lg:block">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Live preview</p>
        <div className="h-[calc(100vh-200px)] overflow-y-auto rounded-xl border bg-surface p-4"><div style={{ zoom: 0.62 }}><AwardPreview doc={doc} limit={limit} /></div></div>
      </div>
    </div>
  );
}
