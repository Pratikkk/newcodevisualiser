"use client";

import { useEffect, useMemo, useRef } from "react";

interface Props {
  code: string;
  onChange: (code: string) => void;
  activeLine: number | null;
  errorLine: number | null;
  readOnly?: boolean;
  onVisualize?: () => void;
  ariaLabel?: string;
  breakpoints?: Set<number>;
  onToggleBreakpoint?: (line: number) => void;
  placeholder?: string;
  /** execution frequency per line (line → step count); rendered as heat bars in the gutter */
  heat?: Map<number, number>;
}

const LINE_H = 22;

// bracket / quote auto-pairs — keys auto-close, values skip-over when typed
const PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "`": "`",
};
const CLOSERS = new Set([")", "]", "}", '"', "'", "`"]);

/**
 * Insert text at the caret while keeping the browser's native undo stack
 * (execCommand('insertText') is undo-friendly; falls back to a manual DOM
 * patch + input event so React's controlled state still updates).
 */
function insertText(ta: HTMLTextAreaElement, text: string): boolean {
  try {
    if (document.execCommand("insertText", false, text)) return true;
  } catch {
    /* execCommand unsupported — fall through */
  }
  const s = ta.selectionStart;
  const e = ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + text.length;
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  return false;
}

export function CodeEditor({
  code,
  onChange,
  activeLine,
  errorLine,
  readOnly,
  onVisualize,
  breakpoints,
  onToggleBreakpoint,
  placeholder,
  heat,
}: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const lines = code.split("\n");

  // normalize the heat map once per trace: max count → relative intensity
  const maxHeat = useMemo(() => {
    let m = 0;
    if (heat) for (const c of heat.values()) m = Math.max(m, c);
    return m;
  }, [heat]);

  const heatColor = (line: number): string | null => {
    if (!heat || maxHeat === 0) return null;
    const c = heat.get(line);
    if (!c) return null;
    const r = c / maxHeat;
    if (r >= 0.7) return "heat-rose";
    if (r >= 0.4) return "heat-amber";
    return "heat-emerald";
  };

  // keep gutter scrolled with the textarea
  const handleScroll = () => {
    if (gutterRef.current && taRef.current) {
      gutterRef.current.scrollTop = taRef.current.scrollTop;
    }
  };

  // auto-scroll so the active line stays visible during playback
  useEffect(() => {
    const ta = taRef.current;
    if (!ta || activeLine == null) return;
    const target = (activeLine - 1) * LINE_H;
    const viewTop = ta.scrollTop;
    const viewH = ta.clientHeight;
    if (target < viewTop || target + LINE_H > viewTop + viewH) {
      ta.scrollTop = Math.max(0, target - viewH / 2 + LINE_H / 2);
      if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
    }
  }, [activeLine]);

  // editor keybindings: Ctrl/Cmd+Enter to visualize, Tab to indent, plus
  // smart typing — auto-indent on Enter, auto-close brackets/quotes,
  // skip-over closing chars and backspace-deleting empty pairs
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        onVisualize?.();
        return;
      }
      if (readOnly || e.ctrlKey || e.metaKey || e.altKey) return;

      // the textarea's live DOM value is always the authoritative content
      const cur = ta.value;
      const s = ta.selectionStart;
      const end = ta.selectionEnd;

      // Tab → insert two spaces (Shift+Tab outdents the line)
      if (e.key === "Tab") {
        e.preventDefault();
        if (e.shiftKey) {
          const lineStart = cur.lastIndexOf("\n", s - 1) + 1;
          const line = cur.slice(lineStart, s);
          const outdent = line.match(/^ {1,2}/)?.[0] ?? "";
          if (outdent) {
            ta.setSelectionRange(lineStart, lineStart + outdent.length);
            document.execCommand("delete");
            ta.setSelectionRange(s - outdent.length, s - outdent.length);
          }
        } else {
          insertText(ta, "  ");
        }
        return;
      }

      // Enter → smart indent: copy the current line's indentation and add
      // one level when the line opens a block ({, (, [ or ends with :)
      if (e.key === "Enter") {
        e.preventDefault();
        const lineStart = cur.lastIndexOf("\n", s - 1) + 1;
        const curLine = cur.slice(lineStart, s);
        const indent = /^[ \t]*/.exec(curLine)?.[0] ?? "";
        const trimmed = curLine.trimEnd();
        const lastCh = trimmed.slice(-1);
        const opens = /[{([]$/.test(lastCh) || /:$/.test(trimmed);
        const closer = PAIRS[lastCh];
        const after = cur.slice(end);

        // cursor sits inside an empty block: split the closer onto its own line
        if (closer && opens && after.trimStart().startsWith(closer)) {
          const inner = indent + "  ";
          insertText(ta, `\n${inner}\n${indent}`);
          const caret = s + 1 + inner.length;
          requestAnimationFrame(() => ta.setSelectionRange(caret, caret));
          return;
        }
        const pad = opens ? "  " : "";
        insertText(ta, `\n${indent}${pad}`);
        return;
      }

      // opening pair → auto-close (wraps the selection if one exists)
      const closerOf = PAIRS[e.key];
      if (closerOf) {
        const isQuote = e.key === '"' || e.key === "'" || e.key === "`";
        const nextCh = cur[end] ?? "";
        // don't auto-close a quote right after a word char (e.g. typing it's)
        if (isQuote && s === end && /[A-Za-z0-9]/.test(cur[s - 1] ?? "")) return;
        // don't auto-close a quote when the char after the caret continues a word
        if (isQuote && s === end && /[A-Za-z0-9]/.test(nextCh)) return;
        e.preventDefault();
        const selected = cur.slice(s, end);
        insertText(ta, e.key + selected + closerOf);
        if (!selected) {
          requestAnimationFrame(() => ta.setSelectionRange(s + 1, s + 1));
        }
        return;
      }

      // typed a closer that's already under the caret → just skip over it
      if (CLOSERS.has(e.key) && s === end && cur[s] === e.key) {
        e.preventDefault();
        ta.setSelectionRange(s + 1, s + 1);
        return;
      }

      // backspace inside an empty pair → delete both halves
      if (e.key === "Backspace" && s === end && s > 0) {
        const prev = cur[s - 1];
        const next = cur[s];
        if (next && PAIRS[prev] === next) {
          e.preventDefault();
          ta.setSelectionRange(s - 1, s + 1);
          document.execCommand("delete");
          return;
        }
      }
    };
    ta.addEventListener("keydown", onKey);
    return () => ta.removeEventListener("keydown", onKey);
  }, [onChange, onVisualize, readOnly]);

  return (
    <div className="relative flex-1 min-h-0 flex rounded-lg border border-zinc-200 bg-white overflow-hidden font-mono text-[13px] dark:border-zinc-800 dark:bg-zinc-900">
      {/* gutter: line numbers double as breakpoint toggles */}
      <div
        ref={gutterRef}
        className="w-11 shrink-0 overflow-hidden bg-zinc-50 border-r border-zinc-200 text-right select-none py-3 dark:border-zinc-800 dark:bg-zinc-950/40"
        aria-label="Line numbers — click to toggle breakpoints"
      >
        {lines.map((_, i) => {
          const ln = i + 1;
          const isError = ln === errorLine;
          const isActive = ln === activeLine;
          const hasBp = breakpoints?.has(ln) ?? false;
          const hc = heatColor(ln);
          return (
            <button
              key={i}
              type="button"
              onClick={() => onToggleBreakpoint?.(ln)}
              disabled={!onToggleBreakpoint}
              title={onToggleBreakpoint ? `Line ${ln} — click to toggle breakpoint` : `Line ${ln}`}
              className={`group relative block w-full pr-2 leading-[22px] text-[11px] transition-colors ${
                isError
                  ? "text-rose-600 font-bold dark:text-rose-400"
                  : isActive
                    ? "text-emerald-600 font-bold dark:text-emerald-400"
                    : "text-zinc-400 hover:text-zinc-600 dark:text-zinc-600 dark:hover:text-zinc-400"
              } ${onToggleBreakpoint ? "hover:bg-rose-50 dark:hover:bg-rose-950/40" : ""}`}
              aria-label={`Toggle breakpoint on line ${ln}${hc ? ` — executed ${heat!.get(ln)} time${heat!.get(ln) === 1 ? "" : "s"}` : ""}`}
              aria-pressed={hasBp}
            >
              {hc && (
                <span
                  className={`absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-r-full ${hc}`}
                  style={{ width: `${6 + Math.round(((heat!.get(ln) ?? 0) / maxHeat) * 10)}px` }}
                  aria-hidden="true"
                />
              )}
              {hasBp && (
                <span
                  className="absolute left-1 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-rose-500 shadow-sm dark:bg-rose-500"
                  aria-hidden="true"
                />
              )}
              {ln}
            </button>
          );
        })}
      </div>
      <div className="relative flex-1 min-w-0">
        {/* active line highlight */}
        {activeLine != null && (
          <div
            className="absolute left-0 right-0 bg-emerald-100/70 border-y border-emerald-300 pointer-events-none transition-all duration-200 dark:bg-emerald-950/40 dark:border-emerald-800"
            style={{ top: 12 + (activeLine - 1) * LINE_H, height: LINE_H }}
            aria-hidden="true"
          />
        )}
        {errorLine != null && (
          <div
            className="absolute left-0 right-0 bg-rose-100/70 border-y border-rose-300 pointer-events-none dark:bg-rose-950/40 dark:border-rose-800"
            style={{ top: 12 + (errorLine - 1) * LINE_H, height: LINE_H }}
            aria-hidden="true"
          />
        )}
        {/* execution heat tint behind hot lines (only when the heatmap is on) */}
        {heat &&
          maxHeat > 0 &&
          [...heat.entries()].map(([ln, c]) => {
            if (ln > lines.length) return null;
            const r = c / maxHeat;
            if (r < 0.15) return null;
            const cls =
              r >= 0.7
                ? "bg-rose-200/45 dark:bg-rose-500/15"
                : r >= 0.4
                  ? "bg-amber-200/45 dark:bg-amber-500/15"
                  : "bg-emerald-200/45 dark:bg-emerald-500/15";
            return (
              <div
                key={`heat-${ln}`}
                className={`absolute left-0 right-0 pointer-events-none ${cls}`}
                style={{ top: 12 + (ln - 1) * LINE_H, height: LINE_H }}
                aria-hidden="true"
              />
            );
          })}
        <textarea
          ref={taRef}
          value={code}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          onScroll={handleScroll}
          spellCheck={false}
          aria-label="Code editor"
          className="relative w-full h-full min-h-[240px] resize-none bg-transparent outline-none p-3 leading-[22px] text-zinc-800 placeholder:text-zinc-300 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          placeholder={placeholder ?? "Paste your code here..."}
        />
      </div>
    </div>
  );
}
