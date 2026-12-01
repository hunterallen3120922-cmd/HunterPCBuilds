import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "./client";
import CloseX, { okToDiscard } from "../components/CloseX";
import { day, money, num } from "./money";

type Row = { id: string } & Record<string, unknown>;

export interface Field {
  key: string;
  label: string;
  type: "text" | "money" | "date" | "number" | "select" | "textarea" | "checkbox";
  /** Choices for a select. A function gets the record being edited (e.g. to keep an archived printer it already uses). */
  options?: readonly (string | { value: string; label: string })[] | ((draft: Record<string, unknown>) => readonly (string | { value: string; label: string })[]);
  required?: boolean;
  /** Show as a column in the list (desktop) */
  column?: boolean;
  placeholder?: string;
  /** Datalist suggestions for a text field */
  suggest?: readonly string[];
  /** Spans both columns in the editor */
  wide?: boolean;
}

/** Columns the database fills in itself; never sent when saving. */
const READ_ONLY = new Set(["id", "created_at", "updated_at", "profit"]);

const optValue = (o: string | { value: string; label: string }) => (typeof o === "string" ? o : o.value);
const optLabel = (o: string | { value: string; label: string }) => (typeof o === "string" ? o : o.label);

/**
 * A list of records from one table, with search, a filter, totals, and an editor to add, change or delete.
 * Used by the Jobs, Expenses, 3D prints and Inventory tabs.
 */
export default function Records<T extends Row>({
  table, title, intro, noun, fields, order, blank, filter, summary, rowTitle, rowSub, rowRight, onChange, compact, editorExtra, flags, sortBy, addExtra, complete, archive,
}: {
  table: string;
  title: string;
  intro?: ReactNode;
  noun: string;
  fields: Field[];
  order: { key: string; ascending?: boolean }[];
  blank: () => Partial<T>;
  filter?: { key: string; label: string; options: readonly string[]; initial?: string; labels?: Record<string, string> };
  summary?: (rows: T[]) => ReactNode;
  rowTitle: (r: T) => ReactNode;
  rowSub?: (r: T) => ReactNode;
  rowRight?: (r: T) => ReactNode;
  onChange?: () => void;
  compact?: boolean;
  /** Extra content at the bottom of the editor (e.g. a job's parts list). Gets the record and a setter for its fields. */
  editorExtra?: (draft: Partial<T>, set: (key: string, value: unknown) => void) => ReactNode;
  /** Extra toggle filters shown after the main filter (e.g. "Needs a check") */
  flags?: { label: string; test: (r: T) => boolean }[];
  /** Sort the list in the browser (after loading) */
  sortBy?: (a: T, b: T) => number;
  /** A button shown beside the title of the "Add" popup (gets a function that closes the popup) */
  addExtra?: (close: () => void) => ReactNode;
  /** A "✓ Mark completed" button in the editor of a saved record: when to show it, what it changes, and anything to do after */
  complete?: { show: (r: Partial<T>) => boolean; patch: (r: Partial<T>) => Partial<T>; confirm?: string; after?: (r: Partial<T>) => Promise<void> };
  /**
   * Archive instead of delete: an "Archive" button in the editor sets this timestamp column, which moves the record out of
   * the main list into a collapsed "Archived" list below it (history kept). "Restore" clears it.
   */
  archive?: { key: string; confirm?: string; error?: (message: string) => string };
}) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [pick, setPick] = useState(filter?.initial ?? "all");
  const [editing, setEditing] = useState<Partial<T> | null>(null);
  const [flag, setFlag] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const isArchived = useCallback((r: Partial<T>) => !!archive && !!r[archive.key], [archive]);

  const load = useCallback(async () => {
    let q = supabase!.from(table).select("*");
    for (const o of order) q = q.order(o.key, { ascending: o.ascending ?? true, nullsFirst: false });
    const { data, error } = await q.limit(5000);
    if (error) setError(error.message); else setRows(data as T[]);
  }, [table, order]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (rows ?? []).filter((r) =>
      !isArchived(r) &&
      (!filter || pick === "all" || r[filter.key] === pick) &&
      (!flag || !!flags?.find((f) => f.label === flag)?.test(r)) &&
      (!q || fields.some((f) => String(r[f.key] ?? "").toLowerCase().includes(q))));
    return sortBy ? [...list].sort(sortBy) : list;
  }, [rows, search, pick, filter, fields, flag, flags, sortBy, isArchived]);
  const archivedRows = useMemo(() => (rows ?? []).filter(isArchived), [rows, isArchived]);

  /** Saves the editor's fields, plus any extra columns (like the archive timestamp). */
  const save = async (draft: Partial<T>, extra?: Record<string, unknown>) => {
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      const v = draft[f.key];
      if (f.type === "money" || f.type === "number") body[f.key] = v === "" || v == null ? (f.required ? 0 : null) : num(v);
      else if (f.type === "checkbox") body[f.key] = !!v;
      else body[f.key] = v === "" || v === undefined ? null : v;
    }
    for (const k of READ_ONLY) delete body[k];
    Object.assign(body, extra);
    const res = draft.id
      ? await supabase!.from(table).update(body).eq("id", draft.id)
      : await supabase!.from(table).insert(body);
    if (res.error) return archive?.error ? archive.error(res.error.message) : res.error.message;
    setEditing(null);
    await load();
    onChange?.();
    return "";
  };

  const remove = async (r: Partial<T>) => {
    if (!r.id || !confirm(`Delete this ${noun}? This can't be undone.`)) return;
    const { error } = await supabase!.from(table).delete().eq("id", r.id);
    if (error) { setError(error.message); return; }
    setEditing(null);
    await load();
    onChange?.();
  };

  const count = (o: string) => (rows ?? []).filter((r) => !isArchived(r) && (o === "all" || r[filter!.key] === o)).length;

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={compact ? "text-[1.3rem]" : "text-[1.8rem]"}>{title}</h1>
          {intro && <p className="text-[.92rem] text-muted">{intro}</p>}
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost !py-2 !text-[.85rem]" onClick={load}>Refresh</button>
          <button type="button" className="btn !py-2 !text-[.85rem]" onClick={() => setEditing(blank())}>+ Add {noun}</button>
        </div>
      </div>

      {!compact && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {filter && ["all", ...filter.options].map((o) => (
            <button key={o} type="button" onClick={() => { setPick(o); setFlag(null); }} aria-pressed={pick === o && !flag}
              className={`rounded-full border px-3 py-1 text-[.8rem] capitalize ${pick === o && !flag ? "border-ink/60 bg-card text-ink" : "border-line text-muted hover:text-ink"}`}>
              {o === "all" ? "All" : filter.labels?.[o] ?? o} <span className="font-mono text-[.72rem] opacity-70">{count(o)}</span>
            </button>
          ))}
          {flags?.map((f) => (
            <button key={f.label} type="button" onClick={() => { setFlag(flag === f.label ? null : f.label); setPick("all"); }} aria-pressed={flag === f.label}
              className={`rounded-full border px-3 py-1 text-[.8rem] ${flag === f.label ? "border-accent2/70 bg-accent2/10 text-accent2" : "border-line text-muted hover:text-ink"}`}>
              {f.label} <span className="font-mono text-[.72rem] opacity-70">{(rows ?? []).filter(f.test).length}</span>
            </button>
          ))}
          <input className="input !w-auto min-w-[12rem] flex-1 !py-2 sm:ml-auto sm:flex-none" type="search" placeholder="Search…"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      )}

      {error && <p className="mb-4 rounded-card border border-danger/40 p-3 text-[.9rem] text-danger" role="alert">{error}</p>}
      {summary && rows && <div className="mb-4">{summary(shown)}</div>}

      <ul className="space-y-2">
        {rows === null && !error && <li className="text-muted">Loading…</li>}
        {rows !== null && shown.length === 0 && (
          <li className="card p-6 text-center text-muted">
            {rows.length - archivedRows.length && (flag || search.trim() || pick !== "all") ? (
              <>Nothing matches these filters. <button type="button" className="text-accent underline" onClick={() => { setFlag(null); setSearch(""); setPick("all"); }}>Clear filters</button></>
            ) : "Nothing here yet."}
          </li>
        )}
        {shown.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => setEditing({ ...r })}
              className="card flex w-full items-center gap-3 p-3.5 text-left text-ink hover:border-ink/40">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{rowTitle(r)}</span>
                {rowSub && <span className="block truncate text-[.82rem] text-muted">{rowSub(r)}</span>}
              </span>
              {rowRight && <span className="shrink-0 text-right">{rowRight(r)}</span>}
            </button>
          </li>
        ))}
      </ul>

      {archive && archivedRows.length > 0 && (
        <div className="mt-4">
          <button type="button" className="text-[.85rem] text-muted underline hover:text-ink" aria-expanded={showArchived}
            onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Hide" : "Show"} archived ({archivedRows.length})
          </button>
          {showArchived && (
            <ul className="mt-2 space-y-2">
              {archivedRows.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setEditing({ ...r })}
                    className="card flex w-full items-center gap-3 p-3.5 text-left text-ink opacity-70 hover:border-ink/40 hover:opacity-100">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-medium">{rowTitle(r)}</span>
                        <span className="shrink-0 rounded-full border border-line px-2 py-px text-[.7rem] text-muted">
                          Archived {day(String(r[archive.key]).slice(0, 10))}
                        </span>
                      </span>
                      {rowSub && <span className="block truncate text-[.82rem] text-muted">{rowSub(r)}</span>}
                    </span>
                    {rowRight && <span className="shrink-0 text-right">{rowRight(r)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editing && (
        <Editor key={String(editing.id ?? "new")} draft={editing} fields={fields} noun={noun} extra={editorExtra}
          addExtra={editing.id ? undefined : addExtra?.(() => setEditing(null))}
          onComplete={complete && editing.id && complete.show(editing) ? async (d) => {
            if (complete.confirm && !confirm(complete.confirm)) return "";
            const err = await save({ ...d, ...complete.patch(d) });
            if (!err) await complete.after?.(d);
            return err;
          } : undefined}
          archived={archive && editing.id ? isArchived(editing) : undefined}
          onArchive={archive && editing.id ? async (d) => {
            const going = !isArchived(editing);
            if (going && archive.confirm && !confirm(archive.confirm)) return "";
            return save(d, { [archive.key]: going ? new Date().toISOString() : null });
          } : undefined}
          onCancel={() => setEditing(null)} onSave={save} onDelete={editing.id ? () => remove(editing) : undefined} />
      )}
    </section>
  );
}

function Editor<T extends Row>({ draft, fields, noun, onCancel, onSave, onDelete, extra, addExtra, onComplete, archived, onArchive }: {
  draft: Partial<T>; fields: Field[]; noun: string; addExtra?: ReactNode; onComplete?: (d: Partial<T>) => Promise<string>;
  archived?: boolean; onArchive?: (d: Partial<T>) => Promise<string>;
  extra?: (draft: Partial<T>, set: (key: string, value: unknown) => void) => ReactNode;
  onCancel: () => void; onSave: (d: Partial<T>) => Promise<string>; onDelete?: () => void;
}) {
  const [d, setD] = useState<Record<string, unknown>>(() => ({ ...draft }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: string, v: unknown) => setD((cur) => ({ ...cur, [k]: v }));
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...draft });
  // Clicking outside never closes it; Cancel, the X or Esc do, and ask first if anything changed
  const cancel = () => { if (okToDiscard(dirty)) onCancel(); };
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") cancelRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(await onSave(d as Partial<T>));
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-label={`${d.id ? "Edit" : "Add"} ${noun}`}
        className={`card max-h-[92vh] w-full ${extra ? "max-w-4xl" : "max-w-2xl"} overflow-y-auto rounded-b-none p-6 sm:rounded-b-card`}>
        <CloseX onClick={cancel} />
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl">{d.id ? `Edit ${noun}` : `Add ${noun}`}</h2>
          {archived && <span className="rounded-full border border-line px-2.5 py-0.5 text-[.75rem] text-muted">Archived</span>}
          {addExtra}
        </div>
        <div className="mt-4 grid gap-x-4 gap-y-3 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.key} className={`block ${f.wide || f.type === "textarea" ? "sm:col-span-2" : ""}`}>
              <span className="mb-1 block text-[.82rem] text-muted">{f.label}{f.required && " *"}</span>
              <FieldInput f={f} value={d[f.key]} draft={d} onChange={(v) => set(f.key, v)} />
            </label>
          ))}
        </div>
        {extra?.(d as Partial<T>, set)}
        {error && <p className="mt-4 text-[.9rem] text-danger" role="alert">{error}</p>}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button type="submit" className="btn !py-2" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="btn btn-ghost !py-2" onClick={cancel}>Cancel</button>
          {onComplete && (
            <button type="button" className="btn btn-ghost !border-accent/60 !py-2 !text-accent" disabled={busy}
              title={`Done with this ${noun}? Saves it as completed.`}
              onClick={async () => { setBusy(true); setError(await onComplete(d as Partial<T>)); setBusy(false); }}>✓ Mark completed</button>
          )}
          {onArchive && (
            <button type="button" className="btn btn-ghost !py-2" disabled={busy}
              title={archived ? `Bring this ${noun} back to the main list.` : `Retired? Moves it to Archived. Its history stays.`}
              onClick={async () => { setBusy(true); setError(await onArchive(d as Partial<T>)); setBusy(false); }}>
              {archived ? "↩ Restore" : "Archive"}
            </button>
          )}
          {onDelete && <button type="button" className="ml-auto text-[.85rem] text-muted underline hover:text-danger" onClick={onDelete}>Delete</button>}
        </div>
      </form>
    </div>
  );
}

function FieldInput({ f, value, draft, onChange }: { f: Field; value: unknown; draft: Record<string, unknown>; onChange: (v: unknown) => void }) {
  const options = typeof f.options === "function" ? f.options(draft) : f.options;
  const v = value == null ? "" : String(value);
  const listId = f.suggest ? `suggest-${f.key}` : undefined;
  switch (f.type) {
    case "checkbox":
      return (
        <span className="flex min-h-[3rem] items-center gap-2 text-[.9rem]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          {f.placeholder}
        </span>
      );
    case "textarea":
      return <textarea className="input min-h-[5rem]" value={v} maxLength={5000} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
    case "select":
      return (
        <select className="input capitalize" value={v} required={f.required} onChange={(e) => onChange(e.target.value)}>
          {!f.required && <option value="">—</option>}
          {options?.map((o) => <option key={optValue(o)} value={optValue(o)}>{optLabel(o)}</option>)}
        </select>
      );
    case "money":
      return (
        <span className="relative block">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
          <input className="input !pl-7" type="number" inputMode="decimal" step="0.01" value={v} required={f.required} placeholder="0.00"
            onChange={(e) => onChange(e.target.value)} />
        </span>
      );
    case "number":
      return <input className="input" type="number" inputMode="decimal" step="any" value={v} required={f.required} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
    case "date":
      return <input className="input" type="date" value={v} required={f.required} onChange={(e) => onChange(e.target.value)} />;
    default:
      return (
        <>
          <input className="input" type="text" value={v} required={f.required} placeholder={f.placeholder} list={listId} onChange={(e) => onChange(e.target.value)} />
          {f.suggest && <datalist id={listId}>{f.suggest.map((s) => <option key={s} value={s} />)}</datalist>}
        </>
      );
  }
}

/** A row of small totals shown above a list. */
export function Totals({ items }: { items: { label: string; value: ReactNode; tone?: "good" | "bad" }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="rounded-card border border-line bg-bg2 px-4 py-3">
          <dt className="text-[.75rem] text-muted">{i.label}</dt>
          <dd className={`font-mono text-[1.05rem] ${i.tone === "bad" ? "text-danger" : i.tone === "good" ? "text-accent" : "text-ink"}`}>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Money shown green when positive, red when negative. */
export function Signed({ value }: { value: unknown }) {
  const n = num(value);
  return <span className={`font-mono ${n < 0 ? "text-danger" : n > 0 ? "text-accent" : "text-muted"}`}>{money(n)}</span>;
}

export { day };
