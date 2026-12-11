"use client";

import { useEffect, useState } from "react";
import { History, Play, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { relativeTime, type RecentSnippet } from "@/lib/recent-snippets";

interface RecentSnippetsProps {
  entries: RecentSnippet[];
  onLoad: (snippet: RecentSnippet) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

/**
 * "Recently visualised" popover — shows every snippet the user has run through
 * the visualizer (all languages), with a success/failure dot, step count and
 * relative time. Clicking an entry loads it into the editor and runs it.
 */
export function RecentSnippets({ entries, onLoad, onRemove, onClear }: RecentSnippetsProps) {
  const [open, setOpen] = useState(false);

  // command palette hook: "cv-open-recents" opens this popover
  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener("cv-open-recents", handler);
    return () => window.removeEventListener("cv-open-recents", handler);
  }, []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-7 w-7 text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200"
          aria-label="Recently visualised snippets"
          title="Recently visualised snippets"
        >
          <History className="h-3.5 w-3.5" />
          {entries.length > 0 && (
            <span
              className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-emerald-600 px-0.5 text-[9px] font-bold leading-none text-white"
              aria-hidden
            >
              {entries.length > 9 ? "9+" : entries.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-2">
        <div className="flex items-center gap-2 px-1 pb-1.5">
          <History className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">Recently visualised</span>
          {entries.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto h-6 gap-1 px-2 text-[11px] text-zinc-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400"
              onClick={onClear}
              aria-label="Clear the snippet history"
            >
              <Trash2 className="h-3 w-3" />
              Clear all
            </Button>
          )}
        </div>

        {entries.length === 0 ? (
          <p className="px-2 py-3 text-xs text-zinc-400 dark:text-zinc-500">
            Nothing here yet — every snippet you visualize is saved to this list so you can jump back to it later.
          </p>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto fc-scroll" aria-label="Recently visualised snippets">
            {entries.map((s) => (
              <li key={s.id} className="group relative">
                <button
                  onClick={() => {
                    setOpen(false);
                    onLoad(s);
                  }}
                  className="flex w-full items-center gap-2 rounded-md py-1.5 pl-2 pr-8 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                  aria-label={`Visualize ${s.title}`}
                  title={s.code}
                >
                  {/* success / failure clue */}
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      s.ok
                        ? "bg-emerald-500 shadow-[0_0_4px] shadow-emerald-400/60"
                        : "bg-rose-500 shadow-[0_0_4px] shadow-rose-400/60"
                    }`}
                    aria-label={s.ok ? "Visualised successfully" : "Last visualisation failed"}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-zinc-700 dark:text-zinc-200">
                      {s.title}
                    </span>
                    <span className="flex items-center gap-1.5 text-[10px] text-zinc-400 dark:text-zinc-500">
                      <span className="rounded bg-zinc-100 px-1 font-medium uppercase tracking-wide dark:bg-zinc-800">
                        {s.language}
                      </span>
                      <span>{relativeTime(s.ts)}</span>
                      {s.ok && s.steps > 0 && <span>· {s.steps} steps</span>}
                      {!s.ok && <span className="text-rose-500 dark:text-rose-400">· failed</span>}
                    </span>
                  </span>
                  <Play className="h-3 w-3 shrink-0 text-zinc-300 dark:text-zinc-600 group-hover:text-emerald-600 dark:group-hover:text-emerald-400" aria-hidden />
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-0.5 top-1/2 h-6 w-6 -translate-y-1/2 text-zinc-300 dark:text-zinc-600 opacity-0 transition-opacity hover:text-rose-600 dark:hover:text-rose-400 group-hover:opacity-100 focus:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(s.id);
                  }}
                  aria-label={`Remove ${s.title} from history`}
                >
                  <X className="h-3 w-3" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
