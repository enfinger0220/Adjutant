import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudUpload, ExternalLink, FileWarning, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiDelete, apiGet, apiPost, errorMessage } from "@/lib/api";
import type { Doc, DocumentIn, DriveConnect, DriveStatus, DriveUpload, PageCount } from "@/lib/types";

/** Page count of the draft as the PDF export will lay it out (debounced). */
export function usePageCount(doc: DocumentIn, enabled: boolean) {
  const body = JSON.stringify(doc);
  const [key, setKey] = useState(body);
  useEffect(() => { const t = setTimeout(() => setKey(body), 600); return () => clearTimeout(t); }, [body]);
  return useQuery({ queryKey: ["page-count", key], queryFn: () => apiPost<PageCount>("/documents/page-count", JSON.parse(key)), enabled, staleTime: 60_000 });
}

export function OnePageNotice({ pages }: { pages?: number }) {
  if (!pages || pages <= 1) return null;
  return (
    <div className="flex gap-3 rounded-lg border border-warn/50 bg-warn/10 p-4 text-sm" data-testid="one-page-warning" role="alert">
      <FileWarning className="mt-0.5 size-4 shrink-0 text-warn" />
      <div><p className="font-medium">This paper runs {pages} pages.</p>
        <p className="text-muted-foreground">Many commands limit staff papers to one page. Tighten the discussion or move detail to an enclosure. You can still export it.</p></div>
    </div>
  );
}

/** Confirm before exporting a paper that exceeds one page. Returns false to cancel. */
export const confirmLength = (pages?: number) =>
  !pages || pages <= 1 || window.confirm(`This paper runs ${pages} pages, and many commands limit it to one page.\n\nExport anyway?`);

function useDrive() {
  return useQuery({ queryKey: ["drive-status"], queryFn: () => apiGet<DriveStatus>("/drive/status"), retry: 1 });
}

async function startConnect(returnTo: string) {
  try {
    const r = await apiGet<DriveConnect>(`/drive/connect?return_to=${encodeURIComponent(returnTo)}`);
    window.location.href = r.authorization_url;
  } catch (e) { toast.error(errorMessage(e)); }
}

const DRIVE_MSG: Record<string, [string, boolean]> = {
  connected: ["Google Drive connected", true], cancelled: ["Google Drive connection was cancelled", false],
  failed: ["Google Drive connection failed. Try again.", false], scope: ["Allow file access so The Adjutant can save into your Drive", false],
  expired: ["The Google Drive sign-in expired. Try again.", false],
};

/** Shows the result of the Google sign-in round trip once, then removes it from the URL. */
function useDriveReturn() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const v = params.get("drive");
  useEffect(() => {
    if (!v) return;
    const m = DRIVE_MSG[v];
    if (m) (m[1] ? toast.success : toast.error)(m[0]);
    qc.invalidateQueries({ queryKey: ["drive-status"] });
    params.delete("drive"); setParams(params, { replace: true });
  }, [v, params, setParams, qc]);
}

/** "Save to Google Drive" for staff papers: saves the paper, then uploads the export to the member's own Drive. */
export function DriveSave({ save, pages, testid }: { save: () => Promise<Doc>; pages?: number; testid: string }) {
  useDriveReturn();
  const drive = useDrive();
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<DriveUpload | null>(null);
  if (drive.isLoading) return null;
  const st = drive.data;
  if (!st?.configured) return <p className="text-xs text-muted-foreground" data-testid={`${testid}-drive-unavailable`}>Saving to Google Drive is not set up yet.</p>;
  if (!st.connected) return (
    <Button variant="outline" onClick={() => startConnect(window.location.pathname)} data-testid={`${testid}-drive-connect`}><CloudUpload /> Connect Google Drive</Button>
  );
  const upload = async (fmt: "docx" | "pdf") => {
    if (!confirmLength(pages)) return;
    setBusy(fmt);
    try {
      const d = await save();
      const r = await apiPost<DriveUpload>(`/drive/upload/${d.id}/${fmt}`);
      setLast(r); toast.success(`Saved to Google Drive / ${r.folder}`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <div className="space-y-2" data-testid={`${testid}-drive`}>
      <div className="flex flex-wrap gap-2">
        {(["docx", "pdf"] as const).map((f) => (
          <Button key={f} variant="outline" disabled={!!busy} onClick={() => upload(f)} data-testid={`${testid}-drive-${f}`}>
            {busy === f ? <Loader2 className="animate-spin" /> : <CloudUpload />} Drive ({f === "docx" ? "Word" : "PDF"})</Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Saves to the "{st.folder}" folder in {st.email || "your Google Drive"}.</p>
      {last?.web_link && <a href={last.web_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-gold underline" data-testid={`${testid}-drive-link`}>Open {last.name} <ExternalLink className="size-3" /></a>}
    </div>
  );
}

export function DriveSettings() {
  useDriveReturn();
  const drive = useDrive();
  const qc = useQueryClient();
  const disconnect = useMutation({
    mutationFn: () => apiDelete<{ connected: boolean }>("/drive/connection"),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["drive-status"] }); toast.success("Google Drive disconnected"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const st = drive.data;
  return (
    <section className="space-y-3 rounded-xl border bg-card p-6" data-testid="settings-drive">
      <h2 className="font-semibold">Google Drive</h2>
      <p className="text-sm text-muted-foreground">Save exported staff papers straight into your own Google Drive, in a folder called "{st?.folder ?? "The Adjutant"}". The Adjutant can only see files it creates there.</p>
      {!st ? <div className="h-9 w-48 animate-pulse rounded bg-muted" />
        : !st.configured ? <p className="text-sm" data-testid="settings-drive-unavailable">Not set up yet. The app owner still needs to add Google sign-in credentials.</p>
        : st.connected ? (
          <div className="flex flex-wrap items-center gap-3"><span className="text-sm" data-testid="settings-drive-email">Connected{st.email ? ` as ${st.email}` : ""}</span>
            <Button variant="outline" size="sm" disabled={disconnect.isPending} onClick={() => window.confirm("Disconnect Google Drive? Files already saved stay in your Drive.") && disconnect.mutate()} data-testid="settings-drive-disconnect">Disconnect</Button></div>
        ) : <Button onClick={() => startConnect("/settings")} data-testid="settings-drive-connect"><CloudUpload /> Connect Google Drive</Button>}
    </section>
  );
}
