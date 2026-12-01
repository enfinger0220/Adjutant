import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Info, Merge, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiGet } from "@/lib/api";
import { numberParagraphs, refLetter, TYPE_META, uid } from "@/lib/engine";
import type { DocumentIn, SsicOut } from "@/lib/types";
import { LetterheadPicker } from "@/components/Letterheads";
import { SignerPicker } from "@/components/Units";

export type Patch = (p: Partial<DocumentIn>) => void;
interface SectionProps { doc: DocumentIn; patch: Patch; beginner?: boolean }

export function Hint({ children }: { children: React.ReactNode }) {
  return <p className="mt-1 flex gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden />{children}</p>;
}

function Field({ label, id, value, onChange, hint, placeholder }: { label: string; id: string; value: string; onChange: (v: string) => void; hint?: string; placeholder?: string }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label>
      <Input id={id} data-testid={`field-${id}`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

// Relabel in-text citations after a reorder/delete. map[oldIndex] = newIndex | -1
function relabel(text: string, kind: "ref" | "encl", map: number[]): string {
  const rx = kind === "ref" ? /\b(references?|refs?\.?)(\s*)\(([a-z])\)/gi : /\b(enclosures?|encls?\.?)(\s*)\((\d+)\)/gi;
  return text.replace(rx, (m, w: string, sp: string, k: string) => {
    const old = kind === "ref" ? k.toLowerCase().charCodeAt(0) - 97 : Number(k) - 1;
    const nu = map[old];
    if (nu === undefined || nu < 0) return m;
    return `${w}${sp}(${kind === "ref" ? refLetter(nu) : nu + 1})`;
  });
}

function ListEditor({ items, onChange, label, testid, marker, placeholder }: { items: string[]; onChange: (items: string[], map: number[]) => void; label: string; testid: string; marker?: (i: number) => string; placeholder?: string }) {
  const identity = items.map((_, i) => i);
  const move = (i: number, j: number) => {
    const next = [...items]; [next[i], next[j]] = [next[j], next[i]];
    const map = [...identity]; map[i] = j; map[j] = i;
    onChange(next, map);
  };
  const remove = (i: number) => onChange(items.filter((_, k) => k !== i), identity.map((k) => (k === i ? -1 : k > i ? k - 1 : k)));
  return (
    <div className="space-y-2" data-testid={`list-${testid}`}>
      <Label className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label>
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-1">
          {marker && <span className="w-8 shrink-0 font-mono text-xs text-gold">{marker(i)}</span>}
          <Input data-testid={`${testid}-item-${i}`} value={it} onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)), identity)} />
          <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Remove" data-testid={`${testid}-remove-${i}`} onClick={() => remove(i)}><Trash2 /></Button>
        </div>
      ))}
      <Button size="sm" variant="outline" data-testid={`${testid}-add`} onClick={() => onChange([...items, ""], identity)}><Plus /> Add {placeholder ?? "item"}</Button>
    </div>
  );
}

export function SsicPicker({ onPick }: { onPick: (code: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const res = useQuery({ queryKey: ["ssic", q], queryFn: () => apiGet<SsicOut[]>(`/ssic?q=${encodeURIComponent(q)}`) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" data-testid="ssic-finder-open" />}><Search /> Find SSIC</DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>SSIC Finder</DialogTitle></DialogHeader>
        <Input autoFocus data-testid="ssic-search-input" placeholder="Search: awards, training, travel..." value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {(res.data ?? []).map((s) => (
            <button key={s.code} data-testid={`ssic-option-${s.code}`} onClick={() => { onPick(s.code); setOpen(false); }}
              className="flex w-full items-start gap-3 rounded-md p-2 text-left transition-colors hover:bg-accent">
              <span className="font-mono text-sm text-gold">{s.code}</span>
              <span className="text-sm"><span className="font-medium">{s.title}</span><br /><span className="text-xs text-muted-foreground">{s.series} - {s.reason}</span></span>
            </button>
          ))}
          {res.isError && <p className="text-sm text-muted-foreground">SSIC directory unavailable offline.</p>}
        </div>
        <Hint>Seed entries - confirm the code against SECNAV M-5210.2. If several codes could apply, choose the one matching the primary subject.</Hint>
      </DialogContent>
    </Dialog>
  );
}

export function HeaderSection({ doc, patch, beginner }: SectionProps) {
  const meta = TYPE_META[doc.doc_type];
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Service</Label>
        <Select value={doc.service} onValueChange={(v: string) => patch({ service: v as DocumentIn["service"] })}>
          <SelectTrigger data-testid="field-service" className="w-full"><SelectValue>{(v) => (v === "USN" ? "U.S. Navy" : "U.S. Marine Corps")}</SelectValue></SelectTrigger>
          <SelectContent><SelectItem value="USMC">U.S. Marine Corps</SelectItem><SelectItem value="USN">U.S. Navy</SelectItem></SelectContent>
        </Select>
      </div>
      {meta.letterhead && <LetterheadPicker doc={doc} patch={patch} />}
      {meta.letterhead && <ListEditor label="Letterhead lines (public information only)" testid="letterhead" items={doc.letterhead} placeholder="line" onChange={(items) => patch({ letterhead: items })} />}
      <div className="flex items-end gap-2">
        <div className="flex-1"><Field label="SSIC" id="ssic" value={doc.ssic} onChange={(v) => patch({ ssic: v })} placeholder="e.g. 1650" /></div>
        <SsicPicker onPick={(c) => patch({ ssic: c })} />
      </div>
      {beginner && <Hint>Standard Subject Identification Code - identifies the general subject category of official correspondence.</Hint>}
      {doc.doc_type !== "memo_mfr" && <Field label="Originator / office code" id="originator" value={doc.originator_code} onChange={(v) => patch({ originator_code: v })} placeholder="e.g. S-1" />}
      {doc.doc_type !== "memo_mfr" && <Field label="Serial number" id="serial" value={doc.serial} onChange={(v) => patch({ serial: v })} hint={beginner ? "Assigned through your administrative office. Do not invent a serial number - leave blank if none." : undefined} />}
      <Field label="Date" id="date" value={doc.date} onChange={(v) => patch({ date: v })} hint={beginner ? "Format: day, abbreviated month, two-digit year (5 Jan 26)." : undefined} />
    </div>
  );
}

export function AddressSection({ doc, patch, beginner }: SectionProps) {
  if (!TYPE_META[doc.doc_type].addressed) return <Hint>A Memorandum for the Record has no From/To lines.</Hint>;
  return (
    <div className="space-y-3">
      {doc.doc_type === "endorsement" && (
        <div className="grid grid-cols-[90px_1fr] gap-2">
          <div className="space-y-1">
            <Label className="text-xs uppercase tracking-wide text-muted-foreground">Endorsement</Label>
            <Input type="number" min={1} max={10} data-testid="field-endorsement-number" value={doc.endorsement_number} onChange={(e) => patch({ endorsement_number: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} />
          </div>
          <Field label="Basic letter identification" id="basic-letter" value={doc.basic_letter} onChange={(v) => patch({ basic_letter: v })} placeholder="e.g. Cpl Doe ltr 1500 of 2 Jan 26" />
        </div>
      )}
      <Field label="From" id="from" value={doc.sender} onChange={(v) => patch({ sender: v })} placeholder="e.g. Commanding Officer, [UNIT]" hint={beginner ? "Who is sending this - usually the title of the person or office, not a nickname." : undefined} />
      <Field label="To" id="to" value={doc.recipient} onChange={(v) => patch({ recipient: v })} hint={beginner ? "The action addressee - the person or office expected to act or decide." : undefined} />
      <ListEditor label="Via (routing, in order)" testid="via" items={doc.via} placeholder="Via addressee" marker={(i) => `(${i + 1})`} onChange={(items) => patch({ via: items })} />
      {beginner && <Hint>Via addressees are intermediate authorities who receive the letter first and normally forward it by endorsement. Routing is set by your command - this is not a universal requirement.</Hint>}
    </div>
  );
}

export function SubjectSection({ doc, patch, beginner }: SectionProps) {
  return (
    <div className="space-y-3">
      <Field label="Document title (for your files only)" id="title" value={doc.title} onChange={(v) => patch({ title: v })} />
      <Field label="Subject" id="subject" value={doc.subject} onChange={(v) => patch({ subject: v })} placeholder="REQUEST FOR ADJUSTMENT OF SCHOOL REPORTING DATE" hint={beginner ? "Short and specific. The engine prints it in ALL CAPS." : undefined} />
    </div>
  );
}

export function RefEnclSection({ doc, patch }: SectionProps) {
  const updateList = (kind: "ref" | "encl", items: string[], map: number[]) => {
    const removed = map.findIndex((m) => m === -1);
    if (removed >= 0) {
      const label = kind === "ref" ? `reference (${refLetter(removed)})` : `enclosure (${removed + 1})`;
      const rx = kind === "ref" ? new RegExp(`\\breferences?\\s*\\(${refLetter(removed)}\\)`, "i") : new RegExp(`\\benclosures?\\s*\\(${removed + 1}\\)`, "i");
      const hits = doc.paragraphs.map((p, i) => (rx.test(p.text) ? i + 1 : 0)).filter(Boolean);
      if (hits.length && !window.confirm(`Paragraph(s) ${hits.join(", ")} cite ${label}. Remove it anyway? You will need to edit those paragraphs.`)) return;
    }
    const paragraphs = doc.paragraphs.map((p) => ({ ...p, text: relabel(p.text, kind, map) }));
    patch(kind === "ref" ? { references: items, paragraphs } : { enclosures: items, paragraphs });
  };
  return (
    <div className="space-y-4">
      <ListEditor label="References" testid="ref" items={doc.references} placeholder="reference" marker={(i) => `(${refLetter(i)})`} onChange={(items, map) => updateList("ref", items, map)} />
      <Hint>Cite each as "reference (a)" in the body. Reordering updates the citations automatically. Add only publications you have verified - unverified entries are treated as user-provided.</Hint>
      <ListEditor label="Enclosures (non-sensitive titles only)" testid="encl" items={doc.enclosures} placeholder="enclosure" marker={(i) => `(${i + 1})`} onChange={(items, map) => updateList("encl", items, map)} />
    </div>
  );
}

export function BodySection({ doc, patch }: SectionProps) {
  const nums = numberParagraphs(doc.paragraphs);
  const set = (paragraphs: DocumentIn["paragraphs"]) => patch({ paragraphs });
  const ps = doc.paragraphs;
  return (
    <div className="space-y-3" data-testid="body-section">
      {ps.map((p, i) => (
        <div key={p.id} className="rounded-md border bg-card/60 p-2" style={{ marginLeft: `${p.level * 12}px` }} data-testid={`paragraph-${i}`}>
          <div className="mb-1 flex items-center gap-0.5">
            <span className="mr-auto font-mono text-sm text-gold" data-testid={`paragraph-number-${i}`}>{nums[i]}</span>
            <Button size="icon-xs" variant="ghost" aria-label="Promote" data-testid={`paragraph-promote-${i}`} disabled={p.level === 0} onClick={() => set(ps.map((q) => (q.id === p.id ? { ...q, level: q.level - 1 } : q)))}><ChevronLeft /></Button>
            <Button size="icon-xs" variant="ghost" aria-label="Demote" data-testid={`paragraph-demote-${i}`} disabled={p.level === 3} onClick={() => set(ps.map((q) => (q.id === p.id ? { ...q, level: q.level + 1 } : q)))}><ChevronRight /></Button>
            <Button size="icon-xs" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => { const n = [...ps]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set(n); }}><ArrowUp /></Button>
            <Button size="icon-xs" variant="ghost" aria-label="Move down" disabled={i === ps.length - 1} onClick={() => { const n = [...ps]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; set(n); }}><ArrowDown /></Button>
            <Button size="icon-xs" variant="ghost" aria-label="Merge with next" disabled={i === ps.length - 1} onClick={() => set(ps.flatMap((q, k) => (k === i ? [{ ...q, text: `${q.text} ${ps[i + 1].text}`.trim() }] : k === i + 1 ? [] : [q])))}><Merge /></Button>
            <Button size="icon-xs" variant="ghost" aria-label="Delete paragraph" data-testid={`paragraph-delete-${i}`} onClick={() => set(ps.filter((q) => q.id !== p.id))}><Trash2 /></Button>
          </div>
          <Textarea data-testid={`paragraph-text-${i}`} rows={3} value={p.text} onChange={(e) => set(ps.map((q) => (q.id === p.id ? { ...q, text: e.target.value } : q)))} />
          <div className="mt-1 flex gap-1">
            <Button size="xs" variant="ghost" data-testid={`paragraph-add-below-${i}`} onClick={() => set([...ps.slice(0, i + 1), { id: uid(), level: p.level, text: "" }, ...ps.slice(i + 1)])}><Plus /> Paragraph</Button>
            {p.level < 3 && <Button size="xs" variant="ghost" data-testid={`paragraph-add-sub-${i}`} onClick={() => set([...ps.slice(0, i + 1), { id: uid(), level: p.level + 1, text: "" }, { id: uid(), level: p.level + 1, text: "" }, ...ps.slice(i + 1)])}><Plus /> Subparagraphs</Button>}
          </div>
        </div>
      ))}
      <Button size="sm" variant="outline" data-testid="paragraph-add" onClick={() => set([...ps, { id: uid(), level: 0, text: "" }])}><Plus /> Add paragraph</Button>
      <Hint>Numbering (1. a. (1) (a)) is applied automatically - don't type numbers. Adding subparagraphs inserts two, because a single "a." without "b." is not allowed.</Hint>
    </div>
  );
}

export function SignatureSection({ doc, patch, beginner }: SectionProps) {
  const s = doc.signature;
  const set = (p: Partial<DocumentIn["signature"]>) => patch({ signature: { ...s, ...p } });
  return (
    <div className="space-y-3">
      <SignerPicker doc={doc} patch={patch} />
      <Field label="Signer name" id="sig-name" value={s.name} onChange={(v) => set({ name: v })} placeholder="e.g. J. A. SMITH" hint={beginner ? "Typed signature block only - The Adjutant never creates or imitates a signature." : undefined} />
      <Field label="Title / capacity (optional)" id="sig-title" value={s.title} onChange={(v) => set({ title: v })} placeholder="e.g. Commanding Officer" />
      <label className="flex items-center gap-2 text-sm"><Checkbox data-testid="sig-acting" checked={s.acting} onCheckedChange={(c) => set({ acting: !!c })} /> Signing in an acting capacity</label>
      <label className="flex items-center gap-2 text-sm"><Checkbox data-testid="sig-by-direction" checked={s.by_direction} onCheckedChange={(c) => set({ by_direction: !!c, by_direction_confirmed: false })} /> Sign "By direction"</label>
      {s.by_direction && (
        <label className="ml-6 flex items-start gap-2 text-sm text-warn"><Checkbox data-testid="sig-by-direction-confirm" checked={s.by_direction_confirmed} onCheckedChange={(c) => set({ by_direction_confirmed: !!c })} /> I confirm the signer holds written "By direction" authority. (Omitted from the document until confirmed.)</label>
      )}
      <ListEditor label="Copy to" testid="copy" items={doc.copy_to} placeholder="copy-to recipient" onChange={(items) => patch({ copy_to: items })} />
    </div>
  );
}

export const SECTIONS = [
  { id: "header", title: "Letterhead & identification", C: HeaderSection },
  { id: "address", title: "From / To / Via", C: AddressSection },
  { id: "subject", title: "Subject", C: SubjectSection },
  { id: "refs", title: "References & enclosures", C: RefEnclSection },
  { id: "body", title: "Body paragraphs", C: BodySection },
  { id: "signature", title: "Signature & copies", C: SignatureSection },
] as const;
