import { redPenGate } from "@/lib/redpenGate";
import { strip } from "@/pages/Decision";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Copy, Download, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MemberGate, PageHeader } from "@/components/AppShell";
import { apiBlob, apiDelete, apiGet, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { editPath, GUIDED_PATH, STATUS_LABEL, TYPE_META } from "@/lib/engine";
import type { Doc, DocType, KB } from "@/lib/types";

function DocumentList() {
  const qc = useQueryClient();
  const docs = useQuery({ queryKey: ["documents"], queryFn: () => apiGet<Doc[]>("/documents") });
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [view, setView] = useState("active");
  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });
  const put = useMutation({ mutationFn: (d: Doc) => apiPut<Doc>(`/documents/${d.id}`, d), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const dup = useMutation({ mutationFn: (id: string) => apiPost<Doc>(`/documents/${id}/duplicate`), onSuccess: () => { refresh(); toast.success("Duplicated"); } });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/documents/${id}`), onSuccess: () => { refresh(); toast.success("Deleted"); } });
  const list = (docs.data ?? []).filter((d) =>
    (type === "all" || d.doc_type === type) &&
    (view === "archived" ? d.archived : view === "favorites" ? d.favorite && !d.archived : !d.archived) &&
    `${d.title} ${d.subject} ${d.ssic} ${d.recipient} ${d.tags.join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search title, subject, SSIC, recipient, tag" value={q} onChange={(e) => setQ(e.target.value)} data-testid="docs-search" />
        <Select value={type} onValueChange={(v: string) => setType(v)}>
          <SelectTrigger className="w-56" data-testid="docs-filter-type"><SelectValue>{(v) => (v === "all" ? "All types" : TYPE_META[v as DocType]?.label)}</SelectValue></SelectTrigger>
          <SelectContent><SelectItem value="all">All types</SelectItem>{(Object.keys(TYPE_META) as DocType[]).map((t) => <SelectItem key={t} value={t}>{TYPE_META[t].label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={view} onValueChange={(v: string) => setView(v)}>
          <SelectTrigger className="w-40" data-testid="docs-filter-view"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="active">active</SelectItem><SelectItem value="favorites">favorites</SelectItem><SelectItem value="archived">archived</SelectItem></SelectContent>
        </Select>
      </div>
      {docs.isLoading && <div className="h-24 animate-pulse rounded-lg bg-muted" />}
      {docs.isError && <p className="text-sm text-muted-foreground">Documents are unavailable right now.</p>}
      {docs.data && list.length === 0 && (
        <div className="rounded-xl border border-dashed p-10 text-center" data-testid="docs-empty">
          <p className="font-medium">No correspondence here yet</p>
          <Link to="/create?type=naval_letter" className={`${buttonVariants()} mt-4`}>Create first naval letter</Link>
        </div>
      )}
      <ul className="divide-y rounded-xl border bg-card">
        {list.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2 p-4" data-testid={`doc-row-${d.id}`}>
            <Button size="icon-sm" variant="ghost" aria-label="Favorite" onClick={() => put.mutate({ ...d, favorite: !d.favorite })}><Star className={d.favorite ? "fill-gold text-gold" : ""} /></Button>
            <div className="mr-auto min-w-0">
              <Link to={editPath(d)} className="font-medium hover:text-gold" data-testid={`doc-open-${d.id}`}>{d.title}</Link>
              <p className="text-xs text-muted-foreground">{TYPE_META[d.doc_type].label} · SSIC {d.ssic || "-"} · v{d.version} · {new Date(d.updated_at).toLocaleString()}</p>
            </div>
            <Badge variant="outline">{STATUS_LABEL[d.review_status]}</Badge>
            <Button size="icon-sm" variant="ghost" aria-label="Export DOCX" onClick={async () => { try { if (!(await redPenGate(strip(d)))) return; downloadBlob(await apiBlob(`/documents/${d.id}/export/docx`), `${d.title}.docx`); } catch (e) { toast.error(errorMessage(e)); } }}><Download /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Duplicate" data-testid={`doc-duplicate-${d.id}`} onClick={() => dup.mutate(d.id)}><Copy /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Archive" onClick={() => put.mutate({ ...d, archived: !d.archived })}><Archive /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Delete" data-testid={`doc-delete-${d.id}`} onClick={() => window.confirm(`Delete "${d.title}" and its versions?`) && del.mutate(d.id)}><Trash2 /></Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Documents() {
  return (
    <div>
      <PageHeader eyebrow="Workspace" title="My Documents" sub="Your saved drafts. Every save keeps the previous version." >
        <Link to="/create" className={buttonVariants()} data-testid="docs-new">New document</Link>
      </PageHeader>
      <MemberGate feature="Saved documents"><DocumentList /></MemberGate>
    </div>
  );
}

export function Templates() {
  const kb = useQuery({ queryKey: ["kb"], queryFn: () => apiGet<KB>("/kb") });
  const cats = [...new Set((kb.data?.doc_types ?? []).map((d) => d.category))];
  return (
    <div>
      <PageHeader eyebrow="Template library" title="Correspondence templates" sub="Each template names its governing authority. Templates marked Planned are on the development backlog and are not yet available." />
      {kb.isError && <p className="text-sm text-muted-foreground">Template catalog unavailable right now.</p>}
      <Link to="/bulk" className="mb-8 block rounded-xl border border-gold/40 bg-card p-4 transition-colors hover:border-gold" data-testid="template-bulk-loa">
        <p className="font-medium">Bulk Letters of Appreciation</p><p className="text-xs text-muted-foreground">One master LOA template + CSV of recipients = one Word file each, in a ZIP.</p>
      </Link>
      <div className="space-y-8">
        {cats.map((c) => (
          <section key={c}>
            <h2 className="mb-3 text-sm uppercase tracking-widest text-muted-foreground">{c}</h2>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {kb.data!.doc_types.filter((d) => d.category === c).map((d) => (
                <div key={d.id} className={`rounded-xl border bg-card p-4 ${d.available ? "" : "opacity-60"}`} data-testid={`template-${d.id}`}>
                  <div className="flex items-start justify-between gap-2"><p className="font-medium">{d.label}</p><Badge variant={d.available ? "default" : "outline"}>{d.available ? "Available" : "Planned"}</Badge></div>
                  <p className="mt-1 text-xs text-muted-foreground">{d.authority}</p>
                  <p className="mt-1 text-xs text-warn">Formatting profile awaiting regulatory review</p>
                  {d.available && <Link to={GUIDED_PATH[d.id as DocType] ?? `/create?type=${d.id}`} className={`${buttonVariants({ size: "sm", variant: "outline" })} mt-3`} data-testid={`template-use-${d.id}`}>Use template</Link>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
