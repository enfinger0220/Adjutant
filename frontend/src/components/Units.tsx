import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save, Star, Trash2, UserMinus, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiDelete, apiGet, apiPost, apiPut, errorMessage } from "@/lib/api";
import { sensitiveScan } from "@/lib/engine";
import { useAccess } from "@/lib/store";
import type { DocumentIn, LetterheadIn, Signer, SignerIn, Unit } from "@/lib/types";

export function useUnits() {
  const access = useAccess();
  return useQuery({ queryKey: ["units"], queryFn: () => apiGet<Unit[]>("/units"), enabled: access.signedIn });
}

/** The letterhead a unit has set as default, from the first unit that has one. */
export const unitDefault = (units?: Unit[]): LetterheadIn | undefined => {
  for (const u of units ?? []) { const lh = u.letterheads.find((x) => x.id === u.default_letterhead_id); if (lh) return lh; }
  return undefined;
};

const clean = (lines: string[]) => {
  const hits = sensitiveScan(lines.join(" "));
  if (hits.length) { toast.error(`Remove possible sensitive information (${hits.join(", ")}).`); return false; }
  return true;
};

function UnitCard({ u }: { u: Unit }) {
  const qc = useQueryClient();
  const done = (d: Unit[]) => qc.setQueryData(["units"], d);
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const [email, setEmail] = useState("");
  const [lh, setLh] = useState<LetterheadIn | null>(null);
  const addMember = useMutation({ mutationFn: () => apiPost<Unit[]>(`/units/${u.id}/members`, { email }), onSuccess: (d) => { done(d); setEmail(""); toast.success("Member added. They see the unit's letterheads when they sign in with that email."); }, onError });
  const removeMember = useMutation({ mutationFn: (e: string) => apiDelete<Unit[]>(`/units/${u.id}/members/${encodeURIComponent(e)}`), onSuccess: done, onError });
  const publish = useMutation({ mutationFn: (b: LetterheadIn) => apiPost<Unit[]>(`/units/${u.id}/letterheads`, b), onSuccess: (d) => { done(d); setLh(null); toast.success("Published to the unit"); }, onError });
  const makeDefault = useMutation({ mutationFn: (id: string) => apiPut<Unit[]>(`/units/${u.id}/letterheads/${id}/default`), onSuccess: done, onError });
  const unpublish = useMutation({ mutationFn: (id: string) => apiDelete<Unit[]>(`/units/${u.id}/letterheads/${id}`), onSuccess: done, onError });
  const archive = useMutation({ mutationFn: () => apiDelete<Unit[]>(`/units/${u.id}`), onSuccess: done, onError });
  return (
    <div className="space-y-4 rounded-lg border p-4" data-testid={`unit-${u.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{u.name} {u.is_admin ? <Badge variant="outline" className="ml-1 text-gold">Unit admin</Badge> : <span className="text-xs text-muted-foreground">admin {u.admin_email}</span>}</p>
        {u.is_admin && <Button size="sm" variant="ghost" onClick={() => window.confirm(`Close ${u.name}? Members stop seeing its letterheads.`) && archive.mutate()} data-testid={`unit-archive-${u.id}`}><Trash2 /> Close unit</Button>}
      </div>
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Unit letterheads</p>
        {u.letterheads.length === 0 && <p className="text-sm text-muted-foreground">None published yet.</p>}
        {u.letterheads.map((x) => (
          <div key={x.id} className="flex flex-wrap items-start justify-between gap-2 rounded border p-3" data-testid={`unit-lh-${x.id}`}>
            <div><p className="text-sm font-medium">{x.name} {x.id === u.default_letterhead_id && <Badge variant="outline" className="text-gold">Unit default</Badge>}</p>
              <div className="mt-1 font-sans text-[11px] leading-tight text-muted-foreground">{x.lines.map((l, i) => <div key={i} className={i === 0 ? "font-bold" : ""}>{l.toUpperCase()}</div>)}</div>
              <p className="mt-1 text-xs text-muted-foreground">Published by {x.published_by}</p></div>
            <div className="flex gap-1">
              {u.is_admin && x.id !== u.default_letterhead_id && <Button size="sm" variant="ghost" onClick={() => makeDefault.mutate(x.id)} data-testid={`unit-lh-default-${x.id}`}><Star /> Make default</Button>}
              <Button size="icon-sm" variant="ghost" aria-label="Unpublish" onClick={() => window.confirm(`Remove "${x.name}" from ${u.name}?`) && unpublish.mutate(x.id)} data-testid={`unit-lh-remove-${x.id}`}><Trash2 /></Button>
            </div>
          </div>
        ))}
        {lh ? (
          <div className="space-y-2 rounded border p-3" data-testid={`unit-lh-form-${u.id}`}>
            <Input placeholder="Name, e.g. Battalion HQ" value={lh.name} onChange={(e) => setLh({ ...lh, name: e.target.value })} data-testid={`unit-lh-name-${u.id}`} />
            <Textarea rows={4} placeholder="One line each: service, activity name, mailing address" value={lh.lines.join("\n")} onChange={(e) => setLh({ ...lh, lines: e.target.value.split("\n").slice(0, 6) })} data-testid={`unit-lh-lines-${u.id}`} />
            <Input placeholder='"From:" line (optional)' value={lh.sender} onChange={(e) => setLh({ ...lh, sender: e.target.value })} data-testid={`unit-lh-sender-${u.id}`} />
            <div className="flex gap-2">
              <Button size="sm" disabled={!lh.name.trim() || !lh.lines.some((l) => l.trim()) || publish.isPending} onClick={() => clean(lh.lines) && publish.mutate({ ...lh, lines: lh.lines.filter((l) => l.trim()) })} data-testid={`unit-lh-publish-${u.id}`}><Save /> Publish to unit</Button>
              <Button size="sm" variant="ghost" onClick={() => setLh(null)}>Cancel</Button>
            </div>
          </div>
        ) : <Button size="sm" variant="outline" onClick={() => setLh({ name: "", service: "USMC", lines: ["UNITED STATES MARINE CORPS", ""], sender: "", originator_code: "" })} data-testid={`unit-lh-new-${u.id}`}><Plus /> Publish a letterhead</Button>}
      </div>
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Members ({u.member_emails.length})</p>
        <div className="flex flex-wrap gap-1.5">{u.member_emails.map((e) => (
          <span key={e} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" data-testid={`unit-member-${e}`}>{e}
            {u.is_admin && <button aria-label={`Remove ${e}`} onClick={() => removeMember.mutate(e)} className="text-muted-foreground hover:text-destructive"><UserMinus className="size-3" /></button>}</span>
        ))}</div>
        {u.is_admin ? (
          <div className="flex gap-2"><Input type="email" placeholder="member@usmc.mil" value={email} onChange={(e) => setEmail(e.target.value)} data-testid={`unit-member-email-${u.id}`} />
            <Button size="sm" disabled={!email.includes("@") || addMember.isPending} onClick={() => addMember.mutate()} data-testid={`unit-member-add-${u.id}`}><Plus /> Add</Button></div>
        ) : <Button size="sm" variant="ghost" onClick={() => window.confirm(`Leave ${u.name}?`) && removeMember.mutate("me")} data-testid={`unit-leave-${u.id}`}>Leave unit</Button>}
      </div>
    </div>
  );
}

export function UnitSettings() {
  const qc = useQueryClient();
  const q = useUnits();
  const [name, setName] = useState("");
  const create = useMutation({ mutationFn: () => apiPost<Unit[]>("/units", { name }), onSuccess: (d) => { qc.setQueryData(["units"], d); setName(""); toast.success("Unit created. You are its unit admin."); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="settings-units">
      <h2 className="flex items-center gap-2 font-semibold"><Users className="size-4 text-gold" /> Shared unit letterheads</h2>
      <p className="text-sm text-muted-foreground">Create a unit, add members by their sign-in email, and publish letterheads. Every member gets them automatically; a unit default pre-fills new letters for members without a personal default.</p>
      {(q.data ?? []).map((u) => <UnitCard key={u.id} u={u} />)}
      <div className="flex gap-2"><Input placeholder="New unit name, e.g. 1st Battalion, 6th Marines" value={name} onChange={(e) => setName(e.target.value)} data-testid="unit-new-name" />
        <Button disabled={!name.trim() || create.isPending} onClick={() => create.mutate()} data-testid="unit-create"><Plus /> Create unit</Button></div>
    </section>
  );
}

// ---------------- personal signers ----------------

export function useSigners() {
  const access = useAccess();
  return useQuery({ queryKey: ["signers"], queryFn: () => apiGet<Signer[]>("/me/signers"), enabled: access.signedIn });
}

export function SignerPicker({ doc, patch }: { doc: DocumentIn; patch: (p: Partial<DocumentIn>) => void }) {
  const access = useAccess();
  const qc = useQueryClient();
  const q = useSigners();
  const [label, setLabel] = useState("");
  const [naming, setNaming] = useState(false);
  const add = useMutation({ mutationFn: (b: SignerIn) => apiPost<Signer[]>("/me/signers", b), onSuccess: (d) => { qc.setQueryData(["signers"], d); setNaming(false); setLabel(""); toast.success("Signer saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  if (!access.signedIn) return null;
  const s = doc.signature;
  return (
    <div className="space-y-2" data-testid="signer-picker">
      {(q.data ?? []).length > 0 && (
        <div className="flex flex-wrap gap-1.5">{(q.data ?? []).map((x) => (
          <Button key={x.id} size="sm" variant={s.name === x.name && s.title === x.title ? "default" : "outline"} data-testid={`signer-use-${x.id}`}
            onClick={() => patch({ signature: { ...s, name: x.name, title: x.title, by_direction: x.by_direction, by_direction_confirmed: false, acting: x.acting } })}>{x.label}</Button>
        ))}</div>
      )}
      {naming ? (
        <div className="flex gap-2"><Input autoFocus placeholder="Label, e.g. CO or XO by direction" value={label} onChange={(e) => setLabel(e.target.value)} data-testid="signer-save-label" />
          <Button size="sm" disabled={!label.trim() || add.isPending} onClick={() => add.mutate({ label: label.trim(), name: s.name, title: s.title, by_direction: s.by_direction, acting: s.acting })} data-testid="signer-save-confirm"><Save /> Save</Button></div>
      ) : <Button size="sm" variant="ghost" disabled={!s.name.trim()} onClick={() => setNaming(true)} data-testid="signer-save-current"><Plus /> Save this signer</Button>}
    </div>
  );
}

export function SignerSettings() {
  const qc = useQueryClient();
  const q = useSigners();
  const remove = useMutation({ mutationFn: (id: string) => apiDelete<Signer[]>(`/me/signers/${id}`), onSuccess: (d) => qc.setQueryData(["signers"], d), onError: (e) => toast.error(errorMessage(e)) });
  const [f, setF] = useState<SignerIn>({ label: "", name: "", title: "", by_direction: false, acting: false });
  const add = useMutation({ mutationFn: () => apiPost<Signer[]>("/me/signers", f), onSuccess: (d) => { qc.setQueryData(["signers"], d); setF({ label: "", name: "", title: "", by_direction: false, acting: false }); toast.success("Signer saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="settings-signers">
      <h2 className="font-semibold">Saved signers</h2>
      <p className="text-sm text-muted-foreground">Typed signature blocks only. Pick them in any letter's signature step.</p>
      {(q.data ?? []).map((x) => (
        <div key={x.id} className="flex items-center justify-between gap-2 rounded border p-3 text-sm" data-testid={`signer-${x.id}`}>
          <div><p className="font-medium">{x.label}</p><p className="text-xs text-muted-foreground">{x.name.toUpperCase()}{x.title && ` · ${x.title}`}{x.by_direction && " · By direction"}{x.acting && " · Acting"}</p></div>
          <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => remove.mutate(x.id)} data-testid={`signer-remove-${x.id}`}><Trash2 /></Button>
        </div>
      ))}
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="space-y-1"><Label className="text-xs">Label</Label><Input value={f.label} placeholder="CO" onChange={(e) => setF({ ...f, label: e.target.value })} data-testid="signer-form-label" /></div>
        <div className="space-y-1"><Label className="text-xs">Name</Label><Input value={f.name} placeholder="J. A. SMITH" onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="signer-form-name" /></div>
        <div className="space-y-1"><Label className="text-xs">Title (optional)</Label><Input value={f.title} placeholder="By direction" onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="signer-form-title" /></div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.by_direction} onChange={(e) => setF({ ...f, by_direction: e.target.checked })} data-testid="signer-form-bydirection" /> By direction</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.acting} onChange={(e) => setF({ ...f, acting: e.target.checked })} data-testid="signer-form-acting" /> Acting</label>
        <Button size="sm" disabled={!f.label.trim() || !f.name.trim() || add.isPending} onClick={() => add.mutate()} data-testid="signer-form-save"><Save /> Save signer</Button>
      </div>
    </section>
  );
}
