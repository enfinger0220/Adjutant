import { useEffect, useState } from "react";
import { DriveSettings } from "@/components/StaffPaper";
import { LetterheadSettings } from "@/components/Letterheads";
import { SignerSettings, UnitSettings } from "@/components/Units";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SignIn, SignUp, useAuth } from "@clerk/react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DISCLAIMER, Logo, PageHeader } from "@/components/AppShell";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { setPrefs, useAccess, useMembership, usePrefs, useProfile } from "@/lib/store";
import type { AdminUsers, AuditRow, CheckoutOut, CorrectionRow, KB, Profile, Rule, StatusOut } from "@/lib/types";
import { cn } from "@/lib/utils";

function Seg<T extends string>({ value, options, onChange, testid }: { value: T; options: [T, string][]; onChange: (v: T) => void; testid: string }) {
  return (
    <div className="inline-flex rounded-md border p-0.5" role="radiogroup">
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={value === v} data-testid={`${testid}-${v}`} onClick={() => onChange(v)}
          className={cn("rounded px-3 py-1.5 text-sm transition-colors", value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{l}</button>
      ))}
    </div>
  );
}

function ProfileForm() {
  const qc = useQueryClient();
  const p = useProfile(true);
  const [f, setF] = useState<Profile | null>(null);
  useEffect(() => { if (p.data) setF(p.data); }, [p.data]);
  const save = useMutation({ mutationFn: (b: Profile) => apiPut<Profile>("/me/profile", b), onSuccess: () => { qc.invalidateQueries({ queryKey: ["profile"] }); toast.success("Command profile saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  if (!f) return <div className="h-20 animate-pulse rounded bg-muted" />;
  const field = (k: keyof Profile, label: string) => (
    <div className="space-y-1"><Label className="text-xs text-muted-foreground">{label}</Label>
      <Input data-testid={`profile-${k}`} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
  );
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {field("greeting", "Greeting (e.g. Welcome back, Marine.)")}
      {field("sender", "Default From line")}
      {field("originator_code", "Office code")}
      {field("signer_name", "Signer name")}
      {field("signer_title", "Signer title")}
      <div className="space-y-1 md:col-span-2"><Label className="text-xs text-muted-foreground">Letterhead lines (public information only, one per line)</Label>
        <textarea className="w-full rounded-md border bg-transparent p-2 text-sm" rows={3} data-testid="profile-letterhead" value={f.letterhead.join("\n")} onChange={(e) => setF({ ...f, letterhead: e.target.value.split("\n") })} /></div>
      <Button className="w-fit" onClick={() => save.mutate({ ...f, letterhead: f.letterhead.filter((l) => l.trim()) })} data-testid="profile-save">Save profile</Button>
    </div>
  );
}

export function Settings() {
  const prefs = usePrefs();
  const access = useAccess();
  const mem = useMembership(access.signedIn);
  const portal = useMutation({ mutationFn: () => apiPost<{ url: string }>("/billing/portal", { origin_url: window.location.origin }), onSuccess: (r) => { window.location.href = r.url; }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Settings" title="Preferences, profile & privacy" />
      <section className="space-y-4 rounded-xl border bg-card p-6">
        <h2 className="font-semibold">Display & accessibility</h2>
        <div className="flex flex-wrap items-center gap-3"><span className="w-32 text-sm">Theme</span><Seg testid="settings-theme" value={prefs.theme} options={[["dark", "Dark"], ["light", "Light"], ["hc", "High contrast"]]} onChange={(v) => setPrefs({ theme: v })} /></div>
        <div className="flex flex-wrap items-center gap-3"><span className="w-32 text-sm">Text size</span><Seg testid="settings-text" value={prefs.textSize} options={[["md", "Default"], ["lg", "Large"], ["xl", "Extra large"]]} onChange={(v) => setPrefs({ textSize: v })} /></div>
        <div className="flex flex-wrap items-center gap-3"><span className="w-32 text-sm">Experience</span><Seg testid="settings-mode" value={prefs.mode} options={[["beginner", "Beginner (explanations)"], ["expert", "Expert (fewer prompts)"]]} onChange={(v) => setPrefs({ mode: v })} /></div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={prefs.reducedMotion} onCheckedChange={(c) => setPrefs({ reducedMotion: !!c })} data-testid="settings-reduced-motion" /> Reduce motion</label>
      </section>
      {access.signedIn && (
        <section className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="font-semibold">Command profile</h2>
          <p className="text-xs text-muted-foreground">Optional and public information only. Never enter nonpublic locations or sensitive details.</p>
          <ProfileForm />
        </section>
      )}
      {access.signedIn && (
        <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="settings-membership">
          <h2 className="font-semibold">Membership</h2>
          <p className="text-sm">Status: <Badge variant="outline">{mem.data?.status ?? "..."}</Badge>
            {mem.data?.trial_end && <span className="ml-2 text-muted-foreground">Free month ends {new Date(mem.data.trial_end).toLocaleDateString()}</span>}</p>
          {mem.data?.active ? <Button variant="outline" onClick={() => portal.mutate()} data-testid="settings-manage-billing">Manage billing or cancel</Button> : <Link to="/membership" className={buttonVariants()}>Become a member</Link>}
        </section>
      )}
      {access.signedIn && <LetterheadSettings />}
      {access.signedIn && <UnitSettings />}
      {access.signedIn && <SignerSettings />}
      {access.paid && <DriveSettings />}
      {access.signedIn && (
        <section className="space-y-3 rounded-xl border bg-card p-6">
          <h2 className="font-semibold">Privacy controls</h2>
          <p className="text-sm text-muted-foreground">Formatting, numbering, inspection and SSIC search run in your browser. Saved documents are stored in the cloud; AI features send text to an external AI provider. Your documents are never used for AI training or sold.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" data-testid="privacy-export" onClick={async () => { try { const d = await apiGet<unknown>("/me/export"); downloadBlob(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }), "adjutant-data.json"); } catch (e) { toast.error(errorMessage(e)); } }}>Export my data</Button>
            <Button variant="destructive" data-testid="privacy-delete" onClick={async () => { if (!window.confirm("Permanently delete all your saved documents, versions, chats and profile?")) return; try { await apiDelete("/me/data"); toast.success("Your data was deleted"); } catch (e) { toast.error(errorMessage(e)); } }}>Delete my data</Button>
          </div>
          <p className="text-xs text-muted-foreground">To delete the sign-in account itself, use "Manage account" in the user menu.</p>
        </section>
      )}
    </div>
  );
}

export function Membership() {
  const access = useAccess();
  const mem = useMembership(access.signedIn);
  const [params] = useSearchParams();
  const checkout = useMutation({ mutationFn: () => apiPost<CheckoutOut>("/billing/checkout", { origin_url: window.location.origin }), onSuccess: (r) => { window.location.href = r.checkout_url; }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Membership" title="Everything you need to finish the job" sub="Guests can explore the builder and preview. Members save, export, inspect uploads and use the AI Adjutant." />
      {params.get("canceled") && <p className="mb-4 rounded-md border border-warn/40 bg-warn/5 p-3 text-sm">Checkout was canceled. No charge was made.</p>}
      <div className="rounded-2xl border border-gold/40 bg-card p-8" data-testid="membership-card">
        <div className="flex flex-wrap items-end gap-6">
          <div><p className="text-sm text-muted-foreground">Today</p><p className="text-4xl font-semibold">$9.99</p><p className="text-xs text-muted-foreground">one-time sign-up fee</p></div>
          <div><p className="text-sm text-muted-foreground">Month 1</p><p className="text-4xl font-semibold text-ok">Free</p></div>
          <div><p className="text-sm text-muted-foreground">Then</p><p className="text-4xl font-semibold">$4.99<span className="text-base text-muted-foreground">/mo</span></p><p className="text-xs text-muted-foreground">billed automatically, cancel anytime</p></div>
        </div>
        <ul className="mt-6 grid gap-2 text-sm md:grid-cols-2">
          {["Save documents with version history", "Genuine editable Word (.docx) and PDF export", "AI drafting, rewriting and Ask the Adjutant", "DOCX upload & repair with The Red Pen", "Command profiles and reusable defaults", "Data export and deletion at any time"].map((f) => <li key={f} className="flex gap-2"><CheckCircle2 className="size-4 shrink-0 text-ok" /> {f}</li>)}
        </ul>
        <div className="mt-8">
          {!access.signedIn ? <Link to="/sign-up" className={buttonVariants({ size: "lg" })} data-testid="membership-signup">Create account to join</Link>
            : mem.data?.active ? <p className="flex items-center gap-2 text-ok" data-testid="membership-active"><CheckCircle2 /> Your membership is {mem.data.status}.</p>
            : <Button size="lg" onClick={() => checkout.mutate()} disabled={checkout.isPending} data-testid="membership-checkout">{checkout.isPending && <Loader2 className="animate-spin" />} Join for $9.99 today</Button>}
          <p className="mt-3 text-xs text-muted-foreground">Payments are processed securely by Stripe. You will be charged $9.99 now and $4.99 every month starting 30 days after sign-up unless you cancel.</p>
        </div>
      </div>
    </div>
  );
}

export function MembershipSuccess() {
  const [params] = useSearchParams();
  const { isSignedIn } = useAuth();
  const qc = useQueryClient();
  const sid = params.get("session_id") ?? "";
  const [tries, setTries] = useState(0);
  const st = useQuery({ queryKey: ["checkout", sid, tries], queryFn: () => apiGet<StatusOut>(`/billing/status/${sid}`), enabled: !!sid && !!isSignedIn });
  const paid = st.data?.payment_status === "paid";
  useEffect(() => {
    if (paid) { qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["membership"] }); return; }
    if (st.data && tries < 10) { const t = setTimeout(() => setTries(tries + 1), 2000); return () => clearTimeout(t); }
  }, [st.data, paid, tries, qc]);
  return (
    <div className="mx-auto max-w-lg py-10 text-center" data-testid="membership-success">
      {paid ? <><CheckCircle2 className="mx-auto size-12 text-ok" /><h1 className="mt-4 text-2xl font-semibold">Welcome aboard.</h1><p className="mt-2 text-muted-foreground">Your membership is active. Your first month is free.</p><Link to="/" className={`${buttonVariants()} mt-6`}>Start writing</Link></>
        : st.data?.payment_status === "expired" ? <p>This checkout session expired. <Link to="/membership" className="text-gold">Try again</Link></p>
        : <><Loader2 className="mx-auto size-10 animate-spin text-gold" /><p className="mt-4 text-muted-foreground">Confirming your payment...</p></>}
    </div>
  );
}

export function Admin() {
  const qc = useQueryClient();
  const access = useAccess();
  const users = useQuery({ queryKey: ["admin-users"], queryFn: () => apiGet<AdminUsers>("/users"), enabled: access.isAdmin });
  const kb = useQuery({ queryKey: ["kb"], queryFn: () => apiGet<KB>("/kb") });
  const audit = useQuery({ queryKey: ["audit"], queryFn: () => apiGet<AuditRow[]>("/admin/audit"), enabled: access.isAdmin });
  const corr = useQuery({ queryKey: ["corrections"], queryFn: () => apiGet<CorrectionRow[]>("/admin/corrections"), enabled: access.isAdmin });
  const role = useMutation({ mutationFn: (v: { id: string; role: string }) => apiPatch(`/users/${v.id}/role`, { role: v.role }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-users"] }); qc.invalidateQueries({ queryKey: ["audit"] }); }, onError: (e) => toast.error(errorMessage(e)) });
  const rule = useMutation({ mutationFn: (v: { id: string; status: string }) => apiPatch<Rule>(`/admin/rules/${v.id}`, { status: v.status }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["kb"] }); qc.invalidateQueries({ queryKey: ["audit"] }); toast.success("Review status recorded"); }, onError: (e) => toast.error(errorMessage(e)) });
  if (!access.loaded) return <div className="h-24 animate-pulse rounded bg-muted" />;
  if (!access.isAdmin) return <p data-testid="admin-denied">Administrators only.</p>;
  const STATUSES = ["awaiting_review", "identified", "ingested", "reviewed", "converted", "templated", "tested", "approved"];
  const counts = STATUSES.map((s) => [s, (kb.data?.rules ?? []).filter((r) => r.status === s).length] as const);
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Administrator" title="Regulatory review & users" sub="Rules become verified only when a qualified reviewer approves them here. Every change is audited." />
      <section data-testid="admin-completeness"><h2 className="mb-3 font-semibold">Regulatory completeness</h2>
        <div className="flex flex-wrap gap-2">{counts.map(([s, n]) => <Badge key={s} variant="outline">{s.replace("_", " ")}: {n}</Badge>)}</div></section>
      <section><h2 className="mb-3 font-semibold">Formatting rule review queue</h2>
        <Table><TableHeader><TableRow><TableHead>Rule</TableHead><TableHead>Requirement</TableHead><TableHead>Source</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>{(kb.data?.rules ?? []).map((r) => (
            <TableRow key={r.id}><TableCell className="font-mono text-xs">{r.id}</TableCell><TableCell className="max-w-sm whitespace-normal text-sm">{r.requirement}</TableCell><TableCell className="text-xs">{r.source}</TableCell>
              <TableCell><Select value={r.status} onValueChange={(v: string) => rule.mutate({ id: r.id, status: v })}><SelectTrigger size="sm" className="w-40" data-testid={`admin-rule-${r.id}`}><SelectValue /></SelectTrigger><SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></TableCell></TableRow>
          ))}</TableBody></Table></section>
      <section><h2 className="mb-3 font-semibold">Users</h2>
        <Table><TableHeader><TableRow><TableHead>Email</TableHead><TableHead>Membership</TableHead><TableHead>Role</TableHead></TableRow></TableHeader>
          <TableBody>{(users.data?.users ?? []).map((u) => (
            <TableRow key={u.user_id}><TableCell>{u.email || u.user_id}</TableCell><TableCell>{u.sub_status ?? "none"}</TableCell>
              <TableCell><Select value={u.role} onValueChange={(v: string) => role.mutate({ id: u.user_id, role: v })}><SelectTrigger size="sm" className="w-32"><SelectValue /></SelectTrigger><SelectContent>{(users.data?.roles ?? []).map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></TableCell></TableRow>
          ))}</TableBody></Table></section>
      <section><h2 className="mb-3 font-semibold">Submitted corrections</h2>
        {(corr.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : (corr.data ?? []).map((c, i) => <div key={i} className="border-t py-2 text-sm"><b>{c.topic}</b> - {c.detail} <span className="text-muted-foreground">{c.source}</span></div>)}</section>
      <section><h2 className="mb-3 font-semibold">Audit log</h2>
        {(audit.data ?? []).map((a, i) => <div key={i} className="border-t py-1.5 font-mono text-xs">{new Date(a.at).toLocaleString()} · {a.actor.slice(0, 12)} · {a.action}</div>)}</section>
    </div>
  );
}

const STATUS_ROWS: [string, string][] = [
  ["Branding, homepage, guest preview", "Functional"], ["Standard naval letter, memoranda, LOA, appointment, endorsement builders", "Functional - awaiting regulatory review"],
  ["Deterministic paragraph numbering & renumbering", "Functional"], ["Reference/enclosure manager with in-text relabeling", "Functional"],
  ["Signature block builder (By direction gated by confirmation)", "Functional - awaiting regulatory review"], ["DOCX export (native Word numbering, continuation header, page numbers)", "Functional - awaiting Word verification"],
  ["PDF export", "Functional - awaiting visual regression review"], ["Red Pen inspector (local, deterministic)", "Functional - partial rule coverage"],
  ["SSIC finder", "Partially implemented - seed directory, not full SECNAV M-5210.2"], ["AI assistant, recommendation, drafting, rewrite (Gemini 3 Flash)", "Functional"],
  ["Upload & repair (.txt, .docx, pasted text)", "Functional - PDF/image upload not yet implemented"], ["Authoritative source registry & admin rule review", "Functional - no rules approved yet"],
  ["Membership billing (Stripe)", "Functional when the owner's Stripe key is configured"], ["Full manual ingestion / regulatory coverage matrix", "Blocked by missing verified source material"],
  ["Decision papers", "Functional - command-specific format, verify locally"], ["Bulk Letters of Appreciation (CSV to ZIP of DOCX)", "Functional"],
  ["LOI, OPORD workspace, awards center, PA products", "Not yet implemented (Phase 3)"], ["Routing builder, packages, collaboration", "Not yet implemented (Phase 4)"],
  ["Offline PWA mode, voice input", "Not yet implemented"],
];

export function Status() {
  return (
    <div><PageHeader eyebrow="Honest backlog" title="Development status" sub="What works today, and what does not yet. No completion statistics are estimated." />
      <Table><TableHeader><TableRow><TableHead>Deliverable</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>{STATUS_ROWS.map(([d, s]) => <TableRow key={d}><TableCell className="whitespace-normal">{d}</TableCell><TableCell className={cn("whitespace-normal text-sm", s.startsWith("Functional") ? "text-ok" : s.startsWith("Not") || s.startsWith("Blocked") ? "text-muted-foreground" : "text-warn")}>{s}</TableCell></TableRow>)}</TableBody></Table>
    </div>
  );
}

export function Legal() {
  const { page } = useParams();
  const privacy = page === "privacy";
  return (
    <div className="prose-sm max-w-3xl space-y-4">
      <PageHeader title={privacy ? "Privacy policy" : "Terms of service"} />
      <p className="text-sm text-muted-foreground">{DISCLAIMER}</p>
      {privacy ? (
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li>We store your account email, preferences, command profile and saved drafts. Payment details are held by Stripe, not by us.</li>
          <li>Text you send to AI features is processed by an external AI provider. Documents are never sold or used to train AI.</li>
          <li>You can export or delete your data in Settings at any time.</li>
          <li>We never request CAC credentials, EDIPIs, SSNs, official military email, medical or personnel records.</li>
        </ul>
      ) : (
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li>Membership: $9.99 one-time sign-up fee, first month free, then $4.99/month until canceled. Cancel anytime from Settings.</li>
          <li>Generated documents are drafts. You remain responsible for verification, routing and signature through authorized procedures.</li>
          <li>You may not enter classified information, CUI or other restricted government information.</li>
        </ul>
      )}
    </div>
  );
}

export function AuthPage({ mode }: { mode: "in" | "up" }) {
  return (
    <div className="grid min-h-[70vh] items-center gap-10 lg:grid-cols-2">
      <div className="hidden space-y-4 lg:flex lg:flex-col">
        <Logo className="size-16" />
        <h1 className="text-4xl font-semibold tracking-tight">Military correspondence. Mastered.</h1>
        <p className="text-muted-foreground">From rough draft to ready for signature.</p>
      </div>
      <div className="flex items-center justify-center">
        {mode === "in" ? <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /> : <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />}
      </div>
    </div>
  );
}
