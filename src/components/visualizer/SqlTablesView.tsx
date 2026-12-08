"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { SqlPipelineStage, SqlRunResult, SqlStep, SqlTable } from "@/lib/sql-engine";
import { copyText, toCsv } from "@/lib/csv";
import { useToast } from "@/hooks/use-toast";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Database,
  Table2,
  Trash2,
  PlusCircle,
  Sparkle,
  ChevronRight,
  ListOrdered,
  Pencil,
  CircleMinus,
  CirclePlus,
  Filter,
  KeyRound,
  ArrowRight,
  GitMerge,
  Info,
  Search,
  ClipboardCopy,
  History,
  Hourglass,
  CheckCircle2,
  Undo2,
} from "lucide-react";

const KIND_META: Record<
  string,
  { label: string; dot: string; chipActive: string; chipIdle: string }
> = {
  create: {
    label: "CREATE",
    dot: "bg-violet-500",
    chipActive: "border-violet-400 bg-violet-50 text-violet-800 dark:border-violet-800/70 dark:bg-violet-950/40 dark:text-violet-300",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  insert: {
    label: "INSERT",
    dot: "bg-emerald-500",
    chipActive: "border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  select: {
    label: "SELECT",
    dot: "bg-zinc-500",
    chipActive: "border-zinc-400 bg-zinc-100 text-zinc-800 dark:text-zinc-200 dark:border-zinc-600 dark:bg-zinc-800",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  update: {
    label: "UPDATE",
    dot: "bg-amber-500",
    chipActive: "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  delete: {
    label: "DELETE",
    dot: "bg-rose-500",
    chipActive: "border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  drop: {
    label: "DROP",
    dot: "bg-rose-700",
    chipActive: "border-rose-500 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  begin: {
    label: "BEGIN",
    dot: "bg-teal-500",
    chipActive: "border-teal-400 bg-teal-50 text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/40 dark:text-teal-300",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  commit: {
    label: "COMMIT",
    dot: "bg-emerald-600",
    chipActive: "border-emerald-500 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
  rollback: {
    label: "ROLLBACK",
    dot: "bg-rose-600",
    chipActive: "border-rose-500 bg-rose-100 text-rose-900 dark:border-rose-700 dark:bg-rose-900/50 dark:text-rose-200",
    chipIdle: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
  },
};

const PIPELINE_CHIP: Record<string, string> = {
  FROM: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  SCAN: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  INSERT: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  JOIN: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  WHERE: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  SET: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  GROUP: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
  AGGREGATE: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
  HAVING: "border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-300",
  DISTINCT: "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300",
  "ORDER BY": "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300",
  LIMIT: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  DELETE: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  DROP: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  SELECT: "border-zinc-400 bg-zinc-100 text-zinc-800 dark:text-zinc-200 dark:border-zinc-600 dark:bg-zinc-800",
  CREATE: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300",
};

function fmtCell(v: string | number | null): string {
  if (v === null) return "NULL";
  return String(v);
}

function cellClass(v: string | number | null): string {
  if (v === null) return "text-zinc-400 dark:text-zinc-500 italic";
  if (typeof v === "number") return "text-zinc-800 dark:text-zinc-200";
  return "text-zinc-600 dark:text-zinc-300";
}

/* -------------------------------------------------------------------------- */
/* Undo timeline: shows which statements a transaction committed vs undone     */
/* -------------------------------------------------------------------------- */

type TxnState = "none" | "open" | "committed" | "reverted";

const TXN_SEG_CLASS: Record<TxnState, string> = {
  none: "bg-zinc-200 dark:bg-zinc-700",
  open: "bg-amber-400 dark:bg-amber-500",
  committed: "bg-emerald-500",
  reverted: "bg-rose-500/60",
};

const TXN_STATE_NAME: Record<TxnState, string> = {
  none: "outside transaction",
  open: "staged (uncommitted)",
  committed: "committed",
  reverted: "undone by rollback",
};

const TXN_ICON: Record<"begin" | "commit" | "rollback", typeof Hourglass> = {
  begin: Hourglass,
  commit: CheckCircle2,
  rollback: Undo2,
};

const TXN_ICON_CLASS: Record<"begin" | "commit" | "rollback", string> = {
  begin: "text-teal-600 dark:text-teal-400",
  commit: "text-emerald-600 dark:text-emerald-400",
  rollback: "text-rose-600 dark:text-rose-400",
};

/** Classify every step: outside a transaction, staged, committed or reverted. */
function txnStatePerStep(steps: SqlStep[]): TxnState[] {
  const out: TxnState[] = steps.map(() => "none");
  const open: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    const action = steps[i].txn?.action;
    if (action === "begin") {
      open.length = 0;
      open.push(i);
      continue;
    }
    if (open.length > 0) {
      out[i] = "open";
      open.push(i);
    }
    if (action === "commit") {
      for (const j of open) out[j] = "committed";
      open.length = 0;
      out[i] = "committed";
    } else if (action === "rollback") {
      for (const j of open) out[j] = "reverted";
      open.length = 0;
      out[i] = "reverted";
    }
  }
  return out;
}

function TransactionTimeline({
  states,
  run,
  idx,
  onJump,
}: {
  states: TxnState[];
  run: SqlRunResult;
  idx: number;
  onJump: (i: number) => void;
}) {
  return (
    <div
      className="rounded-lg border border-zinc-200 bg-gradient-to-r from-zinc-50 to-white px-2.5 py-2 dark:border-zinc-800 dark:from-zinc-900/60 dark:to-zinc-900"
      role="group"
      aria-label="Undo timeline — which statements the transaction committed or rolled back"
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
          <History className="h-3 w-3" aria-hidden /> undo timeline
        </span>
        <span className="flex items-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
          <span className="h-2 w-2 rounded-sm bg-amber-400 dark:bg-amber-500" aria-hidden /> staged
        </span>
        <span className="flex items-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
          <span className="h-2 w-2 rounded-sm bg-emerald-500" aria-hidden /> committed
        </span>
        <span className="flex items-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
          <span className="h-2 w-2 rounded-sm bg-rose-500/60" aria-hidden /> undone
        </span>
      </div>
      {/* one segment per statement, colored by its transaction fate */}
      <div className="flex gap-0.5">
        {run.steps.map((s, i) => {
          const state = states[i];
          const isTxn = s.txn?.action;
          return (
            <button
              key={i}
              onClick={() => onJump(i)}
              className={`h-2.5 min-w-[6px] flex-1 rounded-sm transition-opacity hover:opacity-70 ${TXN_SEG_CLASS[state]} ${
                i === idx ? "ring-2 ring-zinc-500 ring-offset-1 ring-offset-white dark:ring-zinc-300 dark:ring-offset-zinc-900" : ""
              }`}
              title={`Step ${i + 1} — ${TXN_STATE_NAME[state]}${isTxn ? ` (${isTxn})` : ""}`}
              aria-label={`Jump to step ${i + 1}, ${TXN_STATE_NAME[state]}${isTxn ? `, ${isTxn}` : ""}`}
              aria-current={i === idx}
            />
          );
        })}
      </div>
      {/* control markers under their segment — icon only, name in tooltip */}
      <div className="mt-1 flex gap-0.5">
        {run.steps.map((s, i) => (
          <div key={i} className="flex min-w-[6px] flex-1 justify-center">
            {s.txn ? (() => {
              const Icon = TXN_ICON[s.txn!.action];
              const name = s.txn!.action.toUpperCase();
              return (
                <span
                  className={`${TXN_ICON_CLASS[s.txn!.action]}`}
                  title={`${name}${s.txn!.staged > 0 ? ` — ${s.txn!.staged} statement${s.txn!.staged === 1 ? "" : "s"}` : ""}`}
                  aria-label={name}
                >
                  <Icon className="h-3 w-3" aria-hidden />
                </span>
              );
            })() : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Query pipeline: clause-by-clause flow of rows (FROM -> WHERE -> ...)        */
/* -------------------------------------------------------------------------- */

function PipelineStrip({ stages }: { stages: SqlPipelineStage[] }) {
  return (
    <div
      className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-gradient-to-r from-zinc-50 to-white dark:from-zinc-900/60 dark:to-zinc-900 px-2.5 py-2"
      role="group"
      aria-label="How rows flowed through each clause of the statement"
    >
      <span className="mr-1 hidden shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 sm:flex">
        <ListOrdered className="h-3 w-3" aria-hidden /> query plan
      </span>
      {stages.map((st, i) => (
        <div key={i} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden />}
          <div
            className={`sql-stage-in rounded-lg border px-2 py-1 text-[11px] leading-tight ${
              PIPELINE_CHIP[st.clause] ?? "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"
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
/* Query plan funnel: bar widths proportional to rows at each stage           */
/* -------------------------------------------------------------------------- */

function QueryFunnel({ stages }: { stages: SqlPipelineStage[] }) {
  const maxRows = Math.max(1, ...stages.flatMap((s) => [s.rowsIn, s.rowsOut]));
  return (
    <div
      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-3"
      role="group"
      aria-label="Query plan funnel — bar widths show how many rows each stage handled"
    >
      <div className="mb-2 flex items-center gap-1.5">
        <Filter className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" aria-hidden />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
          query plan funnel
        </span>
        <span className="ml-auto hidden text-[10px] text-zinc-400 dark:text-zinc-500 sm:inline">
          green bar = rows out · grey bar = rows in
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {stages.map((st, i) => {
          const inPct = (st.rowsIn / maxRows) * 100;
          const outPct = (st.rowsOut / maxRows) * 100;
          const dropped = st.rowsIn - st.rowsOut;
          const selectivity = st.rowsIn > 0 ? Math.round((st.rowsOut / st.rowsIn) * 100) : 100;
          return (
            <div key={i}>
              <div className="flex items-center gap-2">
                <span className="w-16 shrink-0 truncate font-mono text-[11px] font-bold text-zinc-600 dark:text-zinc-300" title={st.clause}>
                  {st.clause}
                </span>
                <div className="relative h-5 min-w-0 flex-1">
                  <div
                    className="funnel-bar sql-stage-in absolute inset-y-0 left-0 rounded bg-zinc-200/70 dark:bg-zinc-700/70"
                    style={{ width: `${Math.max(inPct, 2)}%` }}
                    aria-hidden
                  />
                  <div
                    className="funnel-bar sql-stage-in absolute inset-y-0 left-0 rounded bg-emerald-500/90"
                    style={{ width: `${Math.max(outPct, 2)}%` }}
                    title={`${st.clause} (${st.detail}): ${st.rowsIn} rows in, ${st.rowsOut} rows out`}
                  />
                </div>
                <span className="w-28 shrink-0 text-right font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                  {st.rowsIn} → {st.rowsOut}
                  {dropped > 0 && <span className="ml-1 text-rose-500">−{dropped}</span>}
                </span>
                <span
                  className="hidden w-10 shrink-0 text-right font-mono text-[10px] text-zinc-400 dark:text-zinc-500 sm:inline"
                  title="selectivity: rows out ÷ rows in"
                >
                  {selectivity}%
                </span>
              </div>
              <div className="truncate pl-[72px] pr-2 pt-0.5 text-[10px] text-zinc-400 dark:text-zinc-500" title={st.detail}>
                {st.detail}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Join flow: which left rows matched, which were dropped / NULL-padded       */
/* -------------------------------------------------------------------------- */

const JOIN_MAX_PILLS = 8;

function JoinPill({
  label,
  matches,
  variant,
  index,
}: {
  label: string;
  /** match count (undefined = plain right-table row) */
  matches?: number;
  variant: "matched" | "dropped" | "padded" | "plain";
  index: number;
}) {
  const cls = {
    matched: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
    dropped: "border-rose-300 bg-rose-50 text-rose-600 dark:text-rose-400 dark:border-rose-800 dark:bg-rose-950/40 line-through decoration-rose-300",
    padded: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
    plain: "border-zinc-200 dark:border-zinc-800 bg-white text-zinc-600 dark:text-zinc-300 dark:bg-zinc-800",
  }[variant];
  const aria =
    matches === undefined
      ? undefined
      : matches > 0
        ? `${matches} matching row${matches === 1 ? "" : "s"}`
        : variant === "padded"
          ? "no match — padded with NULLs (LEFT JOIN)"
          : "no match — dropped (INNER JOIN)";
  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: Math.min(index * 0.04, 0.4), duration: 0.25 }}
      className={`flex items-center justify-between gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] ${cls}`}
      aria-label={aria}
    >
      <span className="truncate">{label}</span>
      {matches !== undefined && matches > 0 && (
        <span className="shrink-0 rounded-full bg-emerald-200/80 px-1 font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300" aria-hidden>
          ×{matches}
        </span>
      )}
      {matches === 0 && variant === "padded" && (
        <span className="shrink-0 rounded-full bg-amber-200/80 px-1 font-bold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300" aria-hidden>
          NULL
        </span>
      )}
      {matches === 0 && variant === "dropped" && (
        <span className="shrink-0 rounded-full bg-rose-200/80 px-1 font-bold text-rose-700 dark:bg-rose-900/60 dark:text-rose-300" aria-hidden>
          0
        </span>
      )}
    </motion.div>
  );
}

function JoinFlow({ step }: { step: SqlStep }) {
  const join = step.join!;
  const isRight = join.type === "right";
  // a RIGHT JOIN keeps every right row — display it with the roles swapped so
  // the "kept" side is always on the left of the diagram
  const primaryName = isRight ? join.rightTable : join.leftTable;
  const primaryRows = isRight ? join.rightRows : join.leftRows;
  const primaryCounts = isRight ? (join.rightMatchCounts ?? []) : join.leftMatchCounts;
  // source table rows for the pill labels — taken from the step's db snapshot.
  // SELECT never mutates tables, so the snapshot rows line up with the join
  // match counts computed during the scan.
  const leftTableData = step.db.find((t) => t.name === join.leftTable);
  const rightTableData = step.db.find((t) => t.name === join.rightTable);
  const left = { rows: leftTableData?.rows ?? [] };
  const right = { rows: rightTableData?.rows ?? [] };
  const primarySrc = isRight ? right : left;
  const secondaryName = isRight ? join.leftTable : join.rightTable;
  const secondaryRows = isRight ? join.leftRows : join.rightRows;
  const secondarySrc = isRight ? left : right;
  const typeLabel = join.type === "left" ? "LEFT" : isRight ? "RIGHT" : "INNER";
  const shown = Math.min(primaryRows, JOIN_MAX_PILLS);
  const stat = (n: number, label: string, cls: string) => (
    <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${cls}`}>{n} {label}</span>
  );
  return (
    <div
      className="rounded-xl border border-violet-200 bg-violet-50/50 dark:border-violet-900 dark:bg-violet-950/40 px-3 py-3"
      role="group"
      aria-label="How rows matched during the JOIN"
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <GitMerge className="h-3.5 w-3.5 text-violet-500" aria-hidden />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">join flow</span>
        {join.on && (
          <code className="max-w-72 truncate rounded bg-white dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-300 ring-1 ring-zinc-200 dark:ring-zinc-800" title={join.on}>
            ON {join.on}
          </code>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-1">
          <span
            className="rounded-full bg-violet-100 px-2 py-0.5 font-mono text-[10px] font-bold text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 soft-pulse"
            aria-hidden
          >
            {join.pairs} combined
          </span>
          {stat(join.matchedLeft, "matched", "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300")}
          {join.unmatchedLeft > 0 &&
            stat(
              join.unmatchedLeft,
              join.type === "inner" ? "dropped" : "null-padded",
              join.type === "inner" ? "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300" : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
            )}
        </span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:gap-3">
        {/* primary (kept) table rows */}
        <div className="min-w-0">
          <div className="mb-1 truncate text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
            {primaryName} <span className="font-normal text-zinc-400 dark:text-zinc-500">· {primaryRows} rows</span>
          </div>
          <div className="flex flex-col gap-1">
            {Array.from({ length: shown }, (_, i) => {
              const matches = primaryCounts[i] ?? 0;
              const label = primarySrc?.rows[i]?.[0] != null ? String(primarySrc.rows[i][0]) : `row ${i + 1}`;
              const variant =
                matches > 0 ? "matched" : join.type === "inner" ? "dropped" : "padded";
              return <JoinPill key={i} label={label} matches={matches} variant={variant} index={i} />;
            })}
            {primaryRows > JOIN_MAX_PILLS && (
              <div className="pl-1 text-[10px] text-zinc-400 dark:text-zinc-500">+{primaryRows - JOIN_MAX_PILLS} more rows</div>
            )}
          </div>
        </div>
        {/* animated row-flow connector: pulses showing rows streaming between tables */}
        <div className="flex flex-col items-center gap-1 pt-4">
          <ArrowRight className="h-4 w-4 text-violet-400" aria-hidden />
          <span className="hidden font-mono text-[9px] text-zinc-400 dark:text-zinc-500 sm:inline">
            {typeLabel}
          </span>
          <svg
            width="36"
            height="72"
            viewBox="0 0 36 72"
            className="hidden sm:block"
            aria-hidden
          >
            <defs>
              <marker id="join-flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#a78bfa" />
              </marker>
            </defs>
            {[16, 36, 56].map((y, i) => (
              <path
                key={y}
                d={`M 2 ${y} C 12 ${y}, 24 ${y}, 32 ${y}`}
                fill="none"
                stroke={i === 1 ? "#8b5cf6" : "#a78bfa"}
                strokeWidth={i === 1 ? 2 : 1.4}
                strokeLinecap="round"
                markerEnd="url(#join-flow-arrow)"
                className="join-flow-dash"
                opacity={i === 1 ? 0.9 : 0.5}
                style={{ animationDelay: `${i * 0.18}s` }}
              />
            ))}
          </svg>
        </div>
        {/* secondary table rows */}
        <div className="min-w-0">
          <div className="mb-1 truncate text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
            {secondaryName} <span className="font-normal text-zinc-400 dark:text-zinc-500">· {secondaryRows} rows</span>
          </div>
          <div className="flex flex-col gap-1">
            {Array.from({ length: Math.min(secondaryRows, JOIN_MAX_PILLS) }, (_, i) => (
              <JoinPill
                key={i}
                label={secondarySrc?.rows[i]?.[0] != null ? String(secondarySrc.rows[i][0]) : `row ${i + 1}`}
                variant="plain"
                index={i}
              />
            ))}
            {secondaryRows > JOIN_MAX_PILLS && (
              <div className="pl-1 text-[10px] text-zinc-400 dark:text-zinc-500">+{secondaryRows - JOIN_MAX_PILLS} more rows</div>
            )}
            {secondaryRows === 0 && <div className="pl-1 text-[10px] text-zinc-400 dark:text-zinc-500">empty table</div>}
          </div>
        </div>
      </div>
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
    add: { cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300", icon: CirclePlus, sign: "+", title: "rows added" },
    upd: { cls: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300", icon: Pencil, sign: "~", title: "rows updated" },
    del: { cls: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300", icon: CircleMinus, sign: "−", title: "rows deleted" },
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
  const { toast } = useToast();
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const matches = (row: (string | number | null)[]) =>
    !q || row.some((c) => c !== null && String(c).toLowerCase().includes(q));
  const change = step.change?.table.toLowerCase() === table.name.toLowerCase() ? step.change : undefined;
  const added = new Set(change?.added ?? []);
  const updated = new Set(change?.updated ?? []);
  const removedRows = (change?.removed ?? [])
    .map((i) => prevTable?.rows[i])
    .filter((r): r is (string | number | null)[] => Array.isArray(r))
    .filter(matches);
  const hasDiff = added.size + updated.size + removedRows.length > 0;
  const types = table.types;
  const visibleRows = table.rows
    .map((row, ri) => ({ row, ri }))
    .filter(({ row }) => matches(row));

  const copyCsv = async () => {
    const ok = await copyText(
      toCsv(table.columns, visibleRows.map(({ row }) => row)),
    );
    toast(
      ok
        ? {
            title: `Copied ${visibleRows.length} row${visibleRows.length === 1 ? "" : "s"} of ${table.name}`,
            description: "Table data is on your clipboard as CSV.",
          }
        : { title: "Copy failed", description: "Your browser blocked clipboard access." },
    );
  };

  return (
    <div
      className={`overflow-hidden rounded-xl border bg-white dark:bg-zinc-900 shadow-sm transition-colors ${
        hasDiff ? "border-emerald-300 ring-1 ring-emerald-200 dark:border-emerald-800 dark:ring-emerald-900" : "border-zinc-200 dark:border-zinc-800"
      }`}
    >
      <div className="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800/70 bg-zinc-50 px-3 py-2 dark:bg-zinc-900/40">
        <Popover>
          <PopoverTrigger asChild>
            <button
              className="flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 -mx-1 text-left transition-colors hover:bg-zinc-200/60 dark:hover:bg-zinc-700/60"
              aria-label={`Inspect schema of ${table.name}`}
              title="Click to inspect the schema (types, primary & foreign keys)"
            >
              <Table2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
              <span className="truncate font-mono text-sm font-semibold text-zinc-800 dark:text-zinc-200 underline decoration-zinc-300 decoration-dotted underline-offset-4">
                {table.name}
              </span>
              <Info className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-3" align="start">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              <Table2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
              {table.name}
              <span className="ml-auto text-[10px] font-normal text-zinc-400 dark:text-zinc-500">schema</span>
            </div>
            <ul className="max-h-56 space-y-1 overflow-y-auto fc-scroll text-xs">
              {table.columns.map((c, ci) => {
                const isPk = table.pk?.some((p) => p.toLowerCase() === c.toLowerCase());
                const fk = table.fks?.find((f) => f.col.toLowerCase() === c.toLowerCase());
                return (
                  <li key={c} className="flex items-center gap-2 rounded-md bg-zinc-50 px-2 py-1 dark:bg-zinc-900/40">
                    <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">{c}</span>
                    <span className="font-mono text-[10px] uppercase text-zinc-400 dark:text-zinc-500">
                      {table.types?.[ci] ?? ""}
                    </span>
                    {isPk && (
                      <span
                        className="flex shrink-0 items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                        title="Primary key"
                      >
                        <KeyRound className="h-2.5 w-2.5" aria-hidden />PK
                      </span>
                    )}
                    {fk && (
                      <span
                        className="ml-auto flex shrink-0 items-center gap-0.5 rounded bg-violet-100 px-1 py-0.5 font-mono text-[9px] font-semibold text-violet-700 dark:bg-violet-900/40 dark:text-violet-300"
                        title={`Foreign key → ${fk.refTable}${fk.refCol ? `(${fk.refCol})` : ""}`}
                      >
                        <ArrowRight className="h-2.5 w-2.5" aria-hidden />
                        {fk.refTable}
                        {fk.refCol ? `.${fk.refCol}` : ""}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {(table.pk?.length || table.fks?.length) && (
              <p className="mt-2 text-[10px] leading-relaxed text-zinc-400 dark:text-zinc-500">
                Hover a table name any time to inspect its schema.
              </p>
            )}
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
              aria-hidden
            />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="filter..."
              className="h-6 w-24 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 pl-6 pr-1.5 font-mono text-[10px] text-zinc-700 dark:text-zinc-200 placeholder:text-zinc-300 dark:placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none sm:w-28"
              aria-label={`Filter rows of ${table.name}`}
              title={`Filter rows of ${table.name}`}
            />
          </div>
          <button
            onClick={copyCsv}
            disabled={table.rows.length === 0}
            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 dark:text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-emerald-700 dark:hover:bg-zinc-700/70 dark:hover:text-emerald-300 disabled:opacity-40"
            aria-label={`Copy ${table.name} as CSV`}
            title={`Copy ${table.name} as CSV`}
          >
            <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        <span className="shrink-0 rounded-full bg-zinc-200/80 px-2 py-0.5 dark:bg-zinc-700/80 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
          {q
            ? `${visibleRows.length}/${table.rows.length} rows`
            : `${table.rows.length} ${table.rows.length === 1 ? "row" : "rows"}`}
        </span>
        <DiffBadge kind="add" count={added.size} />
        <DiffBadge kind="upd" count={updated.size} />
        <DiffBadge kind="del" count={removedRows.length} />
        {change?.newTable && (
          <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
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
                  className="w-8 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/40 px-2 py-1.5 text-right font-semibold text-zinc-300 dark:text-zinc-600"
                  aria-label="Row number"
                >
                  #
                </th>
                {table.columns.map((c, ci) => (
                  <th
                    key={c}
                    className="whitespace-nowrap border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/40 px-3 py-1.5 text-left text-zinc-500 dark:text-zinc-400"
                  >
                    <div className="font-semibold">{c}</div>
                    {types?.[ci] && (
                      <div className="text-[9px] font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                        {types[ci]}
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ row, ri }) => {
                const isAdded = added.has(ri);
                const isUpdated = updated.has(ri);
                return (
                  <tr
                    key={ri}
                    className={`transition-colors ${
                      isAdded
                        ? "sql-row-add bg-emerald-50 dark:bg-emerald-900/60"
                        : isUpdated
                          ? "sql-row-upd bg-amber-50 dark:bg-amber-900/60"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                    }`}
                  >
                    <td
                      className={`border-b border-zinc-50 dark:border-zinc-800/60 px-2 py-1.5 text-right text-[10px] tabular-nums ${
                        isAdded ? "text-emerald-500" : isUpdated ? "text-amber-500" : "text-zinc-300 dark:text-zinc-600"
                      }`}
                    >
                      {ri + 1}
                    </td>
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`whitespace-nowrap border-b border-zinc-50 dark:border-zinc-800/60 px-3 py-1.5 ${cellClass(cell)}`}
                      >
                        {fmtCell(cell)}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {removedRows.map((row, ri) => (
                <tr key={`ghost-${ri}`} className="sql-row-add bg-rose-50/70 dark:bg-rose-900/50" title="This row was deleted">
                  <td className="border-b border-rose-100 dark:border-rose-900 px-2 py-1.5 text-right text-[10px] text-rose-400">
                    <CircleMinus className="ml-auto h-3 w-3" aria-hidden />
                  </td>
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="whitespace-nowrap border-b border-rose-100 dark:border-rose-900 px-3 py-1.5 font-mono text-xs text-rose-400 line-through"
                    >
                      {fmtCell(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {table.rows.length === 0 && removedRows.length === 0 ? (
            <p className="flex items-center gap-1.5 px-3 py-3 text-xs text-zinc-400 dark:text-zinc-500">
              <PlusCircle className="h-3.5 w-3.5" /> no rows yet
            </p>
          ) : q && visibleRows.length === 0 && removedRows.length === 0 ? (
            <p className="px-3 py-3 text-xs text-zinc-400 dark:text-zinc-500">
              no rows match “{filter.trim()}”
            </p>
          ) : null}
        </div>
      ) : (
        <p className="px-3 py-3 text-xs text-zinc-400 dark:text-zinc-500">empty table</p>
      )}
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
}: {
  run: SqlRunResult;
  stepIdx: number;
  onJump: (i: number) => void;
}) {
  const idx = Math.min(Math.max(stepIdx, 0), run.steps.length - 1);
  const step = run.steps[idx];
  const prev = idx > 0 ? run.steps[idx - 1] : null;
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [planMode, setPlanMode] = useState<"chips" | "funnel">("chips");
  const txnStates = txnStatePerStep(run.steps);
  // per-statement badge: what happened to this statement inside its transaction
  const txnBadge =
    !step.txn && txnStates[idx] !== "none"
      ?
        txnStates[idx] === "open"
          ? { label: "staged — not committed", cls: "bg-amber-200/70 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300" }
          : txnStates[idx] === "committed"
            ? { label: "committed", cls: "bg-emerald-200/70 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-300" }
            : { label: "undone by rollback", cls: "bg-rose-200/70 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300" }
      : null;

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
                    : "border-dashed border-zinc-200 dark:border-zinc-800 bg-white text-zinc-400 dark:text-zinc-500 hover:border-zinc-300 hover:text-zinc-500 dark:bg-zinc-800 dark:hover:border-zinc-600 dark:hover:text-zinc-400"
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

      {/* undo timeline: only shown when the script uses transactions */}
      {run.steps.some((s) => s.txn) && (
        <TransactionTimeline states={txnStates} run={run} idx={idx} onJump={onJump} />
      )}

      {/* current statement + affected rows */}
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 dark:border-emerald-900 dark:bg-emerald-950/40">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${meta.dot}`}
            aria-hidden
            title={meta.label}
          />
          <code className="block min-w-0 flex-1 truncate font-mono text-xs font-medium text-zinc-800 dark:text-zinc-200" title={step.sql}>
            {step.sql}
          </code>
          {txnBadge && (
            <span
              className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${txnBadge.cls}`}
              title="What happened to this statement inside its transaction (see the undo timeline)"
            >
              <Hourglass className="h-3 w-3" aria-hidden />
              {txnBadge.label}
            </span>
          )}
          {typeof step.affected === "number" && (
            <span className="shrink-0 rounded-full bg-emerald-200/70 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
              {step.affected} row{step.affected === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-300">{step.desc}</p>
      </div>

      {/* query pipeline: chips or funnel, how rows flow through each clause */}
      {step.pipeline && step.pipeline.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex justify-end">
            <button
              onClick={() => setPlanMode((m) => (m === "chips" ? "funnel" : "chips"))}
              className="flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-500 transition-colors hover:border-emerald-300 hover:text-emerald-700 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:border-emerald-700 dark:hover:text-emerald-300"
              aria-pressed={planMode === "funnel"}
              aria-label={planMode === "chips" ? "Switch query plan to funnel view" : "Switch query plan to chip view"}
              title={planMode === "chips" ? "Show the plan as a row-count funnel" : "Show the plan as compact chips"}
            >
              {planMode === "chips" ? (
                <>
                  <Filter className="h-3 w-3" aria-hidden /> funnel
                </>
              ) : (
                <>
                  <ListOrdered className="h-3 w-3" aria-hidden /> chips
                </>
              )}
            </button>
          </div>
          {planMode === "chips" ? (
            <PipelineStrip stages={step.pipeline} />
          ) : (
            <QueryFunnel stages={step.pipeline} />
          )}
        </div>
      )}

      {/* join flow: which rows matched, which were dropped or NULL-padded */}
      {step.join && <JoinFlow step={step} />}

      {/* tables */}
      <div className="min-h-0 flex-1 overflow-y-auto fc-scroll">
        <div className="mb-2 flex items-center gap-2 px-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
            database
          </span>
          <span className="h-px flex-1 bg-zinc-100 dark:bg-zinc-800" aria-hidden />
          <span className="font-mono text-[10px] font-semibold text-zinc-400 dark:text-zinc-500">
            {step.db.length} table{step.db.length === 1 ? "" : "s"} · {totalRows} row
            {totalRows === 1 ? "" : "s"}
          </span>
        </div>
        {step.db.length === 0 && !dropped ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 text-sm dark:border-zinc-600 dark:bg-zinc-900/40 text-zinc-400 dark:text-zinc-500">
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
                className="rounded-xl border-2 border-dashed border-rose-300 bg-rose-50/60 p-3 dark:border-rose-800 dark:bg-rose-950/40"
                aria-label={`Dropped table ${dropped.name}`}
              >
                <div className="mb-2 flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-rose-500" aria-hidden />
                  <span className="font-mono text-sm font-semibold text-rose-600 dark:text-rose-400 line-through">
                    {dropped.name}
                  </span>
                  <span className="ml-auto rounded-full bg-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-900/60 dark:text-rose-300">
                    dropped
                  </span>
                </div>
                <table className="w-full border-collapse font-mono text-xs opacity-60" aria-hidden>
                  <thead>
                    <tr>
                      {dropped.columns.map((c) => (
                        <th key={c} className="border-b border-rose-200 px-3 py-1.5 text-left dark:border-rose-900 text-rose-400">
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
                            className="border-b border-rose-100 dark:border-rose-900 px-3 py-1.5 text-rose-400 line-through"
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
