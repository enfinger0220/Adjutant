import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, FileUp, Mail, Plus, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MemberGate, PageHeader } from "@/components/AppShell";
import { Hint } from "@/components/DocFields";
import { parseCsv } from "@/pages/Bulk";
import { apiDelete, apiGet, apiPost, apiPut, errorMessage } from "@/lib/api";
import type { DueItem, TestEmailOut, TrackedAward, TrackedMarineIn, TrackerList, TrackerSettings } from "@/lib/types";
import { cn } from "@/lib/utils";

const AWARDS: [TrackedAward, string][] = [["nam", "NAM"], ["ncm", "NCM"], ["msm", "MSM"], ["coc", "Cert Comm"], ["mast", "Meritorious Mast"], ["loa", "LOA"]];
const AWARD_LABEL = Object.fromEntries(AWARDS) as Record<TrackedAward, string>;
const BUCKET: Record<DueItem["bucket"], [string, string]> = {
  overdue: ["Overdue", "border-destructive/60 text-destructive"], due_soon: ["Due within 30 days", "border-warn/60 text-warn"],
  upcoming: ["Upcoming", "text-muted-foreground"], submitted: ["Submitted", "border-ok/60 text-ok"],
};
const blank = (): TrackedMarineIn => ({ rank: "", name: "", unit: "", award: "nam", end_of_tour: "", notes: "", status: "pending" });
const strip = (i: DueItem): TrackedMarineIn => ({ rank: i.rank, name: i.name, unit: i.unit, award: i.award, end_of_tour: i.end_of_tour, notes: i.notes, status: i.status });
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function AwardSelect({ value, onChange, testid }: { value: TrackedAward; onChange: (v: TrackedAward) => void; testid: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as TrackedAward)}>
      <SelectTrigger className="w-full" data-testid={testid}><SelectValue>{(v) => AWARD_LABEL[v as TrackedAward]}</SelectValue></SelectTrigger>
      <SelectContent>{AWARDS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** CSV columns: rank, name, unit, award, end_of_tour (YYYY-MM-DD). Header names are matched loosely. */
function toRows(text: string): TrackedMarineIn[] {
  const [head, ...body] = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  const col = (rx: RegExp) => head.findIndex((h) => rx.test(h.toLowerCase()));
  const c = { rank: col(/rank|grade/), name: col(/name/), unit: col(/unit|command/), award: col(/award/), eot: col(/end|eot|tour|prd|eas|date/) };
  const award = (v: string): TrackedAward => {
    const t = v.toLowerCase();
    return t.includes("ncm") || t.includes("commendation medal") || t.includes("navcom") ? "ncm" : t.includes("msm") || t.includes("meritorious service") ? "msm"
      : t.includes("mast") ? "mast" : t.includes("cert") ? "coc" : t.includes("loa") || t.includes("appreciation") ? "loa" : "nam";
  };
  return body.map((r) => ({ ...blank(), rank: r[c.rank] ?? "", name: r[c.name] ?? "", unit: r[c.unit] ?? "", award: award(r[c.award] ?? ""), end_of_tour: (r[c.eot] ?? "").trim() }));
}

function startLink(i: DueItem) {
  if (i.doc_id) return `/awards/${i.doc_id}`;
  if (i.award === "loa") return "/create?type=loa";
  const q = new URLSearchParams({ kind: i.award, rank: i.rank, name: i.name, unit: i.unit, to: fmt(i.end_of_tour), tracker: i.id });
  return `/awards/new?${q.toString()}`;
}

function LeadTimes({ settings, onSave, saving }: { settings: TrackerSettings; onSave: (s: TrackerSettings) => void; saving: boolean }) {
  const [draft, setDraft] = useState(settings.lead_days);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="tracker-settings">
      <h2 className="font-semibold">Lead times and reminders</h2>
      <p className="text-sm text-muted-foreground">Days before end of tour each award should be submitted. Defaults are a starting point; use your command's awards order.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {AWARDS.map(([k, l]) => (
          <div key={k} className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">{l}</Label>
            <Input type="number" min={0} max={365} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })} data-testid={`tracker-lead-${k}`} /></div>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={settings.weekly_email} onCheckedChange={(c) => onSave({ lead_days: draft, weekly_email: !!c })} data-testid="tracker-weekly-email" />
        Email me every Monday with awards overdue or due within 30 days</label>
      <Button size="sm" disabled={saving} onClick={() => onSave({ ...settings, lead_days: draft })} data-testid="tracker-save-lead">Save lead times</Button>
    </section>
  );
}

function Tracker() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tracker"], queryFn: () => apiGet<TrackerList>("/tracker") });
  const [form, setForm] = useState<TrackedMarineIn>(blank);
  const [filter, setFilter] = useState<"open" | "all">("open");
  const done = (d: TrackerList) => qc.setQueryData(["tracker"], d);
  const onErr = (e: unknown) => toast.error(errorMessage(e));
  const add = useMutation({ mutationFn: () => apiPost<TrackerList>("/tracker", form), onSuccess: (d) => { done(d); setForm(blank()); toast.success("Marine added"); }, onError: onErr });
  const bulk = useMutation({ mutationFn: (rows: TrackedMarineIn[]) => apiPost<TrackerList>("/tracker/bulk", { rows }), onSuccess: (d, rows) => { done(d); toast.success(`${rows.length} Marines imported`); }, onError: onErr });
  const update = useMutation({ mutationFn: ({ id, body }: { id: string; body: TrackedMarineIn }) => apiPut<TrackerList>(`/tracker/${id}`, body), onSuccess: done, onError: onErr });
  const remove = useMutation({ mutationFn: (id: string) => apiDelete<TrackerList>(`/tracker/${id}`), onSuccess: (d) => { done(d); toast.success("Removed from tracker"); }, onError: onErr });
  const settings = useMutation({ mutationFn: (s: TrackerSettings) => apiPut<TrackerList>("/tracker-settings", s), onSuccess: (d) => { done(d); toast.success("Settings saved"); }, onError: onErr });
  const test = useMutation({ mutationFn: () => apiPost<TestEmailOut>("/tracker/test-email"), onSuccess: (r) => (r.sent ? toast.success : toast.info)(r.detail), onError: onErr });

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const rows = toRows(await f.text());
    const bad = rows.findIndex((r) => !r.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(r.end_of_tour));
    if (!rows.length) return toast.error("No rows found. Include a header row: rank, name, unit, award, end_of_tour");
    if (bad >= 0) return toast.error(`Row ${bad + 1}: needs a name and an end-of-tour date as YYYY-MM-DD`);
    bulk.mutate(rows);
  };

  if (q.isLoading) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  if (q.isError || !q.data) return <p className="text-sm text-destructive">{errorMessage(q.error)}</p>;
  const items = q.data.items.filter((i) => filter === "all" || i.bucket !== "submitted");
  const count = (b: DueItem["bucket"]) => q.data.items.filter((i) => i.bucket === b).length;

  return (
    <div className="space-y-8">
      <div className="grid gap-3 sm:grid-cols-3" data-testid="tracker-summary">
        {(["overdue", "due_soon", "upcoming"] as const).map((b) => (
          <div key={b} className={cn("rounded-xl border bg-card p-5", b === "overdue" && count(b) > 0 && "border-destructive/50")}>
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{BUCKET[b][0]}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums" data-testid={`tracker-count-${b}`}>{count(b)}</p></div>
        ))}
      </div>

      <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="tracker-add">
        <h2 className="font-semibold">Add a Marine</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Input placeholder="Rank" value={form.rank} onChange={(e) => setForm({ ...form, rank: e.target.value })} data-testid="tracker-rank" />
          <Input placeholder="Full name" className="lg:col-span-2" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="tracker-name" />
          <Input placeholder="Unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} data-testid="tracker-unit" />
          <AwardSelect value={form.award} onChange={(v) => setForm({ ...form, award: v })} testid="tracker-award" />
          <Input type="date" aria-label="End of tour" value={form.end_of_tour} onChange={(e) => setForm({ ...form, end_of_tour: e.target.value })} data-testid="tracker-eot" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!form.name.trim() || !form.end_of_tour || add.isPending} onClick={() => add.mutate()} data-testid="tracker-add-button"><Plus /> Add</Button>
          <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer")} data-testid="tracker-import">
            <FileUp /> Import CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} data-testid="tracker-import-input" /></label>
        </div>
        <Hint>CSV header: rank, name, unit, award, end_of_tour (YYYY-MM-DD). End of tour can be a PCS, EAS or retirement date. Never include SSNs or EDIPIs.</Hint>
      </section>

      <section className="space-y-3" data-testid="tracker-list">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Due dates <span className="text-sm font-normal text-muted-foreground">as of {fmt(q.data.today)}</span></h2>
          <div className="flex gap-1">{(["open", "all"] as const).map((f) => <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} onClick={() => setFilter(f)} data-testid={`tracker-filter-${f}`}>{f === "open" ? "Not submitted" : "All"}</Button>)}</div>
        </div>
        {items.length === 0 ? <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground" data-testid="tracker-empty">No Marines here yet. Add one above or import a CSV.</p> : (
          <div className="divide-y rounded-xl border bg-card">
            {items.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-3 p-4" data-testid={`tracker-row-${i.id}`}>
                <div className="min-w-48 flex-1">
                  <p className="font-medium">{[i.rank, i.name].filter(Boolean).join(" ")}</p>
                  <p className="text-xs text-muted-foreground">{AWARD_LABEL[i.award]}{i.unit && ` · ${i.unit}`} · end of tour {fmt(i.end_of_tour)}</p>
                </div>
                <div className="text-right text-sm">
                  <p data-testid={`tracker-due-${i.id}`}>Submit by <span className="font-medium">{fmt(i.due_date)}</span></p>
                  <p className="text-xs text-muted-foreground">{i.bucket === "submitted" ? "Done" : i.days_left < 0 ? `${-i.days_left} days overdue` : i.days_left === 0 ? "Due today" : `${i.days_left} days left`}</p>
                </div>
                <Badge variant="outline" className={BUCKET[i.bucket][1]} data-testid={`tracker-bucket-${i.id}`}>{BUCKET[i.bucket][0]}</Badge>
                <div className="flex gap-1">
                  <Link to={startLink(i)} className={buttonVariants({ size: "sm", variant: "outline" })} data-testid={`tracker-start-${i.id}`}>{i.doc_id ? "Open write-up" : "Start write-up"}</Link>
                  {i.status === "pending"
                    ? <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: i.id, body: { ...strip(i), status: "submitted" } })} data-testid={`tracker-submit-${i.id}`}><CheckCircle2 /> Submitted</Button>
                    : <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: i.id, body: { ...strip(i), status: "pending" } })} data-testid={`tracker-reopen-${i.id}`}><Undo2 /> Reopen</Button>}
                  <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => window.confirm(`Remove ${i.name} from the tracker?`) && remove.mutate(i.id)} data-testid={`tracker-remove-${i.id}`}><Trash2 /></Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <LeadTimes key={JSON.stringify(q.data.settings)} settings={q.data.settings} onSave={(s) => settings.mutate(s)} saving={settings.isPending} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()} data-testid="tracker-test-email"><Mail /> Send me this week's reminder now</Button>
        <p className="text-xs text-muted-foreground">Goes to your sign-in email. Lists only names, award type and dates.</p>
      </div>
    </div>
  );
}

export default function AwardTracker() {
  return (
    <div className="space-y-8">
      <Link to="/awards" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")} data-testid="tracker-back"><ArrowLeft /> Awards</Link>
      <PageHeader eyebrow="Awards · Due dates" title="Which awards need to go in soon" sub="Enter each Marine's end-of-tour date. The Adjutant works back from your lead times to show when each award must be submitted." />
      <MemberGate feature="The award due-date tracker"><Tracker /></MemberGate>
    </div>
  );
}
