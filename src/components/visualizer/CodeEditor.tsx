"use client";

import { useEffect, useRef } from "react";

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
}

const LINE_H = 22;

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
}: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const lines = code.split("\n");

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

  // Ctrl/Cmd+Enter to visualize
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        onVisualize?.();
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const next = code.slice(0, start) + "  " + code.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 2;
        });
      }
    };
    ta.addEventListener("keydown", onKey);
    return () => ta.removeEventListener("keydown", onKey);
  }, [code, onChange, onVisualize]);

  return (
    <div className="relative flex-1 min-h-0 flex rounded-lg border border-zinc-200 bg-white overflow-hidden font-mono text-[13px]">
      {/* gutter: line numbers double as breakpoint toggles */}
      <div
        ref={gutterRef}
        className="w-11 shrink-0 overflow-hidden bg-zinc-50 border-r border-zinc-200 text-right select-none py-3"
        aria-label="Line numbers — click to toggle breakpoints"
      >
        {lines.map((_, i) => {
          const ln = i + 1;
          const isError = ln === errorLine;
          const isActive = ln === activeLine;
          const hasBp = breakpoints?.has(ln) ?? false;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onToggleBreakpoint?.(ln)}
              disabled={!onToggleBreakpoint}
              title={onToggleBreakpoint ? `Line ${ln} — click to toggle breakpoint` : `Line ${ln}`}
              className={`group relative block w-full pr-2 leading-[22px] text-[11px] transition-colors ${
                isError
                  ? "text-rose-600 font-bold"
                  : isActive
                    ? "text-emerald-600 font-bold"
                    : "text-zinc-400 hover:text-zinc-600"
              } ${onToggleBreakpoint ? "hover:bg-rose-50" : ""}`}
              aria-label={`Toggle breakpoint on line ${ln}`}
              aria-pressed={hasBp}
            >
              {hasBp && (
                <span
                  className="absolute left-1 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-rose-500 shadow-sm"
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
            className="absolute left-0 right-0 bg-emerald-100/70 border-y border-emerald-300 pointer-events-none transition-all duration-200"
            style={{ top: 12 + (activeLine - 1) * LINE_H, height: LINE_H }}
            aria-hidden="true"
          />
        )}
        {errorLine != null && (
          <div
            className="absolute left-0 right-0 bg-rose-100/70 border-y border-rose-300 pointer-events-none"
            style={{ top: 12 + (errorLine - 1) * LINE_H, height: LINE_H }}
            aria-hidden="true"
          />
        )}
        <textarea
          ref={taRef}
          value={code}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          onScroll={handleScroll}
          spellCheck={false}
          aria-label="Code editor"
          className="relative w-full h-full min-h-[240px] resize-none bg-transparent outline-none p-3 leading-[22px] text-zinc-800 placeholder:text-zinc-300"
          placeholder={placeholder ?? "Paste your code here..."}
        />
      </div>
    </div>
  );
}
