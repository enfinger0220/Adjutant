import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ExternalLink, ShieldAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@clerk/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MemberGate, PageHeader } from "@/components/AppShell";
import DocPreview from "@/components/DocPreview";
import { Chat, RedPen } from "@/components/Panels";
import { apiGet, apiPost, apiUpload, errorMessage } from "@/lib/api";
import { parseText, sensitiveScan } from "@/lib/engine";
import { saveDraft, useAccess } from "@/lib/store";
import type { DocumentIn, KB, ParsedText, SsicOut } from "@/lib/types";

const SAMPLE = `UNITED STATES MARINE CORPS
TRAINING COMPANY (FICTIONAL EXAMPLE)

1500
S-3
5 January 2026

From: Lance Corporal A. Example
To: Commanding Officer, Training Company
Via: Platoon Commander

Subj: request for change of school date.

Ref: (a) MCO 1500.52D

1. I request that my school seat be moved from January to March.
  a. The current date conflicts with a previously scheduled commitment.
2. Per reference (b), this request is submitted through my chain of command.

A. EXAMPLE`;

export function Assistant() {
  const kb = useQuery({ queryKey: ["kb"], queryFn: () => apiGet<KB>("/kb") });
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <div>
        <PageHeader eyebrow="Ask the Adjutant" title="Your correspondence subject matter expert" sub="Answers follow a fixed structure: bottom line, applicable standard, example, official reference, exceptions and policy status. Citations must be verified against the official publication." />
        <MemberGate feature="Ask the Adjutant">
          <div className="rounded-xl border bg-card p-4">
            <Chat suggestions={["How should the second page of a naval letter be formatted?", "When can someone sign by direction?", "What is the difference between an MOA and an MOU?", "How do multiple endorsements work?", "When should I use a memorandum for the record?"]} />
          </div>
        </MemberGate>
      </div>
      <aside className="space-y-3">
        <h2 className="text-sm uppercase tracking-widest text-muted-foreground">Acronyms with several meanings</h2>
        {(kb.data?.glossary ?? []).slice(0, 8).map((g) => (
          <div key={g.term} className="rounded-lg border bg-card p-3 text-sm"><span className="font-mono text-gold">{g.term}</span><p className="text-muted-foreground">{g.meanings.join(" · ")}</p></div>
        ))}
      </aside>
    </div>
  );
}

export function Inspector() {
  const nav = useNavigate();
  const access = useAccess();
  const [text, setText] = useState("");
  const [doc, setDoc] = useState<DocumentIn | null>(null);
  const [ack, setAck] = useState(false);
  const run = (t: string) => {
    const hits = sensitiveScan(t);
    if (hits.length) { toast.error(`Possible sensitive information (${hits.join(", ")}). Remove it - use an approved government system.`); return; }
    setDoc(parseText(t));
  };
  const upload = async (f: File) => {
    if (!ack) { toast.error("Confirm the document contains no sensitive information first."); return; }
    if (f.name.toLowerCase().endsWith(".txt")) { const t = await f.text(); setText(t); run(t); return; }
    if (!access.paid) { toast.error("DOCX upload is for members. Paste the text instead."); return; }
    const fd = new FormData(); fd.append("file", f);
    try { const r = await apiUpload<ParsedText>("/documents/parse", fd); setText(r.text); run(r.text); } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div>
      <PageHeader eyebrow="The Red Pen" title="Formatting inspector" sub="Paste or upload a permitted, non-sensitive draft. The inspector runs locally in your browser and never overwrites your original." />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/5 p-3 text-xs"><ShieldAlert className="size-4 shrink-0 text-warn" /> Do not upload classified information, CUI, SSNs, EDIPIs, medical or personnel records. Automated checks cannot detect every kind of sensitive information.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="inspector-ack" /> This document contains no sensitive or restricted information.</label>
          <Textarea rows={16} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a naval letter here..." data-testid="inspector-text" />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => (ack ? run(text) : toast.error("Confirm the document contains no sensitive information first."))} disabled={!text.trim()} data-testid="inspector-run">Inspect</Button>
            <Button variant="outline" onClick={() => { setText(SAMPLE); setAck(true); run(SAMPLE); }} data-testid="inspector-sample">Try a training example</Button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-accent"><Upload className="size-4" /> Upload .txt / .docx
              <input type="file" accept=".txt,.docx" className="hidden" data-testid="inspector-upload" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
          </div>
        </div>
        <div>
          {doc ? (
            <div className="space-y-4">
              <div className="rounded-xl border bg-card p-4"><RedPen doc={doc} onChange={setDoc} /></div>
              <Button className="w-full" data-testid="inspector-open-editor" onClick={() => { saveDraft(doc); nav("/editor"); }}>Open corrected copy in editor</Button>
              <p className="text-xs text-muted-foreground">Original text above stays untouched. Corrections apply to a copy.</p>
              <div className="h-[520px] overflow-hidden rounded-xl border bg-surface p-3"><div style={{ zoom: 0.55 }}><DocPreview doc={doc} /></div></div>
            </div>
          ) : <div className="grid h-full min-h-60 place-items-center rounded-xl border border-dashed text-sm text-muted-foreground">Findings appear here.</div>}
        </div>
      </div>
    </div>
  );
}

function SsicFinder() {
  const [q, setQ] = useState("");
  const res = useQuery({ queryKey: ["ssic", q], queryFn: () => apiGet<SsicOut[]>(`/ssic?q=${encodeURIComponent(q)}`) });
  return (
    <div className="space-y-3">
      <Input className="max-w-md" placeholder="Search in plain language: awards, school, travel, ceremony..." value={q} onChange={(e) => setQ(e.target.value)} data-testid="library-ssic-search" />
      <p className="text-xs text-warn">Seed directory ({res.data?.length ?? 0} entries). Not the complete SECNAV M-5210.2 - verify every code against the official manual.</p>
      <Table><TableHeader><TableRow><TableHead>SSIC</TableHead><TableHead>Title</TableHead><TableHead>Series</TableHead><TableHead>Why</TableHead></TableRow></TableHeader>
        <TableBody>{(res.data ?? []).map((s) => (
          <TableRow key={s.code} data-testid={`library-ssic-${s.code}`}><TableCell className="font-mono text-gold">{s.code}</TableCell><TableCell>{s.title}</TableCell><TableCell className="text-muted-foreground">{s.series}</TableCell><TableCell className="text-xs text-muted-foreground">{s.reason}</TableCell></TableRow>
        ))}</TableBody></Table>
    </div>
  );
}

function CorrectionForm() {
  const { isSignedIn } = useAuth();
  const [topic, setTopic] = useState(""); const [detail, setDetail] = useState(""); const [source, setSource] = useState("");
  const m = useMutation({ mutationFn: () => apiPost("/corrections", { topic, detail, source }), onSuccess: () => { toast.success("Thank you - a reviewer will look at it."); setTopic(""); setDetail(""); setSource(""); }, onError: (e) => toast.error(errorMessage(e)) });
  if (!isSignedIn) return <p className="text-sm text-muted-foreground">Sign in to submit a correction.</p>;
  return (
    <div className="max-w-xl space-y-2" id="correction">
      <Input placeholder="Rule, template or SSIC" value={topic} onChange={(e) => setTopic(e.target.value)} data-testid="correction-topic" />
      <Textarea placeholder="What is inaccurate?" value={detail} onChange={(e) => setDetail(e.target.value)} data-testid="correction-detail" />
      <Input placeholder="Official source (publication, paragraph, link)" value={source} onChange={(e) => setSource(e.target.value)} />
      <Button disabled={!topic || !detail || m.isPending} onClick={() => m.mutate()} data-testid="correction-submit">Submit correction</Button>
    </div>
  );
}

export function Library() {
  const [params] = useSearchParams();
  const kb = useQuery({ queryKey: ["kb"], queryFn: () => apiGet<KB>("/kb") });
  return (
    <div>
      <PageHeader eyebrow={`Knowledge base ${kb.data?.version ?? ""}`} title="Reference library" sub="Official publications are linked at their source. Explanations here are educational and separate from official text." />
      <Tabs defaultValue={params.get("tab") ?? "pubs"}>
        <TabsList><TabsTrigger value="pubs" data-testid="library-tab-pubs">Publications</TabsTrigger><TabsTrigger value="rules" data-testid="library-tab-rules">Formatting rules</TabsTrigger><TabsTrigger value="ssic" data-testid="library-tab-ssic">SSIC finder</TabsTrigger><TabsTrigger value="glossary">Glossary</TabsTrigger><TabsTrigger value="correct">Submit a correction</TabsTrigger></TabsList>
        <TabsContent value="pubs" className="grid gap-3 pt-4 md:grid-cols-2">
          {(kb.data?.publications ?? []).map((p) => (
            <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="group rounded-xl border bg-card p-4 transition-colors hover:border-gold/60" data-testid={`pub-${p.id}`}>
              <div className="flex items-start justify-between gap-2"><span className="font-mono text-sm text-gold">{p.number}</span><ExternalLink className="size-4 text-muted-foreground" /></div>
              <p className="mt-1 font-medium">{p.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{p.service} · {p.role} · {p.status}</p>
            </a>
          ))}
        </TabsContent>
        <TabsContent value="rules" className="pt-4">
          <p className="mb-3 text-xs text-muted-foreground">Rules implemented by the formatting engine. Citations are chapter-level until a qualified reviewer verifies the paragraph.</p>
          <Table><TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Element</TableHead><TableHead>Requirement</TableHead><TableHead>Source</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{(kb.data?.rules ?? []).map((r) => (
              <TableRow key={r.id} data-testid={`rule-${r.id}`}><TableCell className="font-mono text-xs">{r.id}</TableCell><TableCell>{r.element}</TableCell><TableCell className="max-w-sm whitespace-normal text-sm">{r.requirement}</TableCell><TableCell className="text-xs">{r.source}</TableCell><TableCell>{r.kind}</TableCell>
                <TableCell><Badge variant="outline" className={r.status === "approved" ? "text-ok" : "text-warn"}>{r.status.replace("_", " ")}</Badge></TableCell></TableRow>
            ))}</TableBody></Table>
        </TabsContent>
        <TabsContent value="ssic" className="pt-4"><SsicFinder /></TabsContent>
        <TabsContent value="glossary" className="grid gap-2 pt-4 md:grid-cols-2">
          {(kb.data?.glossary ?? []).map((g) => <div key={g.term} className="rounded-lg border bg-card p-3 text-sm"><span className="font-mono text-gold">{g.term}</span><p className="text-muted-foreground">{g.meanings.join(" · ")}</p></div>)}
        </TabsContent>
        <TabsContent value="correct" className="pt-4"><MemberGate feature="Corrections"><CorrectionForm /></MemberGate></TabsContent>
      </Tabs>
    </div>
  );
}
