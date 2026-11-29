import { redPenGate } from "@/lib/redpenGate";
import { strip } from "@/pages/Decision";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BookOpen, ClipboardCheck, Layers, Info, ListChecks, Award, Bot, Copy, Download, FileSignature, FileText, Forward, Lightbulb, Loader2, Medal, Search, ScrollText, Sparkles, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/AppShell";
import { apiBlob, apiGet, apiPost, downloadBlob, errorMessage } from "@/lib/api";
import { classifyLocally, editPath, GUIDED_PATH, sensitiveScan, STATUS_LABEL, TYPE_META, type LocalRec } from "@/lib/engine";
import { loadDraft, useAccess, useProfile } from "@/lib/store";
import type { Doc, DocType, KB, Recommendation } from "@/lib/types";

const EXAMPLES = [
  "I need a letter of appreciation for a Marine who volunteered at a community event.",
  "I need to request a school seat change.",
  "I need a memorandum for the record.",
  "I need to appoint a new training representative.",
  "I need to forward a request with my recommendation.",
  "I need to write an LOA.",
];

const ACTIONS: { title: string; code: string; to: string; icon: typeof FileText; id: string }[] = [
  { title: "Create a Naval Letter", code: "SECNAV M-5216.5", to: "/create?type=naval_letter", icon: FileText, id: "naval-letter" },
  { title: "Generate an LOA", code: "Letter of Appreciation", to: "/create?type=loa", icon: Medal, id: "loa" },
  { title: "Build a Memorandum", code: "MFR / From-To", to: "/create?type=memo_mfr", icon: ScrollText, id: "memo" },
  { title: "Create an Endorsement", code: "Forwarding", to: "/create?type=endorsement", icon: Forward, id: "endorsement" },
  { title: "Generate an Appointment Letter", code: "Additional duties", to: "/create?type=appointment", icon: UserCheck, id: "appointment" },
  { title: "Create a Decision Paper", code: "Staff Officer Center", to: "/decision", icon: ClipboardCheck, id: "decision" },
  { title: "Create an Information Paper", code: "Staff Officer Center", to: "/info-paper", icon: Info, id: "info-paper" },
  { title: "Create a Point Paper", code: "Talking points", to: "/point-paper", icon: ListChecks, id: "point-paper" },
  { title: "Write an Award", code: "NAM · NCM · Cert Comm", to: "/awards", icon: Award, id: "awards" },
  { title: "Bulk Letters of Appreciation", code: "CSV to ZIP", to: "/bulk", icon: Layers, id: "bulk" },
  { title: "Upload and Fix a Document", code: "The Red Pen", to: "/inspector", icon: FileSignature, id: "repair" },
  { title: "Ask the AI Adjutant", code: "Gemini 3 Flash", to: "/assistant", icon: Bot, id: "assistant" },
  { title: "Find an SSIC", code: "SECNAV M-5210.2", to: "/library?tab=ssic", icon: Search, id: "ssic" },
  { title: "Search Templates", code: "Template library", to: "/templates", icon: Copy, id: "templates" },
  { title: "View the Correspondence Manual", code: "Reference Library", to: "/library", icon: BookOpen, id: "manual" },
];

export default function Home() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const access = useAccess();
  const profile = useProfile(access.signedIn);
  const [text, setText] = useState("");
  const [local, setLocal] = useState<LocalRec | null>(null);
  const kb = useQuery({ queryKey: ["kb"], queryFn: () => apiGet<KB>("/kb") });
  const docs = useQuery({ queryKey: ["documents"], queryFn: () => apiGet<Doc[]>("/documents"), enabled: access.paid });
  const ai = useMutation({ mutationFn: (t: string) => apiPost<Recommendation>("/ai/recommend", { text: t }), onError: (e) => toast.error(errorMessage(e)) });
  const dup = useMutation({ mutationFn: (id: string) => apiPost<Doc>(`/documents/${id}/duplicate`), onSuccess: () => { qc.invalidateQueries({ queryKey: ["documents"] }); toast.success("Duplicated"); } });
  const draft = loadDraft();
  const tips = kb.data?.tips ?? [];
  const tip = tips.length ? tips[new Date().getDate() % tips.length] : "Cite every reference and enclosure in the body, in the order they are listed.";

  const go = () => {
    if (!text.trim()) return;
    const hits = sensitiveScan(text);
    if (hits.length) { toast.error(`Remove ${hits.join(", ")} before continuing.`); return; }
    const rec = classifyLocally(text);
    setLocal(rec);
    if (access.paid && !rec.ambiguous) ai.mutate(text);
  };
  const start = (type: string, subject?: string) => GUIDED_PATH[type as DocType] ? nav(GUIDED_PATH[type as DocType]!) : nav(`/create?type=${type}&q=${encodeURIComponent(text)}${subject ? `&subject=${encodeURIComponent(subject)}` : ""}`);
  const greeting = profile.data?.greeting || (access.signedIn ? "Welcome back." : "Welcome to The Adjutant.");

  return (
    <div className="space-y-14">
      <section className="relative overflow-hidden rounded-2xl border bg-card px-6 py-10 md:px-12 md:py-14 rise-in">
        <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-gold/10 blur-3xl" />
        <p className="text-xs uppercase tracking-[0.25em] text-gold" data-testid="home-greeting">{greeting}</p>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight md:text-5xl">What military document do you need to create today?</h1>
        <p className="mt-3 text-muted-foreground">Professional military correspondence without the guesswork. <span className="text-foreground/80">Draft. Format. Review. Route.</span></p>
        <div className="mt-8 max-w-3xl">
          <label htmlFor="need" className="text-sm font-medium">Tell us what you need to write.</label>
          <Textarea id="need" data-testid="home-need-input" rows={3} className="mt-2 bg-background/60 text-base" value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLES[0]} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="lg" onClick={go} data-testid="home-create-button" disabled={ai.isPending}>{ai.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Create My Document</Button>
            {EXAMPLES.slice(1, 5).map((e) => <button key={e} onClick={() => setText(e)} className="rounded-full border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-gold/60 hover:text-foreground">{e.replace("I need ", "").replace(/\.$/, "")}</button>)}
          </div>
        </div>
        {local && (
          <div className="mt-6 max-w-3xl rounded-xl border border-gold/30 bg-background/60 p-5 rise-in" data-testid="home-recommendation">
            {local.ambiguous ? (
              <>
                <p className="font-medium">"{local.ambiguous.term}" can mean several things. Which do you need?</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {local.ambiguous.options.map((o) => <Button key={o.label} size="sm" variant="outline" disabled={!o.type} data-testid={`home-disambig-${o.label.replace(/\W+/g, "-").toLowerCase()}`} onClick={() => o.type && start(o.type)}>{o.label}</Button>)}
                </div>
              </>
            ) : ai.data ? (
              <>
                <p className="text-xs uppercase tracking-widest text-gold">AI recommendation</p>
                <p className="mt-1 text-lg font-semibold">{ai.data.label}</p>
                <p className="text-sm text-muted-foreground">{ai.data.reason}</p>
                {ai.data.clarification && <p className="mt-2 text-sm text-warn">{ai.data.clarification}</p>}
                <dl className="mt-3 grid gap-2 text-sm md:grid-cols-2">
                  <div><dt className="text-xs text-muted-foreground">Governing authority</dt><dd>{ai.data.authority}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Complexity</dt><dd>{ai.data.complexity}</dd></div>
                  {ai.data.official_form_note && <div className="md:col-span-2"><dt className="text-xs text-muted-foreground">Official form?</dt><dd>{ai.data.official_form_note}</dd></div>}
                  {ai.data.needed_info.length > 0 && <div className="md:col-span-2"><dt className="text-xs text-muted-foreground">Information you'll need</dt><dd>{ai.data.needed_info.join(" · ")}</dd></div>}
                  {ai.data.alternatives.length > 0 && <div className="md:col-span-2"><dt className="text-xs text-muted-foreground">Alternatives</dt><dd>{ai.data.alternatives.join(", ")}</dd></div>}
                </dl>
                <Button className="mt-4" data-testid="home-start-builder" onClick={() => start(ai.data!.recommended_type, ai.data!.suggested_subject)}>Start guided builder <ArrowRight /></Button>
              </>
            ) : (
              <>
                <p className="text-xs uppercase tracking-widest text-gold">{ai.isPending ? "Asking the AI Adjutant..." : "Suggested document (keyword match)"}</p>
                <p className="mt-1 text-lg font-semibold">{TYPE_META[local.type].label}</p>
                <p className="text-sm text-muted-foreground">{local.reason} Local processing - your text was not sent anywhere.{!access.paid && " Members get AI recommendations."}</p>
                <Button className="mt-4" data-testid="home-start-builder" onClick={() => start(local.type)}>Start guided builder <ArrowRight /></Button>
              </>
            )}
          </div>
        )}
      </section>

      {draft && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5" data-testid="home-continue">
          <div><p className="text-xs uppercase tracking-widest text-muted-foreground">Continue writing</p><p className="font-medium">{draft.title}</p></div>
          <Link to="/editor" className={buttonVariants({ variant: "outline" })}>Open draft <ArrowRight /></Link>
        </section>
      )}

      <section>
        <h2 className="mb-4 text-xl font-semibold">Quick actions</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {ACTIONS.map((a, i) => (
            <Link key={a.id} to={a.to} data-testid={`quick-action-${a.id}`} style={{ animationDelay: `${i * 40}ms` }}
              className={`group rise-in rounded-xl border bg-card p-4 transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-gold/60 ${i < 2 ? "lg:col-span-2 lg:row-span-1" : ""}`}>
              <a.icon className="size-6 text-gold" aria-hidden />
              <p className="mt-3 font-medium leading-snug">{a.title}</p>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{a.code}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="rounded-xl border bg-card p-5" data-testid="home-recent">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">Recent documents</h2><Link to="/documents" className="text-sm text-gold hover:underline">All documents</Link></div>
          {!access.paid && <p className="text-sm text-muted-foreground">Saved documents are available to members. <Link to="/membership" className="text-gold hover:underline">See membership</Link></p>}
          {access.paid && docs.data?.length === 0 && <p className="text-sm text-muted-foreground">No correspondence yet. Your saved drafts will appear here.</p>}
          <ul className="divide-y">
            {(docs.data ?? []).slice(0, 5).map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 py-3" data-testid={`recent-doc-${d.id}`}>
                <div className="mr-auto min-w-0"><p className="truncate font-medium">{d.title}</p><p className="text-xs text-muted-foreground">{TYPE_META[d.doc_type].label} · edited {new Date(d.updated_at).toLocaleDateString()}</p></div>
                <Badge variant="outline">{STATUS_LABEL[d.review_status]}</Badge>
                <Link to={editPath(d)} className={buttonVariants({ size: "sm", variant: "outline" })}>Open</Link>
                <Button size="sm" variant="ghost" onClick={() => dup.mutate(d.id)} aria-label="Duplicate"><Copy /></Button>
                <Button size="sm" variant="ghost" aria-label="Export DOCX" onClick={async () => { try { if (!(await redPenGate(strip(d)))) return; downloadBlob(await apiBlob(`/documents/${d.id}/export/docx`), `${d.title}.docx`); } catch (e) { toast.error(errorMessage(e)); } }}><Download /></Button>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-6">
          <div className="rounded-xl border border-info/30 bg-card p-5" data-testid="home-tip">
            <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-info"><Lightbulb className="size-4" /> Correspondence tip of the day</p>
            <p className="mt-2 text-sm">{tip}</p>
          </div>
          <div className="rounded-xl border bg-card p-5">
            <h2 className="mb-2 text-lg font-semibold">Frequently asked</h2>
            {(kb.data?.faqs ?? []).map((f) => (
              <details key={f.q} className="border-t py-2 text-sm"><summary className="cursor-pointer font-medium">{f.q}</summary><p className="mt-1 text-muted-foreground">{f.a}</p></details>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export function SimplePage({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><PageHeader title={title} />{children}</div>;
}
