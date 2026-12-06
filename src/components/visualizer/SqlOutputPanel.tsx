"use client";

// ---------------------------------------------------------------------------
// SqlOutputPanel — quality-of-life result viewer for the sidebar Output tab.
//
// In SQL mode the Output tab shows, for every executed statement up to the
// current step:
//   • SELECT results as a rich, sortable table (click a column header to
//     sort; NULLs always sort last) with row count, Copy CSV and Download CSV
//   • every other statement as a compact status line (created / dropped /
//     rows affected / error)
//
// The main visualization pane never shows result sets — they live here only.
// ---------------------------------------------------------------------------

import { useMemo, useState } from "react";
import { SqlRunResult, SqlStep, SqlValue } from "@/lib/sql-engine";
import { copyText, downloadText, toCsv } from "@/lib/csv";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  ClipboardCopy,
  Download,
  Table2,
} from "lucide-react";

type SortState = { col: number; dir: "asc" | "desc" } | null;

/** NULLs always last, numbers numerically, everything else locale-aware. */
function compareVals(a: SqlValue, b: SqlValue, dir: "asc" | "desc"): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  let c: number;
  if (typeof a === "number" && typeof b === "number") c = a - b;
  else c = String(a).localeCompare(String(b), undefined, { numeric: true });
  return dir === "asc" ? c : -c;
}

/* -------------------------------------------------------------------------- */
/* One SELECT result: sortable columns + CSV copy/download                    */
/* -------------------------------------------------------------------------- */

function ResultBlock({ step, stmtNo }: { step: SqlStep; stmtNo: number }) {
  const { toast } = useToast();
  const [sort, setSort] = useState<SortState>(null);
  const cols = step.resultColumns ?? [];
  const allRows = step.resultRows ?? [];

  const rows = useMemo(() => {
    if (!sort) return allRows;
    return [...allRows].sort((a, b) => compareVals(a[sort.col], b[sort.col], sort.dir));
  }, [allRows, sort]);

  const toggleSort = (ci: number) =>
    setSort((s) =>
      s?.col === ci ? (s.dir === "asc" ? { col: ci, dir: "desc" } : null) : { col: ci, dir: "asc" },
    );

  const copyCsv = async () => {
    const ok = await copyText(toCsv(cols, allRows));
    toast(
      ok
        ? {
            title: `Copied ${allRows.length} row${allRows.length === 1 ? "" : "s"} as CSV`,
            description: `Query ${stmtNo} result is on your clipboard.`,
          }
        : { title: "Copy failed", description: "Your browser blocked clipboard access." },
    );
  };

  const downloadCsv = () => {
    downloadText(toCsv(cols, allRows), `query-${stmtNo}-result.csv`);
    toast({ title: "CSV downloaded", description: `query-${stmtNo}-result.csv` });
  };

  const sortIcon = (ci: number) =>
    sort?.col === ci ? (
      sort.dir === "asc" ? (
        <ArrowUp className="h-3 w-3" aria-hidden />
      ) : (
        <ArrowDown className="h-3 w-3" aria-hidden />
      )
    ) : (
      <ArrowUpDown className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-60" aria-hidden />
    );

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800/70">
      <div className="flex items-center gap-2 border-b border-zinc-700 bg-zinc-900/60 px-2.5 py-1.5">
        <Table2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden />
        <span className="shrink-0 font-mono text-[10px] font-bold text-zinc-500">#{stmtNo}</span>
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-400" title={step.sql}>
          {step.sql}
        </code>
        <span
          className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400"
          title={`${allRows.length} rows returned`}
        >
          {allRows.length} row{allRows.length === 1 ? "" : "s"}
        </span>
        <button
          onClick={copyCsv}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-emerald-400"
          aria-label={`Copy query ${stmtNo} result as CSV`}
          title="Copy as CSV"
        >
          <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />
        </button>
        <button
          onClick={downloadCsv}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-emerald-400"
          aria-label={`Download query ${stmtNo} result as CSV`}
          title="Download as CSV"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <div className="max-h-56 overflow-y-auto fc-scroll">
        {cols.length > 0 ? (
          <table className="w-full border-collapse font-mono text-xs" aria-label={`Query ${stmtNo} result`}>
            <thead>
              <tr>
                {cols.map((c, ci) => (
                  <th key={ci} className="border-b border-zinc-700 px-3 py-1.5 text-left">
                    <button
                      onClick={() => toggleSort(ci)}
                      className={`group flex items-center gap-1 rounded px-0.5 font-semibold transition-colors hover:text-emerald-300 ${
                        sort?.col === ci ? "text-emerald-400" : "text-zinc-400"
                      }`}
                      aria-label={`Sort by ${c}`}
                      title={`Sort by ${c}${sort?.col === ci ? ` (${sort.dir === "asc" ? "ascending — click again for descending" : "descending"})` : ""}`}
                    >
                      {c}
                      <span aria-hidden>{sortIcon(ci)}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="transition-colors hover:bg-zinc-700/40">
                  {r.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`whitespace-nowrap border-b border-zinc-700/50 px-3 py-1 ${
                        cell === null
                          ? "italic text-zinc-500"
                          : typeof cell === "number"
                            ? "text-emerald-300/90"
                            : "text-zinc-200"
                      }`}
                    >
                      {cell === null ? "NULL" : String(cell)}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={cols.length} className="px-3 py-2.5 text-[11px] text-zinc-500">
                    no rows returned
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <p className="px-3 py-2.5 text-[11px] text-zinc-500">empty result</p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main panel: every executed statement up to the current step                */
/* -------------------------------------------------------------------------- */

export function SqlOutputPanel({ run, stepIdx }: { run: SqlRunResult; stepIdx: number }) {
  const idx = Math.min(Math.max(stepIdx, 0), run.steps.length - 1);
  const shown = run.steps.slice(0, idx + 1);

  if (shown.length === 0) {
    return (
      <p className="text-sm text-zinc-500">
        Run a SQL script — every statement&apos;s output appears here: result tables for SELECTs,
        status lines for INSERT / UPDATE / DELETE / CREATE / DROP.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2" aria-label="SQL statement output">
      {shown.map((s, i) =>
        s.resultRows && s.resultColumns ? (
          <ResultBlock key={i} step={s} stmtNo={i + 1} />
        ) : (
          <div
            key={i}
            className="flex items-start gap-1.5 px-1 font-mono text-[11px] leading-relaxed"
          >
            <ChevronRight className="mt-0.5 h-3 w-3 shrink-0 text-zinc-600" aria-hidden />
            <span className="shrink-0 text-zinc-600">{i + 1}.</span>
            <span className={s.error ? "text-rose-400" : "text-zinc-400"}>
              {s.error ?? s.desc}
            </span>
            {typeof s.affected === "number" && !s.error && (
              <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 font-bold text-emerald-400">
                {s.affected} row{s.affected === 1 ? "" : "s"}
              </span>
            )}
          </div>
        ),
      )}
    </div>
  );
}
