import { redPenGate } from "@/lib/redpenGate";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, History, Loader2, Maximize2, Minimize2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import DocPreview from "@/components/DocPreview";
import { SECTIONS } from "@/components/DocFields";
import { Chat, RedPen, RewriteTool } from "@/components/Panels";
import { MemberGate } from "@/components/AppShell";
import { apiBlob, apiGet, apiPost, apiPut, downloadBlob, errorMessage } from "@/lib/api";
import { GUIDED_PATH, inspect, newDoc, statusFromInspection, STATUS_LABEL, TYPE_META, withDefaultLetterhead } from "@/lib/engine";
import { loadDraft, saveDraft, useAccess, usePrefs, useProfile } from "@/lib/store";
import { unitDefault, useUnits } from "@/components/Units";
import type { Doc, DocType, DocumentIn, DocumentVersion } from "@/lib/types";

const strip = (d: Doc | DocumentIn): DocumentIn => {
  const { id: _i, user_id: _u, version: _v, kb_version: _k, created_at: _c, updated_at: _up, ...rest } = d as Doc;
  return rest;
};

function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}

// Scales the true-size 8.5in page to fit its column without changing the document's layout.
function FitPaper({ doc }: { doc: DocumentIn }) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setZoom(Math.min(1, (e.contentRect.width - 16) / 816)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="bg-surface p-4 md:p-6">
      <div ref={ref} className="w-full"><div style={{ zoom }}><DocPreview doc={doc} /></div></div>
      {zoom < 1 && <p className="mt-2 text-center text-xs text-muted-foreground">Shown at {Math.round(zoom * 100)}% - exports are true size.</p>}
    </div>
  );
}

export default function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const access = useAccess();
  const prefs = usePrefs();
  const remote = useQuery({ queryKey: ["doc", id], queryFn: () => apiGet<Doc>(`/documents/${id}`), enabled: !!id && access.paid });
  const [doc, setDoc] = useState<DocumentIn>(() => loadDraft() ?? newDoc("naval_letter"));
  const [dirty, setDirty] = useState(false);
  const [focus, setFocus] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [exportFmt, setExportFmt] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState("doc");
  const desktop = useMedia("(min-width: 1024px)");

  useEffect(() => { if (remote.data) { setDoc(strip(remote.data)); setDirty(false); } }, [remote.data]);
  const profile = useProfile(access.signedIn);
  const units = useUnits();
  useEffect(() => { if ((profile.data || units.data) && !id) setDoc((d) => withDefaultLetterhead(d, profile.data, unitDefault(units.data)) ?? d); }, [profile.data, units.data, id]);
  useEffect(() => { if (!id) saveDraft(doc); }, [doc, id]);

  const update = (d: DocumentIn) => { setDoc(d); setDirty(true); };
  const patch = (p: Partial<DocumentIn>) => update({ ...doc, ...p });
  const report = useMemo(() => inspect(doc), [doc]);
  const versions = useQuery({ queryKey: ["versions", id], queryFn: () => apiGet<DocumentVersion[]>(`/documents/${id}/versions`), enabled: !!id && access.paid });

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...doc, review_status: doc.review_status === "user_reviewed" ? "user_reviewed" : statusFromInspection(report) };
      return id ? apiPut<Doc>(`/documents/${id}`, body) : apiPost<Doc>("/documents", body);
    },
    onSuccess: (d) => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["versions", d.id] });
      toast.success("Saved to My Documents");
      if (!id) nav(`/editor/${d.id}`, { replace: true });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const doExport = async (fmt: string) => {
    setExportFmt(null);
    try {
      let docId = id;
      if (!(await redPenGate(doc))) return;
      if (!docId || dirty) docId = (await save.mutateAsync()).id;
      const blob = await apiBlob(`/documents/${docId}/export/${fmt}`);
      downloadBlob(blob, `${doc.title.replace(/[^A-Za-z0-9_-]+/g, "_") || "document"}.${fmt}`);
      toast.success(`${fmt.toUpperCase()} downloaded`);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const requestExport = (fmt: string) => (report.issues.some((i) => i.id === "placeholders") ? setExportFmt(fmt) : doExport(fmt));
  const previewPdf = async () => {
    try {
      let docId = id;
      if (!docId || dirty) docId = (await save.mutateAsync()).id;
      setPdfUrl(URL.createObjectURL(await apiBlob(`/documents/${docId}/export/pdf`)));
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const left = (
    <div className="space-y-6 p-4">
      <div className="space-y-1">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Document type</p>
        <Select value={doc.doc_type} onValueChange={(v: string) => { if (window.confirm("Switch type? Your fields are kept; the layout changes.")) patch({ doc_type: v as DocType }); }}>
          <SelectTrigger data-testid="editor-doc-type" className="w-full"><SelectValue>{(v) => TYPE_META[v as DocType]?.label}</SelectValue></SelectTrigger>
          <SelectContent>{(Object.keys(TYPE_META) as DocType[]).filter((t) => !GUIDED_PATH[t]).map((t) => <SelectItem key={t} value={t}>{TYPE_META[t].label}</SelectItem>)}</SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">Governing: {TYPE_META[doc.doc_type].authority}</p>
      </div>
      {SECTIONS.map(({ id: sid, title, C }) => (
        <section key={sid} id={`sec-${sid}`} className="space-y-3 border-t pt-4">
          <h3 className="text-sm font-semibold">{title}</h3>
          <C doc={doc} patch={patch} beginner={prefs.mode === "beginner"} />
        </section>
      ))}
    </div>
  );

  const right = (
    <Tabs defaultValue="redpen" className="p-4">
      <TabsList className="w-full"><TabsTrigger value="redpen" data-testid="editor-tab-redpen">Red Pen</TabsTrigger><TabsTrigger value="ai" data-testid="editor-tab-ai">AI</TabsTrigger><TabsTrigger value="export" data-testid="editor-tab-export">Export</TabsTrigger></TabsList>
      <TabsContent value="redpen" className="pt-3"><RedPen doc={doc} onChange={update} /></TabsContent>
      <TabsContent value="ai" className="space-y-5 pt-3">
        <MemberGate feature="AI writing assistance">
          <div><h4 className="mb-2 text-sm font-semibold">Revise a paragraph</h4><RewriteTool doc={doc} onChange={update} /></div>
          <div><h4 className="mb-2 text-sm font-semibold">Ask the Adjutant about this document</h4>
            <Chat compact context={JSON.stringify({ type: doc.doc_type, subject: doc.subject, paragraphs: doc.paragraphs.map((p) => p.text) })}
              suggestions={["What information is this document still missing?", "Suggest three concise subject lines.", "What would a commanding officer ask after reading this?"]} /></div>
        </MemberGate>
      </TabsContent>
      <TabsContent value="export" className="space-y-3 pt-3">
        <MemberGate feature="Saving and Word/PDF export">
          <Button className="w-full" onClick={() => requestExport("docx")} data-testid="export-docx"><Download /> Editable Word (.docx)</Button>
          <Button className="w-full" variant="outline" onClick={() => requestExport("pdf")} data-testid="export-pdf"><Download /> PDF</Button>
          <Button className="w-full" variant="outline" onClick={previewPdf} data-testid="export-pdf-preview"><FileText /> Preview PDF</Button>
          <Button className="w-full" variant="ghost" onClick={() => requestExport("txt")} data-testid="export-txt">Plain text (.txt)</Button>
          <p className="text-xs text-muted-foreground">Exports are generated by the deterministic formatting engine: US Letter, 1-inch margins, Times New Roman 12 pt, native Word numbering, continuation subject line and page numbers from page 2. No branding is added.</p>
          {id && (
            <div className="space-y-2 border-t pt-3">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold"><History className="size-4" /> Saved versions</h4>
              {(versions.data ?? []).length === 0 && <p className="text-xs text-muted-foreground">Previous versions appear here after each save.</p>}
              {(versions.data ?? []).slice(0, 8).map((v) => (
                <div key={v.version} className="flex items-center justify-between text-xs">
                  <span>v{v.version} · {new Date(v.saved_at).toLocaleString()}</span>
                  <Button size="xs" variant="ghost" data-testid={`version-restore-${v.version}`} onClick={async () => {
                    try { const d = await apiPost<Doc>(`/documents/${id}/versions/${v.version}/restore`); setDoc(strip(d)); setDirty(false); qc.invalidateQueries({ queryKey: ["versions", id] }); toast.success(`Restored v${v.version} (current saved as a version)`); } catch (e) { toast.error(errorMessage(e)); }
                  }}>Restore</Button>
                </div>
              ))}
            </div>
          )}
          <div className="border-t pt-3">
            <Button size="sm" variant="outline" className="w-full" data-testid="mark-reviewed" onClick={() => { patch({ review_status: "user_reviewed" }); toast("Marked as reviewed by you (not an official approval). Save to keep."); }}>Mark as reviewed by me</Button>
          </div>
        </MemberGate>
      </TabsContent>
    </Tabs>
  );

  const center = <FitPaper doc={doc} />;

  return (
    <div className="flex h-[calc(100vh-60px)] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <span className="max-w-[40ch] truncate font-medium" data-testid="editor-title">{doc.title}</span>
        <Badge variant="outline" data-testid="editor-status">{STATUS_LABEL[statusFromInspection(report)]}</Badge>
        <Badge variant="secondary">Draft - not approved correspondence</Badge>
        {!id && !access.paid && <Badge variant="outline" className="text-warn">Preview only - kept in this browser</Badge>}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setFocus(!focus)} data-testid="editor-focus-toggle" className="hidden lg:inline-flex">{focus ? <Minimize2 /> : <Maximize2 />} {focus ? "Panels" : "Focus"}</Button>
          {access.paid
            ? <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending} data-testid="editor-save">{save.isPending ? <Loader2 className="animate-spin" /> : <Save />} {dirty || !id ? "Save" : "Saved"}</Button>
            : <Link to={access.signedIn ? "/membership" : "/sign-up"} className={buttonVariants({ size: "sm" })} data-testid="editor-join">Join to save & export</Link>}
        </div>
      </div>
      {remote.isLoading && id && <p className="p-4 text-sm text-muted-foreground">Loading document...</p>}
      {desktop ? (
        <div className={`grid min-h-0 flex-1 ${focus ? "grid-cols-[1fr]" : "grid-cols-[340px_1fr_380px]"}`}>
          {!focus && <aside className="overflow-y-auto border-r" aria-label="Document fields">{left}</aside>}
          <div className="overflow-y-auto">{center}</div>
          {!focus && <aside className="overflow-y-auto border-l" aria-label="Inspector and tools">{right}</aside>}
        </div>
      ) : (
        <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(String(v))} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="mx-4 mt-2 w-auto"><TabsTrigger value="fields" data-testid="mobile-tab-fields">Fields</TabsTrigger><TabsTrigger value="doc" data-testid="mobile-tab-doc">Document</TabsTrigger><TabsTrigger value="tools" data-testid="mobile-tab-tools">Review & Export</TabsTrigger></TabsList>
          <TabsContent value="fields" className="overflow-y-auto">{left}</TabsContent>
          <TabsContent value="doc" className="overflow-auto">{center}</TabsContent>
          <TabsContent value="tools" className="overflow-y-auto">{right}</TabsContent>
        </Tabs>
      )}
      <Dialog open={!!exportFmt} onOpenChange={(o) => !o && setExportFmt(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Unresolved placeholders remain</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This document still contains bracketed placeholders such as [CONFIRM RECIPIENT]. They will be exported as-is and must be resolved before signature.</p>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setExportFmt(null)}>Go back</Button><Button data-testid="export-confirm" onClick={() => exportFmt && doExport(exportFmt)}>Export anyway</Button></div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!pdfUrl} onOpenChange={(o) => !o && setPdfUrl(null)}>
        <DialogContent className="max-w-4xl"><DialogHeader><DialogTitle>PDF preview</DialogTitle></DialogHeader>
          {pdfUrl && <iframe src={pdfUrl} title="PDF preview" className="h-[75vh] w-full rounded border" data-testid="pdf-preview-frame" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
