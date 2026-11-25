import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckCircle2, Flame, Lock, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/AppShell";
import { apiGet, apiPost, errorMessage } from "@/lib/api";
import { useAccess } from "@/lib/store";
import type { Challenge as Ch, ChallengeResult, Progress } from "@/lib/types";
import { cn } from "@/lib/utils";

function ProgressCard({ p }: { p: Progress }) {
  return (
    <div className="space-y-4 rounded-xl border bg-card p-5" data-testid="challenge-progress">
      <div className="flex gap-6">
        <div><p className="text-xs uppercase tracking-widest text-muted-foreground">Streak</p><p className="flex items-center gap-1 text-3xl font-semibold" data-testid="challenge-streak"><Flame className="size-6 text-scarlet" />{p.streak}</p></div>
        <div><p className="text-xs uppercase tracking-widest text-muted-foreground">Best</p><p className="text-3xl font-semibold">{p.best_streak}</p></div>
        <div><p className="text-xs uppercase tracking-widest text-muted-foreground">Completed</p><p className="text-3xl font-semibold">{p.total}</p></div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {p.badges.map((b) => (
          <div key={b.name} className={cn("flex items-center gap-2 rounded-lg border p-2 text-sm", b.earned ? "border-gold/60" : "opacity-50")} data-testid={`badge-${b.name.replace(/\W+/g, "-").toLowerCase()}`}>
            {b.earned ? <Award className="size-5 text-gold" /> : <Lock className="size-5" />}
            <div><p className="font-medium">{b.name}</p><p className="text-xs text-muted-foreground">{b.requirement}</p></div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Educational achievements only - not official military qualifications.</p>
    </div>
  );
}

export default function Challenge() {
  const access = useAccess();
  const qc = useQueryClient();
  const ch = useQuery({ queryKey: ["challenge"], queryFn: () => apiGet<Ch>("/challenge/today") });
  const prog = useQuery({ queryKey: ["challenge-progress"], queryFn: () => apiGet<Progress>("/challenge/progress"), enabled: access.paid });
  const [picked, setPicked] = useState<string[]>([]);
  const [result, setResult] = useState<ChallengeResult | null>(null);
  const submit = useMutation({
    mutationFn: () => apiPost<ChallengeResult>("/challenge/submit", { challenge_id: ch.data!.id, selected: picked }),
    onSuccess: (r) => { setResult(r); if (r.progress.tracked) qc.setQueryData(["challenge-progress"], r.progress); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const progress = result?.progress.tracked ? result.progress : prog.data;
  return (
    <div>
      <PageHeader eyebrow={`Writing Academy · ${ch.data?.day ?? "Daily challenge"}`} title="Spot the Formatting Error" sub="A new fictional letter every day. Select every statement that describes a real error in this letter - some are decoys." />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="overflow-x-auto rounded-xl border bg-surface p-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-widest text-scarlet">Training exercise - intentionally incorrect</p>
          {ch.isLoading && <div className="h-96 animate-pulse rounded bg-muted" />}
          {ch.isError && <p className="text-sm text-muted-foreground">Today's challenge is unavailable right now.</p>}
          {ch.data && <pre className="paper !min-h-0 whitespace-pre-wrap text-[11pt]" style={{ fontFamily: '"Times New Roman", Times, serif', width: "100%", maxWidth: "8.5in", padding: "0.6in" }} data-testid="challenge-letter">{ch.data.lines.join("\n")}</pre>}
        </div>
        <div className="space-y-6">
          {ch.data && (
            <div className="space-y-2 rounded-xl border bg-card p-5" data-testid="challenge-statements">
              <h2 className="font-semibold">Which of these are errors?</h2>
              {(result ? result.feedback : ch.data.statements.map((s) => ({ ...s, is_error: false, selected: picked.includes(s.id), explanation: "", rule: "" }))).map((s) => (
                <div key={s.id} className={cn("rounded-md border p-2.5 text-sm", result && (s.is_error === s.selected ? "border-ok/50 bg-ok/5" : "border-err/50 bg-err/5"))} data-testid={`challenge-statement-${s.id}`}>
                  <label className="flex items-start gap-2">
                    <Checkbox disabled={!!result} checked={result ? s.selected : picked.includes(s.id)} onCheckedChange={(c) => setPicked(c ? [...picked, s.id] : picked.filter((x) => x !== s.id))} data-testid={`challenge-check-${s.id}`} />
                    <span>{s.text}</span>
                  </label>
                  {result && (
                    <p className="mt-1 flex items-start gap-1.5 pl-6 text-xs text-muted-foreground">
                      {s.is_error === s.selected ? <CheckCircle2 className="size-3.5 shrink-0 text-ok" /> : <XCircle className="size-3.5 shrink-0 text-err" />}
                      {s.is_error ? "Real error. " : "Decoy - the letter is correct here. "}{s.explanation} ({s.rule})
                    </p>
                  )}
                </div>
              ))}
              {!result
                ? <Button className="mt-2 w-full" onClick={() => submit.mutate()} disabled={submit.isPending} data-testid="challenge-submit">Check my answers</Button>
                : <p className="pt-2 text-lg font-semibold" data-testid="challenge-score">{result.score} / {result.total} correct{result.perfect ? " - perfect!" : ""}</p>}
            </div>
          )}
          {progress ? <ProgressCard p={progress} /> : (
            <div className="rounded-xl border border-gold/40 bg-card p-5 text-sm" data-testid="challenge-guest-note">
              <p className="font-medium">Members keep streaks and earn badges.</p>
              <p className="mt-1 text-muted-foreground">Badges: Naval Letter Apprentice, Professional Correspondent, Formatting Specialist, Adjutant Mastery.</p>
              <Link to="/membership" className={`${buttonVariants({ size: "sm" })} mt-3`}>See membership</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
