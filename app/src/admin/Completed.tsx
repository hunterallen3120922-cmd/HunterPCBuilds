import { supabase } from "./client";
import { day, today } from "./money";

/**
 * "Completed": a quote you're done with moves out of the main list into the Completed section.
 * (Stored in quotes.archived_at, added by SQL file 11.)
 */
export const COMPLETED_SQL_MSG = "Marking quotes completed needs a small database update first. Run 11-quote-archive.sql in Supabase once (SQL Editor → New query → paste → Run).";
export const completedError = (m: string) => (/archived_at/.test(m) ? COMPLETED_SQL_MSG : m);

/**
 * Mark quotes completed (done = true) or move them back to the open list (false).
 * When a quote's job is still going, completing the quote also marks that job done
 * (with today as its finished date if it has none), so it counts in your profit.
 * Returns the time it was completed (or null) and an error message ("" when fine).
 */
export async function setCompleted(quotes: { id: string; job_id?: string | null }[], done: boolean): Promise<{ when: string | null; error: string; jobsDone: number }> {
  const when = done ? new Date().toISOString() : null;
  const ids = quotes.map((q) => q.id);
  const { error } = await supabase!.from("quotes").update({ archived_at: when }).in("id", ids);
  if (error) return { when, error: completedError(error.message), jobsDone: 0 };
  let jobsDone = 0;
  const jobIds = quotes.map((q) => q.job_id).filter((x): x is string => !!x);
  if (done && jobIds.length) {
    const { data } = await supabase!.from("jobs").select("id, status, date").in("id", jobIds);
    for (const j of (data ?? []) as { id: string; status: string; date: string | null }[]) {
      if (j.status !== "in progress" && j.status !== "quote") continue;
      const res = await supabase!.from("jobs").update({ status: "done", date: j.date ?? today() }).eq("id", j.id);
      if (res.error) return { when, error: `Completed, but its job couldn't be marked done: ${res.error.message}`, jobsDone };
      jobsDone++;
    }
  }
  return { when, error: "", jobsDone };
}

/** The note shown at the top of a completed quote. */
export function CompletedNote({ at }: { at: string }) {
  return (
    <p className="rounded-card border border-accent/40 bg-accent/10 p-2.5 text-center text-[.82rem] text-accent">
      ✓ Completed {day(at.slice(0, 10))}. It's in the Completed section, out of the main list.
    </p>
  );
}

/** The big button inside an opened quote: "✓ Mark completed", or "Move back to open quotes" once it is. */
export function CompleteButton({ completed, busy, moving, onClick }: { completed: boolean; busy: boolean; moving?: boolean; onClick: () => void }) {
  return completed ? (
    <button type="button" className="btn btn-ghost w-full !py-2 !text-[.88rem]" disabled={busy} onClick={onClick}>
      {moving ? "Moving…" : "↩ Move back to open quotes"}
    </button>
  ) : (
    <button type="button" className="btn btn-ghost w-full !border-accent/60 !py-2 !text-[.88rem] !text-accent" disabled={busy} onClick={onClick}
      title="Done with this one? It moves to the Completed section (and its job, if it has one, is marked done).">
      {moving ? "Moving…" : "✓ Mark completed"}
    </button>
  );
}

/** The confirm text before completing a quote. */
export const completeConfirm = (hasJob: boolean) =>
  hasJob
    ? "Mark this quote completed? It moves to the Completed section, and if its job is still in progress the job is marked done (finished today). You can move it back any time."
    : "Mark this quote completed? It moves to the Completed section. You can move it back any time.";
