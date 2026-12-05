"use client";

import { useEffect, useRef } from "react";
import { SqlPipelineStage, SqlRunResult, SqlStep, SqlTable } from "@/lib/sql-engine";
import {
  Database,
  Table2,
  ScanSearch,
  Trash2,
  PlusCircle,
  Sparkle,
  ChevronRight,
  ListOrdered,
  Pencil,
  CircleMinus,
  CirclePlus,
} from "lucide-react";

const KIND_META: Record<
  string,
  { label: string; dot: string; chipActive: string; chipIdle: string }
> = {
  create: {
    label: "CREATE",
    dot: "bg-violet-500",
    chipActive: "border-violet-400 bg-violet-50 text-violet-800",
    chipIdle: "border-zinc-200 bg-white text-zinc-500",
  },
  insert: {
    label: "INSERT",
    dot: "bg-emerald-500",
    chipActive: "border-emerald-400 bg-emerald-50 text-emerald-800",
    chipIdle: "border-zinc-200 bg-white text-zinc-500",
  },
  select: {
    label: "SELECT",
    dot: "bg-zinc-500",
    chipActive: "border-zinc-400 bg-zinc-100 text-zinc-800",
    chipIdle: "border-zinc-200 bg-white text-zinc-500",
  },
  update: {
    label: "UPDATE",
    dot: "bg-amber-500",
    chipActive: "border-amber-400 bg-amber-50 text-amber-800",
    chipIdle: "border-zinc-200 bg-white text-zinc-500",
  },
  delete: {
    label: "DELETE",
    dot: "bg-rose-500",
    chipActive: "border-rose-400 bg-rose-50 text-rose-800",
    chipIdle: "border-zinc-200 bg-white text-zinc-500",
  },
  drop: {
    label: "DROP",
    dot: "bg-rose-700",
    chipActive: "border-rose-500 bg-rose-50 text-rose-800",
    chipIdle: "border-zinc-200 bg-white text-zinc-500",
  },
};

const PIPELINE_CHIP: Record<string, string> = {
  FROM: "border-emerald-300 bg-emerald-50 text-emerald-800",
  SCAN: "border-emerald-300 bg-emerald-50 text-emerald-800",
  INSERT: "border-emerald-300 bg-emerald-50 text-emerald-800",
  WHERE: "border-amber-300 bg-amber-50 text-amber-800",
  SET: "border-amber-300 bg-amber-50 text-amber-800",
  "ORDER BY": "border-violet-300 bg-violet-50 text-violet-800",
  LIMIT: "border-rose-300 bg-rose-50 text-rose-800",
  DELETE: "border-rose-300 bg-rose-50 text-rose-800",
  DROP: "border-rose-300 bg-rose-50 text-rose-800",
  SELECT: "border-zinc-400 bg-zinc-100 text-zinc-800",
  AGGREGATE: "border-zinc-400 bg-zinc-100 text-zinc-800",
  CREATE: "border-violet-300 bg-violet-50 text-violet-800",
};

function fmtCell(v: string | number | null): string {
  if (v === null) return "NULL";
  return String(v);
}

function cellClass(v: string | number | null): string {
  if (v === null) return "text-zinc-400 italic";
  if (typeof v === "number") return "text-zinc-800";
  return "text-zinc-600";
}

/* -------------------------------------------------------------------------- */
/* Query pipeline: clause-by-clause flow of rows (FROM -> WHERE -> ...)        */
/* -------------------------------------------------------------------------- */

function PipelineStrip({ stages }: { stages: SqlPipelineStage[] }) {
  return (
    <div
      className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-gradient-to-r from-zinc-50 to-white px-2.5 py-2"
      role="group"
      aria-label="How rows flowed through each clause of the statement"
    >
      <span className="mr-1 hidden shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 sm:flex">
        <ListOrdered className="h-3 w-3" aria-hidden /> query plan
      </span>
      {stages.map((st, i) => (
        <div key={i} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-300" aria-hidden />}
          <div
            className={`sql-stage-in rounded-lg border px-2 py-1 text-[11px] leading-tight ${
              PIPELINE_CHIP[st.clause] ?? "border-zinc-200 bg-white text-zinc-700"
            }`}
            title={`${st.clause} — rows in: ${st.rowsIn}, rows out: ${st.rowsOut}`}
          >
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono font-bold">{st.clause}</span>
              <span className="max-w-40 truncate font-mono text-[10px] opacity-75" title={st.detail}>
                {st.detail}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[10px] font-semibold opacity-90">
              {st.rowsIn === st.rowsOut
                ? `${st.rowsOut} row${st.rowsOut === 1 ? "" : "s"}`
                : `${st.rowsIn} → ${st.rowsOut} row${st.rowsOut === 1 ? "" : "s"}`}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Table card: live diff highlighting, diff badges, column types              */
/* -------------------------------------------------------------------------- */

function DiffBadge({
  kind,
  count,
}: {
  kind: "add" | "upd" | "del";
  count: number;
}) {
  if (count <= 0) return null;
  const conf = {
    add: { cls: "bg-emerald-100 text-emerald-700", icon: CirclePlus, sign: "+", title: "rows added" },
    upd: { cls: "bg-amber-100 text-amber-700", icon: Pencil, sign: "~", title: "rows updated" },
    del: { cls: "bg-rose-100 text-rose-700", icon: CircleMinus, sign: "−", title: "rows deleted" },
  }[kind];
  const Icon = conf.icon;
  return (
    <span
      className={`flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${conf.cls}`}
      title={`${conf.sign}${count} ${conf.title}`}
      aria-label={`${conf.title}: ${count}`}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {conf.sign}
      {count}
    </span>
  );
}

function TableCard({
  table,
  prevTable,
  step,
}: {
  table: SqlTable;
  prevTable?: SqlTable;
  step: SqlStep;
}) {
  const change = step.change?.table.toLowerCase() === table.name.toLowerCase() ? step.change : undefined;
  const added = new Set(change?.added ?? []);
  const updated = new Set(change?.updated ?? []);
  const removedRows = (change?.removed ?? [])
    .map((i) => prevTable?.rows[i])
    .filter((r): r is (string | number | null)[] => Array.isArray(r));
  const hasDiff = added.size + updated.size + removedRows.length > 0;
  const types = table.types;

  return (
    <div
      className={`overflow-hidden rounded-xl border bg-white shadow-sm transition-colors ${
        hasDiff ? "border-emerald-300 ring-1 ring-emerald-200" : "border-zinc-200"
      }`}
    >
      <div className="flex items-center gap-2 border-b border-zinc-100 bg-zinc-50 px-3 py-2">
        <Table2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        <span className="truncate font-mono text-sm font-semibold text-zinc-800">{table.name}</span>
        <span className="ml-auto shrink-0 rounded-full bg-zinc-200/80 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
          {table.rows.length} {table.rows.length === 1 ? "row" : "rows"}
        </span>
        <DiffBadge kind="add" count={added.size} />
        <DiffBadge kind="upd" count={updated.size} />
        <DiffBadge kind="del" count={removedRows.length} />
        {change?.newTable && (
          <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
            <Sparkle className="h-2.5 w-2.5" /> new
          </span>
        )}
      </div>
      {table.columns.length > 0 ? (
        <div className="max-h-72 overflow-y-auto fc-scroll">
          <table className="w-full border-collapse font-mono text-xs" aria-label={`Table ${table.name}`}>
            <thead>
              <tr>
                <th
                  className="w-8 border-b border-zinc-200 bg-zinc-50/80 px-2 py-1.5 text-right font-semibold text-zinc-300"
                  aria-label="Row number"
                >
                  #
                </th>
                {table.columns.map((c, ci) => (
                  <th
                    key={c}
                    className="whitespace-nowrap border-b border-zinc-200 bg-zinc-50/80 px-3 py-1.5 text-left text-zinc-500"
                  >
                    <div className="font-semibold">{c}</div>
                    {types?.[ci] && (
                      <div className="text-[9px] font-medium uppercase tracking-wide text-zinc-400">
                        {types[ci]}
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, ri) => {
                const isAdded = added.has(ri);
                const isUpdated = updated.has(ri);
                return (
                  <tr
                    key={ri}
                    className={`transition-colors ${
                      isAdded
                        ? "sql-row-add bg-emerald-50"
                        : isUpdated
                          ? "sql-row-upd bg-amber-50"
                          : "hover:bg-zinc-50"
                    }`}
                  >
                    <td
                      className={`border-b border-zinc-50 px-2 py-1.5 text-right text-[10px] tabular-nums ${
                        isAdded ? "text-emerald-500" : isUpdated ? "text-amber-500" : "text-zinc-300"
                      }`}
                    >
                      {ri + 1}
                    </td>
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`whitespace-nowrap border-b border-zinc-50 px-3 py-1.5 ${cellClass(cell)}`}
                      >
                        {fmtCell(cell)}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {removedRows.map((row, ri) => (
                <tr key={`ghost-${ri}`} className="sql-row-add bg-rose-50/70" title="This row was deleted">
                  <td className="border-b border-rose-100 px-2 py-1.5 text-right text-[10px] text-rose-400">
                    <CircleMinus className="ml-auto h-3 w-3" aria-hidden />
                  </td>
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="whitespace-nowrap border-b border-rose-100 px-3 py-1.5 font-mono text-xs text-rose-400 line-through"
                    >
                      {fmtCell(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {table.rows.length === 0 && removedRows.length === 0 && (
            <p className="flex items-center gap-1.5 px-3 py-3 text-xs text-zinc-400">
              <PlusCircle className="h-3.5 w-3.5" /> no rows yet
            </p>
          )}
        </div>
      ) : (
        <p className="px-3 py-3 text-xs text-zinc-400">empty table</p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Result set for SELECT statements                                           */
/* -------------------------------------------------------------------------- */

function ResultSet({ step }: { step: SqlStep }) {
  if (!step.resultRows || !step.resultColumns) return null;
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 shadow-sm">
      <div className="flex items-center gap-2 border-b border-zinc-700/60 px-3 py-2">
        <ScanSearch className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden />
        <span className="font-mono text-xs font-semibold text-zinc-200">Result set</span>
        <span className="ml-auto rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
          {step.resultRows.length} {step.resultRows.length === 1 ? "row" : "rows"}
        </span>
      </div>
      <div className="max-h-56 overflow-y-auto fc-scroll">
        <table className="w-full border-collapse font-mono text-xs" aria-label="Query result set">
          <thead>
            <tr>
              {step.resultColumns.map((c) => (
                <th
                  key={c}
                  className="whitespace-nowrap border-b border-zinc-700 px-3 py-1.5 text-left font-semibold text-zinc-400"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {step.resultRows.map((row, ri) => (
              <tr key={ri} className="hover:bg-zinc-800/60">
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`whitespace-nowrap border-b border-zinc-800 px-3 py-1.5 ${
                      cell === null ? "italic text-zinc-500" : "text-emerald-300"
                    }`}
                  >
                    {fmtCell(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {step.resultRows.length === 0 && (
          <p className="px-3 py-3 text-xs text-zinc-500">no matching rows</p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main view                                                                  */
/* -------------------------------------------------------------------------- */

export function SqlTablesView({
  run,
  stepIdx,
  onJump,
  playing = false,
}: {
  run: SqlRunResult;
  stepIdx: number;
  onJump: (i: number) => void;
  /** true while playback is running — hides the result-set terminal */
  playing?: boolean;
}) {
  const idx = Math.min(Math.max(stepIdx, 0), run.steps.length - 1);
  const step = run.steps[idx];
  const prev = idx > 0 ? run.steps[idx - 1] : null;
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // keep the active statement chip visible in the strip
  useEffect(() => {
    chipRefs.current[idx]?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
  }, [idx]);

  if (!step) return null;

  const dropped = step.change?.droppedTable
    ? prev?.db.find((t) => t.name.toLowerCase() === step.change!.table.toLowerCase())
    : undefined;

  // show the table that just changed first, the rest keep their order
  const changedName = step.change?.table.toLowerCase();
  const tables = [...step.db].sort(
    (a, b) =>
      (a.name.toLowerCase() === changedName ? 0 : 1) - (b.name.toLowerCase() === changedName ? 0 : 1),
  );

  const totalRows = step.db.reduce((n, t) => n + t.rows.length, 0);
  const meta = KIND_META[step.kind] ?? KIND_META.select;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* statement strip: click to jump to a statement */}
      <div
        className="flex gap-1.5 overflow-x-auto pb-1 fc-scroll"
        role="group"
        aria-label="Statements in the script"
      >
        {run.steps.map((s, i) => {
          const km = KIND_META[s.kind] ?? KIND_META.select;
          const visited = i <= idx;
          return (
            <button
              key={i}
              ref={(el) => {
                chipRefs.current[i] = el;
              }}
              onClick={() => onJump(i)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                i === idx
                  ? km.chipActive
                  : visited
                    ? km.chipIdle
                    : "border-dashed border-zinc-200 bg-white text-zinc-400 hover:border-zinc-300 hover:text-zinc-500"
              }`}
              title={s.desc}
              aria-label={`Jump to statement ${i + 1}: ${km.label}`}
              aria-pressed={i === idx}
            >
              <span className={`inline-block h-2 w-2 rounded-full ${km.dot}`} aria-hidden />
              <span className="font-mono">{i + 1}</span>
              <span>{km.label}</span>
              {s.target && (
                <span className="hidden font-mono text-[10px] opacity-70 sm:inline">{s.target}</span>
              )}
              {s.error && <span aria-hidden className="text-rose-500">!</span>}
            </button>
          );
        })}
      </div>

      {/* current statement + affected rows */}
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${meta.dot}`}
            aria-hidden
            title={meta.label}
          />
          <code className="block min-w-0 flex-1 truncate font-mono text-xs font-medium text-zinc-800" title={step.sql}>
            {step.sql}
          </code>
          {typeof step.affected === "number" && (
            <span className="shrink-0 rounded-full bg-emerald-200/70 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
              {step.affected} row{step.affected === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[11px] text-emerald-700">{step.desc}</p>
      </div>

      {/* query pipeline: how rows flow through each clause */}
      {step.pipeline && step.pipeline.length > 0 && <PipelineStrip stages={step.pipeline} />}

      {/* result set for SELECTs — hidden while the visualization is running */}
      {playing && step.resultRows ? (
        <div
          className="flex items-center gap-2 rounded-xl border border-zinc-200 border-dashed bg-zinc-50 px-3 py-2 text-xs text-zinc-400"
          role="status"
        >
          <ScanSearch className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Result set hidden during playback — pause or scrub to inspect it
        </div>
      ) : (
        <ResultSet step={step} />
      )}

      {/* tables */}
      <div className="min-h-0 flex-1 overflow-y-auto fc-scroll">
        <div className="mb-2 flex items-center gap-2 px-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            database
          </span>
          <span className="h-px flex-1 bg-zinc-100" aria-hidden />
          <span className="font-mono text-[10px] font-semibold text-zinc-400">
            {step.db.length} table{step.db.length === 1 ? "" : "s"} · {totalRows} row
            {totalRows === 1 ? "" : "s"}
          </span>
        </div>
        {step.db.length === 0 && !dropped ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 text-sm text-zinc-400">
            <Database className="h-8 w-8" aria-hidden />
            Empty database — run a CREATE TABLE to get started
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {tables.map((t) => (
              <TableCard
                key={t.name}
                table={t}
                prevTable={prev?.db.find((x) => x.name.toLowerCase() === t.name.toLowerCase())}
                step={step}
              />
            ))}
            {dropped && (
              <div
                className="rounded-xl border-2 border-dashed border-rose-300 bg-rose-50/60 p-3"
                aria-label={`Dropped table ${dropped.name}`}
              >
                <div className="mb-2 flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-rose-500" aria-hidden />
                  <span className="font-mono text-sm font-semibold text-rose-600 line-through">
                    {dropped.name}
                  </span>
                  <span className="ml-auto rounded-full bg-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    dropped
                  </span>
                </div>
                <table className="w-full border-collapse font-mono text-xs opacity-60" aria-hidden>
                  <thead>
                    <tr>
                      {dropped.columns.map((c) => (
                        <th key={c} className="border-b border-rose-200 px-3 py-1.5 text-left text-rose-400">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dropped.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className="border-b border-rose-100 px-3 py-1.5 text-rose-400 line-through"
                          >
                            {fmtCell(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
