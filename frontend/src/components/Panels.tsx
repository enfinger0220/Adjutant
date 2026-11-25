import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, Send, Wand2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiPost, errorMessage, rawFetch } from "@/lib/api";
import { applyAllFormatting, inspect, sensitiveScan, type Inspection, type Issue } from "@/lib/engine";
import type { DocumentIn, RewriteOut } from "@/lib/types";
import { cn } from "@/lib/utils";

const SEV = {
  error: { icon: XCircle, cls: "text-err border-err/40 bg-err/5", label: "Error" },
  warning: { icon: AlertTriangle, cls: "text-warn border-warn/40 bg-warn/5", label: "Review" },
  info: { icon: Info, cls: "text-info border-info/40 bg-info/5", label: "Guidance" },
} as const;

export function Readiness({ r }: { r: Inspection }) {
  return (
    <div className="space-y-3" data-testid="readiness">
      <div className="flex items-center gap-4">
        <div className="relative size-16 shrink-0">
          <svg viewBox="0 0 36 36" className="size-16 -rotate-90"><circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" className="text-muted" strokeWidth="3" />
            <circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" className={r.score === 100 ? "text-ok" : r.score > 70 ? "text-warn" : "text-err"} strokeWidth="3" strokeDasharray={`${r.score} 100`} strokeLinecap="round" /></svg>
          <span className="absolute inset-0 grid place-items-center text-sm font-semibold" data-testid="readiness-score">{r.score}%</span>
        </div>
        <p className="text-xs text-muted-foreground">{r.passed} of {r.checks} automated preparation checks passed. This is not official certification or approval.</p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-xs">
        {Object.entries(r.byCategory).map(([k, v]) => (
          <div key={k} className="rounded-md border p-2"><div className="text-muted-foreground">{k}</div><div className={cn("font-medium", v.failed ? "text-warn" : "text-ok")}>{v.failed ? `${v.failed} to fix` : "Passed"}</div></div>
        ))}
      </div>
    </div>
  );
}

export function RedPen({ doc, onChange }: { doc: DocumentIn; onChange: (d: DocumentIn) => void }) {
  const r = inspect(doc);
  const [dismissed, setDismissed] = useState<Record<string, string>>({});
  const visible = r.issues.filter((i) => !dismissed[i.id]);
  const fixable = r.issues.some((i) => i.apply && i.category === "Formatting");
  return (
    <div className="space-y-4" data-testid="red-pen">
      <Readiness r={r} />
      {fixable && <Button size="sm" className="w-full" data-testid="redpen-fix-all" onClick={() => { onChange(applyAllFormatting(doc)); toast.success("Verified formatting corrections applied. Content unchanged."); }}><Wand2 /> Apply all verified formatting corrections</Button>}
      {visible.length === 0 && <p className="flex items-center gap-2 rounded-md border border-ok/40 bg-ok/5 p-3 text-sm text-ok" data-testid="redpen-clean"><CheckCircle2 className="size-4" /> No open findings in the implemented checks.</p>}
      <ul className="space-y-2">
        {visible.map((i: Issue) => {
          const S = SEV[i.severity];
          return (
            <li key={i.id} className={cn("rounded-md border p-3 text-sm", S.cls)} data-testid={`redpen-issue-${i.id}`}>
              <div className="flex items-start gap-2"><S.icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1 text-foreground">
                  <div className="font-medium">{i.title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{S.label} · {i.category === "Writing" ? "Style recommendation" : i.category === "Formatting" ? "Formatting rule" : "Regulatory / completeness"} · {i.location}</div>
                  <p className="mt-1 text-xs text-muted-foreground">{i.why}{i.source ? ` (${i.source})` : ""}</p>
                  <div className="mt-2 flex gap-2">
                    {i.apply && <Button size="xs" data-testid={`redpen-fix-${i.id}`} onClick={() => onChange(i.apply!(doc))}>{i.fixLabel ?? "Fix"}</Button>}
                    <Button size="xs" variant="ghost" data-testid={`redpen-dismiss-${i.id}`} onClick={() => { const why = window.prompt("Reason for dismissing this finding?"); if (why) setDismissed({ ...dismissed, [i.id]: why }); }}>Dismiss</Button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {Object.keys(dismissed).length > 0 && <p className="text-xs text-muted-foreground">{Object.keys(dismissed).length} finding(s) dismissed with explanation.</p>}
    </div>
  );
}

const MODES = ["More concise", "More professional", "More direct", "More diplomatic", "Less aggressive", "Strengthen justification", "Fix grammar only", "Convert to military writing style", "Simplify for a general audience"];

export function RewriteTool({ doc, onChange }: { doc: DocumentIn; onChange: (d: DocumentIn) => void }) {
  const [idx, setIdx] = useState("0");
  const [mode, setMode] = useState(MODES[0]);
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<RewriteOut | null>(null);
  const p = doc.paragraphs[Number(idx)];
  const run = async () => {
    if (!p) return;
    const hits = sensitiveScan(p.text);
    if (hits.length) { toast.error(`Blocked: text appears to contain ${hits.join(", ")}.`); return; }
    setBusy(true);
    try { setProposal(await apiPost<RewriteOut>("/ai/rewrite", { text: p.text, mode })); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2" data-testid="rewrite-tool">
      <div className="grid grid-cols-2 gap-2">
        <Select value={idx} onValueChange={(v: string) => { setIdx(v); setProposal(null); }}>
          <SelectTrigger data-testid="rewrite-paragraph-select" className="w-full"><SelectValue>{(v) => `Paragraph ${Number(v) + 1}`}</SelectValue></SelectTrigger>
          <SelectContent>{doc.paragraphs.map((_, i) => <SelectItem key={i} value={String(i)}>Paragraph {i + 1}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={mode} onValueChange={(v: string) => setMode(v)}>
          <SelectTrigger data-testid="rewrite-mode-select" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{MODES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Button size="sm" className="w-full" disabled={busy || !p} onClick={run} data-testid="rewrite-run">{busy ? <Loader2 className="animate-spin" /> : <Wand2 />} Propose revision</Button>
      {proposal && p && (
        <div className="space-y-2 rounded-md border p-2 text-sm" data-testid="rewrite-proposal">
          <div><Badge variant="outline">Original</Badge><p className="mt-1 text-muted-foreground line-through decoration-err/60">{p.text}</p></div>
          <div><Badge>Proposed</Badge><p className="mt-1">{proposal.revised}</p></div>
          <p className="text-xs text-muted-foreground">{proposal.explanation} Facts must be preserved - review before accepting.</p>
          <div className="flex gap-2">
            <Button size="xs" data-testid="rewrite-accept" onClick={() => { onChange({ ...doc, paragraphs: doc.paragraphs.map((q) => (q.id === p.id ? { ...q, text: proposal.revised } : q)) }); setProposal(null); }}>Accept</Button>
            <Button size="xs" variant="ghost" data-testid="rewrite-reject" onClick={() => setProposal(null)}>Reject</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface Msg { role: "user" | "assistant"; content: string }

function renderMd(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") ? <strong key={i} className="text-gold">{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>));
}

export function Chat({ context, compact, suggestions = [] }: { context?: string; compact?: boolean; suggestions?: string[] }) {
  const session = useRef(`s-${Date.now()}`);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    const hits = sensitiveScan(text);
    if (hits.length) { toast.error(`Blocked before sending: text appears to contain ${hits.join(", ")}. Use an approved government system.`); return; }
    setInput("");
    setMsgs((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "" }]);
    setBusy(true);
    try {
      const res = await rawFetch("POST", "/ai/chat", { json: { session_id: session.current, message: text, context: context ?? "" } });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const events = buf.split("\n\n");
        buf = events.pop() ?? "";
        for (const ev of events) {
          const data = ev.replace(/^data: /, "");
          if (data === "[DONE]") continue;
          try {
            const j = JSON.parse(data) as { t?: string; error?: string };
            const add = j.t ?? (j.error ? `\n${j.error}` : "");
            setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, content: x.content + add } : x)));
          } catch { /* partial */ }
        }
      }
    } catch (e) {
      setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, content: errorMessage(e) } : x)));
    } finally { setBusy(false); }
  };
  return (
    <div className="flex h-full flex-col gap-3" data-testid="ai-chat">
      <div className={cn("flex-1 space-y-3 overflow-y-auto", compact ? "max-h-80" : "min-h-72")}>
        {msgs.length === 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">AI processing is external (cloud). Do not include sensitive information. Answers cite sources but must be verified.</p>
            {suggestions.map((s) => <button key={s} onClick={() => send(s)} className="block w-full rounded-md border px-3 py-2 text-left text-sm transition-colors hover:border-gold/60 hover:bg-accent" data-testid="ai-chat-suggestion">{s}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn("whitespace-pre-wrap rounded-lg px-3 py-2 text-sm", m.role === "user" ? "ml-8 bg-primary/15" : "mr-4 border bg-card")} data-testid={`ai-chat-msg-${m.role}`}>
            {m.content ? renderMd(m.content) : <Loader2 className="size-4 animate-spin" />}
          </div>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <Textarea rows={2} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about formatting, references, routing..." data-testid="ai-chat-input"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <Button type="submit" size="icon" disabled={busy} aria-label="Send" data-testid="ai-chat-send"><Send /></Button>
      </form>
    </div>
  );
}
