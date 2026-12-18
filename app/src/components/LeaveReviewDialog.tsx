import { useEffect, useRef, useState } from "react";
import CloseX, { okToDiscard } from "./CloseX";
import Icon from "./Icon";
import { insertSiteReview } from "../lib/supabase";
import { site } from "../content/site";

const WHAT = ["Custom PC build", "Computer repair", "3D print", "Bought from the shop", "Trade-in", "Something else"];
const STAR_WORDS = ["", "Bad", "Not great", "Okay", "Good", "Great"];

/**
 * "Leave a review" popup. Stars, what they said, their name and what I did for them.
 * It's saved as a review waiting for approval, so nothing shows on the site until Hunter OKs it in the admin portal.
 */
export default function LeaveReviewDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");
  const [what, setWhat] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const trap = useRef<HTMLInputElement>(null);

  const dirty = !done && (stars > 0 || comment.trim() !== "" || name.trim() !== "");
  const reset = () => { setStars(0); setHover(0); setComment(""); setName(""); setWhat(""); setError(""); setDone(false); };
  const close = () => { if (okToDiscard(dirty, "Close without sending your review?")) { reset(); onClose(); } };

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stars) return setError("Pick how many stars.");
    if (comment.trim().length < 5) return setError("Write a few words about how it went.");
    if (!name.trim()) return setError("Add your name (first name is fine).");
    if (trap.current?.checked) { setDone(true); return; } // bot: pretend it worked, send nothing
    setSending(true); setError("");
    try {
      await insertSiteReview({ stars, comment: comment.trim().slice(0, 1000), buyer: name.trim().slice(0, 40), item: what || null });
      setDone(true);
    } catch {
      setError(`Something went wrong sending your review. Please try again in a few minutes${site.contactEmail ? `, or email ${site.contactEmail}` : ""}.`);
    } finally {
      setSending(false);
    }
  };

  const shown = hover || stars;
  return (
    <dialog ref={dialog} onClose={() => { reset(); onClose(); }} onCancel={(e) => { e.preventDefault(); close(); }} aria-label="Leave a review"
      className="m-auto max-h-[92vh] w-[min(94vw,36rem)] overflow-y-auto rounded-card border border-line bg-card p-0 text-ink">
      {open && (
        <div className="p-6 max-sm:p-4">
          <CloseX onClick={close} />
          {done ? (
            <div className="py-6 text-center" role="status">
              <span className="icon-tile mx-auto h-14 w-14 rounded-full"><Icon name="check" className="h-7 w-7" /></span>
              <h3 className="mt-4 text-3xl">Thanks for the review!</h3>
              <p className="mt-2 text-muted">I read every one. It'll show up on the site once I've had a look.</p>
              <button type="button" className="btn btn-ghost mt-5" onClick={() => { reset(); onClose(); }}>Close</button>
            </div>
          ) : (
            <form noValidate onSubmit={send}>
              <input ref={trap} type="checkbox" name="botcheck" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px]" />
              <h3 className="mb-1 text-[1.6rem]">Leave a review</h3>
              <p className="mb-[1.375rem] text-[.95rem] text-muted">How did it go? Your review shows on the site after I take a look.</p>

              <fieldset className="mb-5">
                <legend className="mb-2 block font-medium">Your rating</legend>
                <div className="flex items-center gap-1" role="radiogroup" aria-label="Stars" onMouseLeave={() => setHover(0)}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? "s" : ""}`}
                      onClick={() => { setStars(n); setError(""); }} onMouseEnter={() => setHover(n)}
                      className={`text-[2.1rem] leading-none transition-transform hover:scale-110 ${n <= shown ? "text-accent" : "text-line"}`}>
                      ★
                    </button>
                  ))}
                  <span className="ml-3 text-[.9rem] text-muted">{STAR_WORDS[shown]}</span>
                </div>
              </fieldset>

              <label className="mb-5 block">
                <span className="mb-2 block font-medium">Your review</span>
                <textarea className="input min-h-[7rem] resize-y" value={comment} maxLength={1000} placeholder="What did I do for you, and how did it turn out?"
                  onChange={(e) => { setComment(e.target.value); setError(""); }} />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block font-medium">Your name</span>
                  <input className="input" value={name} maxLength={40} placeholder="e.g. Jordan M." autoComplete="given-name"
                    onChange={(e) => { setName(e.target.value); setError(""); }} />
                </label>
                <label className="block">
                  <span className="mb-2 block font-medium">What did you get? <span className="font-normal text-muted">(optional)</span></span>
                  <select className="input" value={what} onChange={(e) => setWhat(e.target.value)}>
                    <option value="">Choose…</option>
                    {WHAT.map((w) => <option key={w} value={w}>{w}</option>)}
                  </select>
                </label>
              </div>

              <p role="alert" className="mt-[0.625rem] min-h-[1.2em] text-[.9rem] text-danger">{error}</p>
              <div className="mt-4 flex justify-end">
                <button type="submit" className="btn" disabled={sending}>{sending ? "Sending…" : "Send review"}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </dialog>
  );
}
