import { useMemo, useState } from "react";
import { AlertTriangle, Download, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import DocPreview from "@/components/DocPreview";
import { BodySection, HeaderSection, Hint, SignatureSection } from "@/components/DocFields";
import { MemberGate, PageHeader } from "@/components/AppShell";
import { downloadBlob, errorMessage, rawFetch } from "@/lib/api";
import { newDoc, sensitiveScan, uid } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { DocumentIn } from "@/lib/types";
import { cn } from "@/lib/utils";

const VARS = ["rank", "first_name", "last_name", "event", "accomplishment", "date", "organization"] as const;
type Var = (typeof VARS)[number];
const BLOCKED = /ssn|social|edipi|dod ?id|dob|birth|medical/i;
const SAMPLE_CSV = `rank,first_name,last_name,event,accomplishment,date
LCpl,Alex,Example,the Community 5K (fictional),coordinating 40 volunteers at the water station,12 Oct 26
Cpl,Jordan,Sample,the Community 5K (fictional),leading the course setup team,12 Oct 26`;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const fill = (s: string, vals: Record<Var, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => ((VARS as readonly string[]).includes(k) ? vals[k as Var]?.trim() || `[MISSING ${k.toUpperCase()}]` : m));

function template(): DocumentIn {
  const d = newDoc("loa");
  d.title = "LOA - {rank} {last_name}";
  d.recipient = "{rank} {first_name} {last_name}";
  d.paragraphs = [
    { id: uid(), level: 0, text: "It is with sincere appreciation that I recognize you for {accomplishment} during {event} on {date}." },
    { id: uid(), level: 0, text: "[ADD VERIFIED IMPACT OF THE CONTRIBUTION]" },
    { id: uid(), level: 0, text: "Your efforts reflect credit upon yourself and are in keeping with the highest traditions of the Marine Corps." },
  ];
  return d;
}

export default function Bulk() {
  const access = useAccess();
  const [tpl, setTpl] = useState<DocumentIn>(template);
  const [csv, setCsv] = useState("");
  const [map, setMap] = useState<Record<Var, string>>({} as Record<Var, string>);
  const [sel, setSel] = useState(0);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<DocumentIn>) => setTpl((d) => ({ ...d, ...p }));

  const table = useMemo(() => parseCsv(csv), [csv]);
  const headers = table[0] ?? [];
  const rows = table.slice(1);
  const blocked = headers.filter((h) => BLOCKED.test(h));
  const loadCsv = (text: string) => {
    setCsv(text);
    const h = parseCsv(text)[0] ?? [];
    const auto = {} as Record<Var, string>;
    VARS.forEach((v) => { const hit = h.find((x) => x.toLowerCase().replace(/[^a-z]/g, "") === v.replace("_", "")); if (hit) auto[v] = hit; });
    setMap(auto);
    setSel(0);
  };
  const valsFor = (r: string[]) => Object.fromEntries(VARS.map((v) => [v, map[v] ? r[headers.indexOf(map[v])] ?? "" : ""])) as Record<Var, string>;
  const used = VARS.filter((v) => JSON.stringify([tpl.title, tpl.recipient, tpl.subject, tpl.paragraphs.map((p) => p.text)]).includes(`{${v}}`));
  const build = (r: string[]): DocumentIn => {
    const vals = valsFor(r);
    return { ...tpl, title: fill(tpl.title, vals), recipient: fill(tpl.recipient, vals), subject: fill(tpl.subject, vals), paragraphs: tpl.paragraphs.map((p) => ({ ...p, id: uid(), text: fill(p.text, vals) })) };
  };
  const missing = (r: string[]) => used.filter((v) => !valsFor(r)[v]?.trim());
  const docs = rows.map(build);

  const generate = async () => {
    if (blocked.length) { toast.error(`Remove sensitive columns: ${blocked.join(", ")}`); return; }
    const hits = sensitiveScan(csv);
    if (hits.length) { toast.error(`The CSV appears to contain ${hits.join(", ")}. Remove it.`); return; }
    setBusy(true);
    try {
      const res = await rawFetch("POST", "/bulk/zip", { json: { documents: docs, save } });
      downloadBlob(await res.blob(), "letters_of_appreciation.zip");
      toast.success(`${docs.length} letters generated${save ? " and saved to My Documents" : ""}`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader eyebrow="Bulk generation" title="Letters of Appreciation in bulk" sub="One master template, one row per Marine, one separate Word file each. Nothing is sent automatically - every letter is a draft for review and signature." />
      <div className="grid gap-8 lg:grid-cols-[1fr_minmax(0,520px)]">
        <div className="space-y-6">
          <section className="space-y-4 rounded-xl border bg-card p-5">
            <h2 className="font-semibold">1. Master template</h2>
            <Hint>Use variables in curly braces: {VARS.map((v) => `{${v}}`).join(" ")}. Only include verified accomplishments.</Hint>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">File title</Label><Input value={tpl.title} onChange={(e) => patch({ title: e.target.value })} data-testid="bulk-tpl-title" /></div>
              <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">To</Label><Input value={tpl.recipient} onChange={(e) => patch({ recipient: e.target.value })} data-testid="bulk-tpl-to" /></div>
              <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">From</Label><Input value={tpl.sender} onChange={(e) => patch({ sender: e.target.value })} data-testid="bulk-tpl-from" /></div>
              <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Subject</Label><Input value={tpl.subject} onChange={(e) => patch({ subject: e.target.value })} data-testid="bulk-tpl-subject" /></div>
            </div>
            <details><summary className="cursor-pointer text-sm text-gold">Letterhead, SSIC and date</summary><div className="pt-3"><HeaderSection doc={tpl} patch={patch} /></div></details>
            <BodySection doc={tpl} patch={patch} />
            <details><summary className="cursor-pointer text-sm text-gold">Signature</summary><div className="pt-3"><SignatureSection doc={tpl} patch={patch} /></div></details>
          </section>

          <section className="space-y-3 rounded-xl border bg-card p-5">
            <h2 className="font-semibold">2. Recipients (CSV)</h2>
            <p className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/5 p-2 text-xs"><AlertTriangle className="size-4 shrink-0 text-warn" /> Names, ranks and verified accomplishments only. Never include SSNs, EDIPIs, dates of birth or personnel records.</p>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"><Upload className="size-4" /> Upload .csv
                <input type="file" accept=".csv,text/csv" className="hidden" data-testid="bulk-csv-upload" onChange={async (e) => { const f = e.target.files?.[0]; if (f) loadCsv(await f.text()); }} /></label>
              <Button size="sm" variant="outline" onClick={() => loadCsv(SAMPLE_CSV)} data-testid="bulk-sample">Load fictional sample</Button>
            </div>
            <Textarea rows={5} className="font-mono text-xs" value={csv} onChange={(e) => loadCsv(e.target.value)} placeholder="rank,first_name,last_name,event,accomplishment,date" data-testid="bulk-csv-text" />
            {blocked.length > 0 && <p className="text-sm text-err" data-testid="bulk-blocked">Sensitive column(s) detected: {blocked.join(", ")}. Remove them to continue.</p>}
            {headers.length > 0 && (
              <div className="grid gap-2 md:grid-cols-2" data-testid="bulk-mapping">
                {VARS.map((v) => (
                  <div key={v} className="flex items-center gap-2 text-sm"><span className="w-32 font-mono text-xs text-gold">{`{${v}}`}</span>
                    <Select value={map[v] ?? "__none"} onValueChange={(x: string) => setMap({ ...map, [v]: x === "__none" ? "" : x })}>
                      <SelectTrigger size="sm" className="flex-1" data-testid={`bulk-map-${v}`}><SelectValue>{(x) => (x === "__none" ? "not mapped" : String(x))}</SelectValue></SelectTrigger>
                      <SelectContent><SelectItem value="__none">not mapped</SelectItem>{headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent>
                    </Select></div>
                ))}
              </div>
            )}
          </section>

          {rows.length > 0 && (
            <section className="space-y-3 rounded-xl border bg-card p-5">
              <h2 className="font-semibold">3. Review {rows.length} letters</h2>
              <Table><TableHeader><TableRow><TableHead>#</TableHead><TableHead>To</TableHead><TableHead>Missing fields</TableHead></TableRow></TableHeader>
                <TableBody>{rows.map((r, i) => (
                  <TableRow key={i} onClick={() => setSel(i)} className={cn("cursor-pointer", sel === i && "bg-accent")} data-testid={`bulk-row-${i}`}>
                    <TableCell>{i + 1}</TableCell><TableCell>{docs[i].recipient}</TableCell>
                    <TableCell className={missing(r).length ? "text-warn" : "text-ok"}>{missing(r).length ? missing(r).join(", ") : "Complete"}</TableCell>
                  </TableRow>
                ))}</TableBody></Table>
              <MemberGate feature="Bulk Word export">
                <label className="flex items-center gap-2 text-sm"><Checkbox checked={save} onCheckedChange={(c) => setSave(!!c)} data-testid="bulk-save-toggle" /> Also save each letter to My Documents</label>
                <Button className="mt-3" onClick={generate} disabled={busy || !access.paid || blocked.length > 0} data-testid="bulk-generate">{busy ? <Loader2 className="animate-spin" /> : <Download />} Download ZIP of {rows.length} Word files</Button>
              </MemberGate>
            </section>
          )}
        </div>
        <div className="hidden lg:block">
          <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">{rows.length ? `Preview - letter ${sel + 1} of ${rows.length}` : "Template preview"}</p>
          <div className="sticky top-20 h-[calc(100vh-160px)] overflow-y-auto rounded-xl border bg-surface p-4"><div style={{ zoom: 0.58 }}><DocPreview doc={rows.length ? docs[Math.min(sel, rows.length - 1)] : tpl} /></div></div>
        </div>
      </div>
    </div>
  );
}
