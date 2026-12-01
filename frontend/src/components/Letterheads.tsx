import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Save, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiDelete, apiGet, apiPost, apiPut, errorMessage } from "@/lib/api";
import { sensitiveScan } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { DocumentIn, LetterheadIn, LetterheadList } from "@/lib/types";
import { useUnits } from "@/components/Units";

const KEY = ["letterheads"];

export function useLetterheads() {
  const access = useAccess();
  return useQuery({ queryKey: KEY, queryFn: () => apiGet<LetterheadList>("/me/letterheads"), enabled: access.signedIn });
}

function useSaveLetterhead() {
  const qc = useQueryClient();
  const done = (d: LetterheadList) => { qc.setQueryData(KEY, d); qc.invalidateQueries({ queryKey: ["profile"] }); };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  return {
    add: useMutation({ mutationFn: (b: LetterheadIn) => apiPost<LetterheadList>("/me/letterheads", b), onSuccess: (d) => { done(d); toast.success("Unit letterhead saved"); }, onError }),
    update: useMutation({ mutationFn: ({ id, b }: { id: string; b: LetterheadIn }) => apiPut<LetterheadList>(`/me/letterheads/${id}`, b), onSuccess: (d) => { done(d); toast.success("Unit letterhead updated"); }, onError }),
    makeDefault: useMutation({ mutationFn: (id: string) => apiPut<LetterheadList>(`/me/letterheads/${id}/default`), onSuccess: (d) => { done(d); toast.success("Default letterhead set. New letters will use it."); }, onError }),
    remove: useMutation({ mutationFn: (id: string) => apiDelete<LetterheadList>(`/me/letterheads/${id}`), onSuccess: (d) => { done(d); toast.success("Letterhead removed"); }, onError }),
  };
}

const check = (lines: string[]) => {
  const hits = sensitiveScan(lines.join(" "));
  if (hits.length) { toast.error(`Remove possible sensitive information (${hits.join(", ")}). Letterheads are public information only.`); return false; }
  return true;
};

/** In the document header section: apply a saved unit letterhead, or save the current lines as one. */
export function LetterheadPicker({ doc, patch }: { doc: DocumentIn; patch: (p: Partial<DocumentIn>) => void }) {
  const access = useAccess();
  const q = useLetterheads();
  const { add } = useSaveLetterhead();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const units = useUnits(); // hooks before any early return
  if (!access.signedIn) return null;
  const shared = (units.data ?? []).flatMap((u) => u.letterheads.map((x) => ({ ...x, id: `unit:${u.id}:${x.id}`, name: `${u.name}: ${x.name}` })));
  const items = [...(q.data?.items ?? []), ...shared];
  const lines = doc.letterhead.filter((l) => l.trim());
  return (
    <div className="space-y-2" data-testid="letterhead-picker">
      {items.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">Saved unit letterheads</Label>
          <Select value="" onValueChange={(id: string) => {
            const lh = items.find((x) => x.id === id);
            if (lh) patch({ letterhead: lh.lines, service: lh.service, ...(lh.sender ? { sender: lh.sender } : {}), ...(lh.originator_code ? { originator_code: lh.originator_code } : {}) });
          }}>
            <SelectTrigger className="w-full" data-testid="letterhead-picker-select"><SelectValue placeholder="Use a saved letterhead..." /></SelectTrigger>
            <SelectContent>{items.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}{x.id === q.data?.default_id ? " (default)" : ""}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      {naming ? (
        <div className="flex gap-2">
          <Input autoFocus placeholder="Name, e.g. 1/6 Battalion HQ" value={name} onChange={(e) => setName(e.target.value)} data-testid="letterhead-save-name" />
          <Button size="sm" disabled={!name.trim() || add.isPending} onClick={() => check(lines) && add.mutate({ name: name.trim(), service: doc.service, lines, sender: doc.sender, originator_code: doc.originator_code }, { onSuccess: () => { setNaming(false); setName(""); } })} data-testid="letterhead-save-confirm"><Save /> Save</Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" disabled={!lines.length || lines.some((l) => l.startsWith("["))} onClick={() => setNaming(true)} data-testid="letterhead-save-current"><Plus /> Save these lines as a unit letterhead</Button>
      )}
    </div>
  );
}

const blank = (): LetterheadIn => ({ name: "", service: "USMC", lines: ["UNITED STATES MARINE CORPS", "", ""], sender: "", originator_code: "" });

/** Settings: manage saved unit letterheads; the default one pre-fills every new letter. */
export function LetterheadSettings() {
  const q = useLetterheads();
  const { add, update, makeDefault, remove } = useSaveLetterhead();
  const [form, setForm] = useState<LetterheadIn | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const submit = () => {
    if (!form) return;
    const b = { ...form, lines: form.lines.filter((l) => l.trim()) };
    if (!check(b.lines)) return;
    const opts = { onSuccess: () => { setForm(null); setEditId(null); } };
    if (editId) update.mutate({ id: editId, b }, opts); else add.mutate(b, opts);
  };
  return (
    <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="settings-letterheads">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Unit letterheads</h2>
        {!form && <Button size="sm" variant="outline" onClick={() => { setForm(blank()); setEditId(null); }} data-testid="letterhead-new"><Plus /> Add letterhead</Button>}
      </div>
      <p className="text-sm text-muted-foreground">Save each unit's letterhead once. The default fills in every new letter; any saved one can be applied in the editor. Public information only.</p>
      {(q.data?.items ?? []).map((x) => (
        <div key={x.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-4" data-testid={`letterhead-${x.id}`}>
          <div className="min-w-0">
            <p className="font-medium">{x.name} {x.id === q.data?.default_id && <Badge variant="outline" className="ml-1 text-gold">Default</Badge>}</p>
            <div className="mt-1 text-center font-sans text-[11px] leading-tight text-muted-foreground">{x.lines.map((l, i) => <div key={i} className={i === 0 ? "font-bold" : ""}>{l.toUpperCase()}</div>)}</div>
          </div>
          <div className="flex gap-1">
            {x.id !== q.data?.default_id && <Button size="sm" variant="ghost" onClick={() => makeDefault.mutate(x.id)} data-testid={`letterhead-default-${x.id}`}><Star /> Make default</Button>}
            <Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => { setForm({ name: x.name, service: x.service, lines: x.lines, sender: x.sender, originator_code: x.originator_code }); setEditId(x.id); }} data-testid={`letterhead-edit-${x.id}`}><Pencil /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => window.confirm(`Remove "${x.name}"? Letters already written keep their letterhead.`) && remove.mutate(x.id)} data-testid={`letterhead-remove-${x.id}`}><Trash2 /></Button>
          </div>
        </div>
      ))}
      {q.data && q.data.items.length === 0 && !form && <p className="text-sm text-muted-foreground" data-testid="letterheads-empty">No unit letterheads yet.</p>}
      {form && (
        <div className="space-y-3 rounded-lg border p-4" data-testid="letterhead-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Name</Label><Input value={form.name} placeholder="1/6 Battalion HQ" onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="letterhead-form-name" /></div>
            <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Service</Label>
              <div className="flex gap-2">{(["USMC", "USN"] as const).map((s) => <Button key={s} size="sm" variant={form.service === s ? "default" : "outline"} onClick={() => setForm({ ...form, service: s })} data-testid={`letterhead-form-service-${s}`}>{s}</Button>)}</div></div>
          </div>
          <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Letterhead lines (one per line: service, activity name, mailing address)</Label>
            <Textarea rows={4} value={form.lines.join("\n")} onChange={(e) => setForm({ ...form, lines: e.target.value.split("\n").slice(0, 6) })} data-testid="letterhead-form-lines" /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">"From:" line (optional)</Label><Input value={form.sender} onChange={(e) => setForm({ ...form, sender: e.target.value })} data-testid="letterhead-form-sender" /></div>
            <div className="space-y-1"><Label className="text-xs uppercase tracking-wide text-muted-foreground">Originator code (optional)</Label><Input value={form.originator_code} onChange={(e) => setForm({ ...form, originator_code: e.target.value })} data-testid="letterhead-form-code" /></div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={!form.name.trim() || !form.lines.some((l) => l.trim()) || add.isPending || update.isPending} onClick={submit} data-testid="letterhead-form-save"><Save /> {editId ? "Update" : "Save"}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setForm(null); setEditId(null); }} data-testid="letterhead-form-cancel">Cancel</Button>
          </div>
        </div>
      )}
    </section>
  );
}
