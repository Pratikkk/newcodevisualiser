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
}

const LINE_H = 22;

export function CodeEditor({ code, onChange, activeLine, errorLine, readOnly, onVisualize }: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const lines = code.split("\n");

  // keep gutter scrolled with the textarea
  const handleScroll = () => {
    if (gutterRef.current && taRef.current) {
      gutterRef.current.scrollTop = taRef.current.scrollTop;
    }
  };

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
      {/* gutter */}
      <div
        ref={gutterRef}
        className="w-10 shrink-0 overflow-hidden bg-zinc-50 border-r border-zinc-200 text-right select-none py-3"
        aria-hidden="true"
      >
        {lines.map((_, i) => {
          const ln = i + 1;
          const isError = ln === errorLine;
          const isActive = ln === activeLine;
          return (
            <div
              key={i}
              className={`pr-2 leading-[22px] text-[11px] ${
                isError ? "text-rose-600 font-bold" : isActive ? "text-emerald-600 font-bold" : "text-zinc-400"
              }`}
            >
              {ln}
            </div>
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
          placeholder="Paste JavaScript code here..."
        />
      </div>
    </div>
  );
}
