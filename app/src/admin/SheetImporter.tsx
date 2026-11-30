import { useState } from "react";
import { inPartOrder, money } from "./money";
import { fetchSheet, findParts, readFile, type FoundPart } from "./sheetImport";

/** Read a build sheet (by its link, or a downloaded Excel/CSV file) and pick which parts to bring in. */
export default function SheetImporter({ onPick, hasParts, pickLabel = "Use these parts" }: {
  onPick: (parts: FoundPart[], replace: boolean, from: string) => void; hasParts: boolean;
  /** The main button's words when the list is empty */
  pickLabel?: string;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState<FoundPart[] | null>(null);
  const [from, setFrom] = useState("");
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [over, setOver] = useState(false);

  const load = async (read: () => Promise<string[][]>, label: string) => {
    setBusy(true); setError(""); setFound(null); setSkip(new Set());
    try {
      const parts = inPartOrder(findParts(await read()));
      if (!parts.length) setError("I couldn't find any parts in that sheet. It needs a row with headers like “Part Name” and “Price” above the parts.");
      else { setFound(parts); setFrom(label); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that sheet.");
    }
    setBusy(false);
  };
  const fromLink = () => { if (url.trim()) load(() => fetchSheet(url.trim()), "the sheet"); };
  const fromFile = (f?: File | null) => { if (f) load(() => readFile(f), `“${f.name}”`); };
  const chosen = found?.filter((_, k) => !skip.has(k)) ?? [];
  const toggle = (k: number) => setSkip((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className={`mb-4 rounded-card border bg-bg2 p-3 ${over ? "border-accent" : "border-accent/30"}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); fromFile(e.dataTransfer.files[0]); }}>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); fromLink(); }}>
        <input className="input !py-2 !text-[.88rem] min-w-0 flex-1" type="url" autoFocus placeholder="Paste the Google Sheet's link (https://docs.google.com/spreadsheets/…)"
          aria-label="Google Sheet link" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button type="submit" className="btn !px-4 !py-1.5 !text-[.85rem]" disabled={busy || !url.trim()}>{busy ? "Reading…" : "Load"}</button>
        <label className="btn btn-ghost cursor-pointer !px-4 !py-1.5 !text-[.85rem]">
          Or pick a file
          <input type="file" className="sr-only" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </form>
      <p className="mt-1.5 text-[.75rem] text-muted">The sheet has to be shared as “Anyone with the link can view”. You can also drop a downloaded Excel or CSV file here.</p>
      {error && <p className="mt-2 text-[.85rem] text-danger" role="alert">{error}</p>}
      {found && (
        <>
          <ul className="mt-3 max-h-[22rem] divide-y divide-line overflow-y-auto rounded-card border border-line bg-card">
            {found.map((p, k) => (
              <li key={k}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 text-[.85rem]">
                  <input type="checkbox" checked={!skip.has(k)} onChange={() => toggle(k)} />
                  <span className="w-[4.5rem] shrink-0 text-[.78rem] text-muted sm:w-28 sm:text-[.85rem]">{p.category}</span>
                  <span className="min-w-0 flex-1 break-words text-ink sm:truncate">{p.name}</span>
                  <span className="hidden w-28 shrink-0 truncate text-muted sm:block">{p.source}</span>
                  <span className="w-[4.5rem] shrink-0 text-right font-mono">{money(p.price)}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-[.8rem] text-muted">{chosen.length} of {found.length} parts · {money(chosen.reduce((t, p) => t + p.price, 0))}</span>
            <button type="button" className="btn !px-3 !py-1 !text-[.78rem]" disabled={!chosen.length} onClick={() => onPick(chosen, true, from)}>{hasParts ? "Replace list" : pickLabel}</button>
            {hasParts && <button type="button" className="btn btn-ghost !px-3 !py-1 !text-[.78rem]" disabled={!chosen.length} onClick={() => onPick(chosen, false, from)}>Add to list</button>}
          </div>
        </>
      )}
    </div>
  );
}
