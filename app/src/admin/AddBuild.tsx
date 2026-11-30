import { useEffect, useRef, useState, type ReactNode } from "react";
import CloseX, { okToDiscard } from "../components/CloseX";
import { supabase } from "./client";
import PartsGrid, { blankRow, newKey, norm, type GridItem, type PastPart } from "./PartsGrid";
import SheetImporter from "./SheetImporter";
import type { FoundPart } from "./sheetImport";
import { JOB_KINDS, inPartOrder, money, num, today, type JobRow, type PartRow } from "./money";

const TAX = 0.06;
const CHANNELS = ["In person", "eBay", "Facebook Marketplace", "Referral", "Other"];
const starter = () => ["CPU", "CPU cooler", "Motherboard", "RAM", "GPU", "Storage", "PSU", "Case"].map((c) => blankRow(c, false));
/** Rows in the standard part order, with the empty spare row(s) kept at the bottom. */
const ordered = (l: GridItem[]) => {
  const spare = (i: GridItem) => !!i.auto && !i.name.trim();
  return [...inPartOrder(l.filter((i) => !spare(i))), ...l.filter(spare)];
};

/**
 * Add a whole build to Jobs in one go, without making a quote first: name it, bring its parts in
 * from a build sheet (link or Excel/CSV file) or type them, and save. For builds you've already sold or are building now.
 */
export default function AddBuild({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState("");
  const [customer, setCustomer] = useState("");
  const [kind, setKind] = useState<JobRow["kind"]>("build");
  const [finished, setFinished] = useState(true);
  const [started, setStarted] = useState("");
  const [sold, setSold] = useState(today());
  const [paid, setPaid] = useState<number | string>("");
  const [channel, setChannel] = useState("");
  const [spentTyped, setSpentTyped] = useState<number | string | null>(null);
  const [notes, setNotes] = useState("");
  const [list, setListRaw] = useState<GridItem[]>(starter);
  const [importing, setImporting] = useState(true);
  const [past, setPast] = useState<PastPart[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const touch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setDirty(true); };
  const setList = touch(setListRaw);

  // Parts you've bought before, for suggestions while typing
  useEffect(() => {
    supabase!.from("job_parts").select("category, name, price").limit(20000).then(({ data }) => {
      const seen = new Map<string, { name: string; category: string; prices: number[]; n: number }>();
      for (const x of (data ?? []) as Pick<PartRow, "category" | "name" | "price">[]) {
        const k = `${x.category}|${norm(x.name)}`;
        const e = seen.get(k) ?? { name: x.name.trim(), category: x.category, prices: [], n: 0 };
        e.n++;
        if (num(x.price) > 0) e.prices.push(num(x.price));
        seen.set(k, e);
      }
      setPast([...seen.values()].filter((e) => e.prices.length).map((e) => ({
        name: e.name, category: e.category, n: e.n, avg: e.prices.reduce((a, b) => a + b, 0) / e.prices.length,
        min: Math.min(...e.prices), max: Math.max(...e.prices), last: e.prices[e.prices.length - 1],
      })));
    });
  }, []);

  const cancel = () => { if (okToDiscard(dirty)) onClose(); };
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") cancelRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const named = list.filter((i) => i.name.trim());
  const subtotal = named.reduce((s, i) => s + num(i.price) * (num(i.qty) || 1), 0);
  const withTax = Math.round(subtotal * (1 + TAX) * 100) / 100;
  const spent = spentTyped === null ? withTax : num(spentTyped);
  const profit = num(paid) - spent;

  const fromSheet = (parts: FoundPart[], replace: boolean, from: string) => {
    const rows = parts.map((p) => ({ key: newKey(), category: p.category, name: p.name, price: p.price, qty: 1, source: p.source, link: p.link, optional: false, bought: false, auto: false }));
    setList(ordered(replace ? rows : [...named, ...rows]));
    setImporting(false);
    setNote(`${replace ? "Brought in" : "Added"} ${rows.length} parts from ${from}.`);
    setTimeout(() => setNote(""), 5000);
  };

  const save = async () => {
    if (!title.trim()) { setError("Give the build a name first (at the top)."); return; }
    setBusy(true);
    setError("");
    const { data, error } = await supabase!.from("jobs").insert({
      title: title.trim(), customer: customer.trim() || null, kind, status: finished ? "done" : "in progress",
      started_on: started || null, date: finished ? sold || null : null,
      revenue: num(paid), cost: spent, channel: channel.trim() || null, notes: notes.trim() || null,
    }).select("id").single();
    if (error || !data) { setError(error?.message ?? "Couldn't save the build."); setBusy(false); return; }
    const jobId = (data as { id: string }).id;
    const parts = inPartOrder(named).map((i, n) => {
      const src = i.source.trim();
      const status = /^on hand$/i.test(src) ? "have" : /^customer'?s$/i.test(src) ? "customer's" : finished || i.bought ? "bought" : "needed";
      return {
        job_id: jobId, category: i.category || "Other", name: i.name.trim().slice(0, 200), price: num(i.price), qty: Math.max(0, Math.round(num(i.qty))) || 1,
        source: src.slice(0, 80) || null, status, sort: (n + 1) * 10, notes: i.link.trim().slice(0, 500) || null,
      };
    });
    if (parts.length) {
      const ins = await supabase!.from("job_parts").insert(parts);
      if (ins.error) {
        setBusy(false);
        setError(`The build was saved, but its parts weren't: ${ins.error.message}. Open it in Jobs to add them.`);
        onSaved();
        return;
      }
    }
    setBusy(false);
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-black/60 p-0 sm:p-4">
      <div role="dialog" aria-modal="true" aria-label="Add a job from a sheet" className="card mx-auto min-h-full w-full max-w-[110rem] p-5 sm:min-h-0 sm:p-6">
        <CloseX onClick={cancel} />
        <h2 className="text-xl">Add a job from a sheet</h2>
        <p className="text-[.88rem] text-muted">Bring in a build sheet (Google Sheet link or Excel/CSV file), check the parts, and save. The job and its parts go straight into Jobs.</p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <F label="Name *" wide>
            <input className="input" value={title} autoFocus placeholder="R5 5600 + RTX 3060 build" onChange={(e) => touch(setTitle)(e.target.value)} />
          </F>
          <F label="Customer"><input className="input" value={customer} onChange={(e) => touch(setCustomer)(e.target.value)} /></F>
          <F label="Type">
            <select className="input capitalize" value={kind} onChange={(e) => touch(setKind)(e.target.value as JobRow["kind"])}>
              {JOB_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
          </F>
          <div>
            <span className="mb-1 block text-[.82rem] text-muted">Where is it at?</span>
            <div className="flex rounded-full border border-line bg-bg2 p-1 text-[.85rem]" role="group" aria-label="Where is it at?">
              {([[true, "Finished / sold"], [false, "Still building"]] as const).map(([v, label]) => (
                <button key={label} type="button" aria-pressed={finished === v} onClick={() => touch(setFinished)(v)}
                  className={`flex-1 rounded-full px-3 py-1.5 ${finished === v ? "bg-card text-ink" : "text-muted hover:text-ink"}`}>{label}</button>
              ))}
            </div>
          </div>
          <F label="Started"><input className="input" type="date" value={started} onChange={(e) => touch(setStarted)(e.target.value)} /></F>
          {finished && <F label="Date sold / finished"><input className="input" type="date" value={sold} onChange={(e) => touch(setSold)(e.target.value)} /></F>}
          <F label="Sold through">
            <input className="input" list="add-build-channels" value={channel} onChange={(e) => touch(setChannel)(e.target.value)} />
            <datalist id="add-build-channels">{CHANNELS.map((c) => <option key={c} value={c} />)}</datalist>
          </F>
        </div>

        <div className="mt-5 rounded-card border border-line p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[1.05rem]">Parts</h3>
              <p className="text-[.78rem] text-muted">Always listed CPU, cooler, motherboard, RAM, GPU, storage, PSU, case, then the rest.</p>
            </div>
            <button type="button" className="btn btn-ghost !px-3 !py-1.5 !text-[.82rem]" onClick={() => setImporting((v) => !v)} aria-expanded={importing}>
              {importing ? "Close import" : "Import from Google Sheet or Excel"}
            </button>
          </div>
          {importing && <SheetImporter onPick={fromSheet} hasParts={named.length > 0} />}
          {note && <p className="mb-2 text-[.85rem] text-accent" aria-live="polite">{note}</p>}
          <PartsGrid items={list} onChange={setList} past={past} taxRate={TAX} />
          <p className="mt-1 text-[.75rem] text-muted">{finished ? "Every part is saved as bought." : "Tick Bought for parts you have. The rest are saved as needed."}</p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <F label="You were paid"><MoneyIn value={paid} onChange={touch(setPaid)} /></F>
          <F label={spentTyped === null ? "You spent (parts + 6% tax)" : "You spent"}>
            <MoneyIn value={spentTyped === null ? (withTax || "") : spentTyped} onChange={(v) => touch(setSpentTyped)(v)} />
            {spentTyped !== null && <button type="button" className="mt-1 text-[.75rem] text-accent underline" onClick={() => setSpentTyped(null)}>Use parts + tax ({money(withTax)})</button>}
          </F>
          <div className="rounded-card border border-line bg-bg2 px-4 py-3 sm:col-span-2 lg:col-span-2">
            <span className="block text-[.75rem] text-muted">Profit</span>
            <span className={`font-mono text-[1.2rem] ${profit < 0 ? "text-danger" : profit > 0 ? "text-accent" : "text-muted"}`}>{money(profit)}</span>
            <span className="ml-2 text-[.78rem] text-muted">{named.length} parts · {money(subtotal)} before tax</span>
          </div>
          <F label="Notes" wide>
            <textarea className="input min-h-[4rem]" maxLength={5000} value={notes} onChange={(e) => touch(setNotes)(e.target.value)} />
          </F>
        </div>

        {error && <p className="mt-4 text-[.9rem] text-danger" role="alert">{error}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" className="btn !py-2" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save build"}</button>
          <button type="button" className="btn btn-ghost !py-2" onClick={cancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function F({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-[.82rem] text-muted">{label}</span>
      {children}
    </label>
  );
}

function MoneyIn({ value, onChange }: { value: number | string; onChange: (v: string) => void }) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
      <input className="input !pl-7" type="number" inputMode="decimal" step="0.01" placeholder="0.00" value={value} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}
