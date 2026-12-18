import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";
import Records, { Totals, type Field } from "./Records";
import { day, today } from "./money";
import { parseEbayFeedback, type PastedPage } from "./reviewPaste";

interface ReviewRow {
  id: string;
  source: string;
  rating: "positive" | "neutral" | "negative";
  comment: string;
  buyer: string | null;
  item: string | null;
  item_number: string | null;
  price: number | null;
  reviewed_on: string;
  published: boolean;
  pending?: boolean;
  stars?: number | null;
}
interface Stats { ebay_username: string | null; positive_pct: number | null; feedback_count: number | null }

const FIELDS: Field[] = [
  { key: "comment", label: "What they said", type: "textarea", required: true },
  { key: "rating", label: "Rating", type: "select", options: ["positive", "neutral", "negative"], required: true },
  { key: "reviewed_on", label: "Date", type: "date", required: true },
  { key: "buyer", label: "Buyer (as eBay shows it)", type: "text", placeholder: "n***f" },
  { key: "source", label: "Where", type: "select", options: [{ value: "ebay", label: "eBay" }, "in person", { value: "facebook", label: "Facebook" }, { value: "site", label: "Left on the site" }, "other"], required: true },
  { key: "item", label: "What they bought", type: "text", wide: true, placeholder: "Ryzen 5 5600 + RTX 3060 gaming PC" },
  { key: "price", label: "Price", type: "money" },
  { key: "item_number", label: "eBay item number", type: "text" },
  { key: "published", label: "On the site", type: "checkbox", placeholder: "Show on the home page (positive reviews only)" },
];
const ORDER = [{ key: "reviewed_on", ascending: false }, { key: "created_at", ascending: false }];
const RATING_DOT = { positive: "text-accent", neutral: "text-muted", negative: "text-danger" } as const;

export default function ReviewsTab({ onChange }: { onChange?: () => void }) {
  const [key, setKey] = useState(0); // bump to reload the list after a paste or an approval
  return (
    <div className="space-y-8">
      <WaitingReviews key={`w${key}`} onDone={() => { setKey((k) => k + 1); onChange?.(); }} />
      <EbaySummary />
      <PasteBox onAdded={() => setKey((k) => k + 1)} />
      <Records<ReviewRow & Record<string, unknown>>
        key={key} table="reviews" title="Reviews" noun="review" fields={FIELDS} order={ORDER}
        intro="The home page shows the 6 newest positive reviews that are on the site."
        blank={() => ({ source: "ebay", rating: "positive", reviewed_on: today(), published: true })}
        filter={{ key: "rating", label: "Rating", options: ["positive", "neutral", "negative"] }}
        summary={(rows) => <Totals items={[
          { label: "Reviews", value: rows.length },
          { label: "Positive", value: rows.filter((r) => r.rating === "positive").length, tone: "good" },
          { label: "On the site", value: rows.filter((r) => r.published && r.rating === "positive").length },
          { label: "Newest", value: rows[0] ? day(rows[0].reviewed_on) : "–" },
        ]} />}
        rowTitle={(r) => <><span className={`mr-1.5 ${RATING_DOT[r.rating]}`} title={r.rating}>●</span>{r.comment}</>}
        rowSub={(r) => [r.buyer, r.item, r.source === "ebay" ? "eBay" : r.source === "site" ? "left on the site" : r.source, day(r.reviewed_on), r.pending ? "waiting for your OK" : r.published ? null : "hidden"].filter(Boolean).join(" · ")}
      />
    </div>
  );
}

const STAR_ROW = (n: number) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);

/**
 * Reviews people left with the site's "Leave a review" button. They stay off the site until you OK them here,
 * so a troll or a fake one never shows up. Hidden when there's nothing waiting.
 */
function WaitingReviews({ onDone }: { onDone: () => void }) {
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    supabase!.from("reviews").select("id, source, rating, comment, buyer, item, item_number, price, reviewed_on, published, pending, stars")
      .eq("pending", true).order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (error) { setRows([]); if (error.message.includes("pending")) setMsg("Run 13-site-reviews.sql in Supabase so people can leave reviews from the site."); }
        else setRows((data ?? []) as ReviewRow[]);
      });
  }, []);

  const act = async (r: ReviewRow, how: "approve" | "hide" | "delete") => {
    if (how === "delete" && !window.confirm("Delete this review for good?")) return;
    setBusy(r.id); setMsg("");
    const { error } = how === "delete"
      ? await supabase!.from("reviews").delete().eq("id", r.id)
      : await supabase!.from("reviews").update({ pending: false, published: how === "approve" }).eq("id", r.id);
    setBusy(null);
    if (error) return setMsg(error.message);
    setRows((cur) => cur?.filter((x) => x.id !== r.id) ?? null);
    onDone();
  };

  if (!rows || (!rows.length && !msg)) return null;
  return (
    <section className="card border-accent/50 p-5">
      <h2 className="text-[1.3rem]">Waiting for your OK {rows.length > 0 && <span className="ml-1 rounded-full bg-accent px-2 py-px align-middle font-mono text-[.8rem] text-onaccent">{rows.length}</span>}</h2>
      <p className="mb-4 text-[.88rem] text-muted">
        Left by people on the site. None of these show up until you approve them. Approve puts a 4 or 5 star review on the home page;
        Hide keeps it here but off the site; Delete throws out trolls and spam.
      </p>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-card border border-line bg-bg2 p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[.85rem] text-muted">
              {r.stars ? <span className={`font-mono text-[1rem] tracking-[.1em] ${r.stars >= 4 ? "text-accent" : r.stars === 3 ? "text-muted" : "text-danger"}`} aria-label={`${r.stars} stars`}>{STAR_ROW(r.stars)}</span> : null}
              <span className="text-ink">{r.buyer || "No name"}</span>
              {r.item && <span>· {r.item}</span>}
              <span>· {day(r.reviewed_on)}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words">{r.comment}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn !px-4 !py-1.5 !text-[.85rem]" disabled={busy === r.id} onClick={() => act(r, "approve")}>
                ✓ Approve{r.rating === "positive" ? " (show on site)" : ""}
              </button>
              <button type="button" className="btn btn-ghost !px-4 !py-1.5 !text-[.85rem]" disabled={busy === r.id} onClick={() => act(r, "hide")}>Hide</button>
              <button type="button" className="btn btn-ghost !px-4 !py-1.5 !text-[.85rem] !text-danger" disabled={busy === r.id} onClick={() => act(r, "delete")}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {msg && <p className="mt-3 text-[.88rem] text-muted" role="status">{msg}</p>}
    </section>
  );
}

/** Username, positive % and count shown on the home page. */
function EbaySummary() {
  const [s, setS] = useState<Stats | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("review_stats").select("ebay_username, positive_pct, feedback_count").eq("id", 1).maybeSingle();
    if (error) setMsg(error.message.includes("review_stats") ? "Run 9-reviews.sql in Supabase first." : error.message);
    else setS((data as Stats | null) ?? { ebay_username: "", positive_pct: null, feedback_count: null });
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const on = (e: Event) => setS((cur) => ({ ...(cur ?? { ebay_username: "", positive_pct: null, feedback_count: null }), ...(e as CustomEvent<Partial<Stats>>).detail }));
    window.addEventListener("review-stats", on);
    return () => window.removeEventListener("review-stats", on);
  }, []);

  const save = async () => {
    if (!s) return;
    const body = {
      id: 1,
      ebay_username: s.ebay_username?.trim() || null,
      positive_pct: s.positive_pct === null || String(s.positive_pct) === "" ? null : Number(s.positive_pct),
      feedback_count: s.feedback_count === null || String(s.feedback_count) === "" ? null : Number(s.feedback_count),
    };
    const { error } = await supabase!.from("review_stats").upsert(body);
    setMsg(error ? error.message : "Saved. The home page shows it now.");
  };
  const set = (k: keyof Stats, v: string) => { setS((cur) => ({ ...cur!, [k]: v as never })); setMsg(""); };

  return (
    <section className="card p-5">
      <h2 className="text-[1.3rem]">eBay summary</h2>
      <p className="mb-4 text-[.88rem] text-muted">Shown above your reviews on the home page. Pasting your feedback page below fills these in too.</p>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
        <label><span className="mb-1 block text-[.82rem] text-muted">eBay username</span>
          <input className="input" value={s?.ebay_username ?? ""} placeholder="your-ebay-name" onChange={(e) => set("ebay_username", e.target.value)} /></label>
        <label><span className="mb-1 block text-[.82rem] text-muted">Positive %</span>
          <input className="input" type="number" step="0.1" min={0} max={100} value={s?.positive_pct ?? ""} placeholder="100" onChange={(e) => set("positive_pct", e.target.value)} /></label>
        <label><span className="mb-1 block text-[.82rem] text-muted">Feedback count</span>
          <input className="input" type="number" min={0} value={s?.feedback_count ?? ""} placeholder="42" onChange={(e) => set("feedback_count", e.target.value)} /></label>
        <button type="button" className="btn !py-2.5" onClick={save} disabled={!s}>Save</button>
      </div>
      {s?.ebay_username && (
        <p className="mt-3 text-[.82rem] text-muted">
          "See all on eBay" goes to{" "}
          <a href={`https://www.ebay.com/fdbk/feedback_profile/${encodeURIComponent(s.ebay_username.trim())}`} target="_blank" rel="noreferrer">your feedback page</a>.
        </p>
      )}
      {msg && <p className="mt-3 text-[.88rem] text-muted" role="status">{msg}</p>}
    </section>
  );
}

/** Paste the text of your eBay feedback page; new reviews get added, ones already here are skipped. */
function PasteBox({ onAdded }: { onAdded: () => void }) {
  const [text, setText] = useState("");
  const [page, setPage] = useState<PastedPage | null>(null);
  const [show, setShow] = useState<boolean[]>([]); // ticked = goes on the home page
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const read = (t: string) => {
    setText(t); setMsg("");
    const p = t.trim() ? parseEbayFeedback(t) : null;
    setPage(p); setShow(p?.reviews.map((r) => r.showGuess) ?? []);
  };

  const add = async () => {
    if (!page) return;
    setBusy(true);
    const { data: have, error: e1 } = await supabase!.from("reviews").select("buyer, comment, item_number").limit(5000);
    if (e1) { setMsg(e1.message); setBusy(false); return; }
    const seen = new Set((have ?? []).map((r) => `${r.buyer}|${r.item_number ?? ""}|${r.comment}`));
    const fresh = page.reviews.map((r, n) => ({ r, on: show[n] })).filter(({ r }) => !seen.has(`${r.buyer}|${r.item_number ?? ""}|${r.comment}`));
    if (fresh.length) {
      const rows = fresh.map(({ r: { showGuess: _guess, ...r }, on }) => ({ ...r, source: "ebay", rating: "positive", published: on }));
      const { error } = await supabase!.from("reviews").insert(rows);
      if (error) { setMsg(error.message); setBusy(false); return; }
    }
    const stats: Partial<Stats> = {};
    if (page.positivePct !== null) stats.positive_pct = page.positivePct;
    if (page.feedbackCount !== null) stats.feedback_count = page.feedbackCount;
    if (page.username) stats.ebay_username = page.username;
    if (Object.keys(stats).length) {
      await supabase!.from("review_stats").upsert({ id: 1, ...stats });
      window.dispatchEvent(new CustomEvent("review-stats", { detail: stats }));
    }
    const skipped = page.reviews.length - fresh.length;
    setMsg(`Added ${fresh.length} review${fresh.length === 1 ? "" : "s"}${skipped ? `, skipped ${skipped} already here` : ""}. Unticked ones are saved but hidden from the site.`);
    setText(""); setPage(null); setBusy(false);
    onAdded();
  };

  return (
    <section className="card p-5">
      <h2 className="text-[1.3rem]">Paste from eBay</h2>
      <ol className="mb-4 mt-1 list-decimal space-y-0.5 pl-5 text-[.88rem] text-muted">
        <li>On eBay, open your feedback page (your username → Feedback → <em>Received as seller</em>).</li>
        <li>Press Ctrl+A then Ctrl+C to copy the whole page.</li>
        <li>Paste it here. Reviews you already added are skipped, so paste again whenever you get new ones.</li>
      </ol>
      <textarea className="input min-h-[7rem] font-mono !text-[.8rem]" value={text} placeholder="Paste your eBay feedback page here…" onChange={(e) => read(e.target.value)} />
      {page && (
        <div className="mt-4">
          {page.reviews.length === 0 ? (
            <p className="text-[.9rem] text-danger">No reviews found in that text. Make sure you copied the whole feedback page.</p>
          ) : (
            <>
              <p className="mb-2 text-[.9rem]">
                Found <strong>{page.reviews.length}</strong> review{page.reviews.length === 1 ? "" : "s"}
                {page.positivePct !== null && <> · {page.positivePct}% positive</>}
                {page.feedbackCount !== null && <> · {page.feedbackCount.toLocaleString()} feedback</>}
                {page.username && <> · {page.username}</>}
              </p>
              <p className="mb-2 text-[.82rem] text-muted">
                Ticked ones show on the home page. I left out ones that aren't a computer sale or read like a complaint; tick or untick any.
                Every review is still saved here either way.
              </p>
              <ul className="max-h-80 space-y-1 overflow-y-auto rounded-card border border-line bg-bg2 p-2 text-[.84rem]">
                {page.reviews.map((r, i) => (
                  <li key={i}>
                    <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-card ${show[i] ? "" : "opacity-60"}`}>
                      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" checked={!!show[i]}
                        onChange={(e) => setShow((cur) => cur.map((v, n) => (n === i ? e.target.checked : v)))} />
                      <span className="min-w-0">
                        <span className="block truncate">{r.comment}</span>
                        <span className="block truncate text-[.76rem] text-muted">{r.buyer} · {day(r.reviewed_on)}{r.item ? ` · ${r.item}` : ""}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn mt-3 !py-2" onClick={add} disabled={busy}>{busy ? "Adding…" : `Add ${page.reviews.length} review${page.reviews.length === 1 ? "" : "s"} (${show.filter(Boolean).length} on the site)`}</button>
            </>
          )}
        </div>
      )}
      {msg && <p className="mt-3 text-[.88rem] text-muted" role="status">{msg}</p>}
    </section>
  );
}
