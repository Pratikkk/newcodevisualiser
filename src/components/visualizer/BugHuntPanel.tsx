"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Bug,
  BugOff,
  CheckCircle2,
  ChevronLeft,
  Lightbulb,
  Play,
  RotateCcw,
  Search,
  Timer,
  XCircle,
  Zap,
} from "lucide-react";
import {
  BUG_HUNTS,
  DIFFICULTY_STYLES,
  gradeBugHunt,
  huntXp,
  loadHuntSessions,
  saveHuntSession,
  type BugHuntChallenge,
  type HuntDifficulty,
  type HuntGrade,
  type HuntSession,
} from "@/lib/bug-hunt";
import { sfx } from "@/lib/sounds";

interface Props {
  /** ids of challenges the user has already perfectly solved */
  solvedIds: string[];
  /** load the buggy program into the editor and visualize it */
  onLoad: (code: string) => void;
  /** fired once when a challenge is solved perfectly (XP is difficulty-scaled) */
  onSolved: (id: string, found: number, total: number, xp: number) => void;
}

type Phase = "select" | "hunt";
type Filter = "all" | HuntDifficulty;

const FILTERS: Filter[] = ["all", "easy", "medium", "hard"];

const formatTime = (secs: number): string => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

export function BugHuntPanel({ solvedIds, onLoad, onSolved }: Props) {
  const [phase, setPhase] = useState<Phase>("select");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [suspects, setSuspects] = useState<number[]>([]);
  const [grade, setGrade] = useState<HuntGrade | null>(null);
  const [hintShown, setHintShown] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [rewarded, setRewarded] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [sessions, setSessions] = useState<Record<string, HuntSession>>({});
  const [filter, setFilter] = useState<Filter>("all");

  // restore per-hunt sessions (in-progress marks, attempts, best times) —
  // loaded asynchronously after mount so SSR and the first client render agree
  useEffect(() => {
    const t = setTimeout(() => setSessions(loadHuntSessions()), 0);
    return () => clearTimeout(t);
  }, []);

  const challenge = useMemo(
    () => BUG_HUNTS.find((c) => c.id === activeId) ?? null,
    [activeId],
  );
  const lines = useMemo(
    () => (challenge ? challenge.buggyCode.split("\n") : []),
    [challenge],
  );

  const solvedSet = useMemo(() => new Set(solvedIds), [solvedIds]);
  const solvedCount = BUG_HUNTS.filter((c) => solvedSet.has(c.id)).length;
  const wasSolved = challenge ? solvedSet.has(challenge.id) : false;

  // stopwatch for the active hunt — stops once solved or revealed
  useEffect(() => {
    if (phase !== "hunt" || !challenge || grade?.solved || revealed) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [phase, challenge, grade?.solved, revealed]);

  // persist the active session so a refresh keeps marks, attempts and time
  useEffect(() => {
    if (!challenge || wasSolved) return; // solved challenges keep their best record
    const session: HuntSession = {
      suspects,
      attempts,
      hintsUsed,
      elapsedSec: elapsed,
      solved: grade?.solved === true,
    };
    saveHuntSession(challenge.id, session);
  }, [challenge, suspects, attempts, hintsUsed, elapsed, grade?.solved, wasSolved]);

  const openHunt = (c: BugHuntChallenge) => {
    const alreadySolved = solvedSet.has(c.id);
    const saved = sessions[c.id];
    const resume = saved && !saved.solved && !alreadySolved;
    setActiveId(c.id);
    setSuspects(resume ? saved.suspects : []);
    setAttempts(resume ? saved.attempts : 0);
    setHintsUsed(resume ? saved.hintsUsed : 0);
    setHintShown(resume ? saved.hintsUsed > 0 : false);
    setElapsed(resume ? saved.elapsedSec : 0);
    setGrade(null);
    setRevealed(false);
    setRewarded(false);
    setPhase("hunt");
  };

  const backToList = () => {
    // re-read persisted sessions so difficulty badges / best stats stay fresh
    setSessions(loadHuntSessions());
    setPhase("select");
    setActiveId(null);
  };

  const toggleSuspect = (line: number) => {
    if (grade) return;
    sfx.play("change");
    setSuspects((s) => (s.includes(line) ? s.filter((l) => l !== line) : [...s, line].sort((a, b) => a - b)));
  };

  const toggleAfterGrade = (line: number) => {
    // adjusting after a failed check clears the grade so the user can re-check
    sfx.play("change");
    setGrade(null);
    setSuspects((s) => (s.includes(line) ? s.filter((l) => l !== line) : [...s, line].sort((a, b) => a - b)));
  };

  const check = () => {
    if (!challenge) return;
    const newAttempts = attempts + 1;
    setAttempts(newAttempts);
    const g = gradeBugHunt(challenge, suspects);
    setGrade(g);
    if (g.solved) {
      sfx.play("finish");
      // persist the solved record here (not in the persist effect): the award
      // batches into the same render, flipping wasSolved before that effect
      // can run and skipping the save
      const prev = sessions[challenge.id];
      if (!prev?.solved || newAttempts <= prev.attempts) {
        const session: HuntSession = {
          suspects,
          attempts: newAttempts,
          hintsUsed,
          elapsedSec: elapsed,
          solved: true,
        };
        saveHuntSession(challenge.id, session);
        setSessions((s) => ({ ...s, [challenge.id]: session }));
      }
      if (!rewarded && !solvedSet.has(challenge.id)) {
        setRewarded(true);
        onSolved(
          challenge.id,
          g.found.length,
          challenge.bugs.length,
          huntXp(challenge.difficulty, hintsUsed, newAttempts),
        );
      }
    } else {
      sfx.play("error");
    }
  };

  const useHint = () => {
    setHintShown(true);
    setHintsUsed((h) => h + 1);
  };

  // ---------------------------------------------------------------- select --
  if (phase === "select" || !challenge) {
    const visible = BUG_HUNTS.filter((c) => filter === "all" || c.difficulty === filter);
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="gap-1 border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300"
          >
            <Bug className="h-3 w-3" />
            bug hunt
          </Badge>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {solvedCount}/{BUG_HUNTS.length} exterminated
          </span>
        </div>
        <ScrollArea className="min-h-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
          <div className="space-y-3 p-3">
            <p className="rounded-md bg-zinc-50 px-3 py-2 text-xs leading-relaxed text-zinc-600 dark:bg-zinc-900/40 dark:text-zinc-300">
              Each challenge loads a program with {`bug(s)`} into the editor and runs it in the
              visualization. Study the wrong output and variables, then come back here and click
              the exact lines you think are broken. Find every bug without flagging innocent ones
              to score XP — XP scales with difficulty, hints cost XP, and a clean first check pays
              a bonus.
            </p>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by difficulty">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  aria-pressed={filter === f}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                    filter === f
                      ? "border-rose-500 bg-rose-600 text-white dark:border-rose-500"
                      : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            {visible.map((c) => {
              const solved = solvedSet.has(c.id);
              const sess = sessions[c.id];
              const inProgress = !!sess && !sess.solved && !solved && (sess.attempts > 0 || sess.suspects.length > 0);
              return (
                <div
                  key={c.id}
                  className={`rounded-lg border bg-white p-3 dark:bg-zinc-900 ${
                    solved
                      ? "border-emerald-300 dark:border-emerald-800"
                      : "border-zinc-200 dark:border-zinc-800"
                  }`}
                >
                  <div className="mb-1.5 flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{c.title}</p>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant="outline" className={`text-[10px] ${DIFFICULTY_STYLES[c.difficulty]}`}>
                        {c.difficulty}
                      </Badge>
                      {solved && (
                        <Badge
                          variant="outline"
                          className="gap-1 border-emerald-300 text-[10px] text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          solved
                        </Badge>
                      )}
                      {inProgress && (
                        <Badge
                          variant="outline"
                          className="gap-1 border-amber-300 text-[10px] text-amber-700 dark:border-amber-700 dark:text-amber-300"
                        >
                          in progress
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="mb-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{c.brief}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                      <Bug className="h-3 w-3" aria-hidden />
                      {c.bugs.length} bug{c.bugs.length === 1 ? "" : "s"} hiding
                    </span>
                    {sess?.solved && (
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        best: {sess.attempts} attempt{sess.attempts === 1 ? "" : "s"} · {formatTime(sess.elapsedSec)}
                        {sess.hintsUsed > 0 ? ` · ${sess.hintsUsed} hint${sess.hintsUsed === 1 ? "" : "s"}` : ""}
                      </span>
                    )}
                    <Button
                      size="sm"
                      className="h-8 ml-auto bg-rose-600 text-white hover:bg-rose-700"
                      onClick={() => {
                        onLoad(c.buggyCode);
                        openHunt(c);
                      }}
                    >
                      <Play className="mr-1.5 h-3.5 w-3.5" />
                      {inProgress ? "Resume hunt" : "Load & hunt"}
                    </Button>
                  </div>
                </div>
              );
            })}
            {visible.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-zinc-400 dark:text-zinc-500">
                No hunts at this difficulty.
              </p>
            )}
          </div>
        </ScrollArea>
      </div>
    );
  }

  // ------------------------------------------------------------------ hunt --
  const bugLineSet = new Set(challenge.bugs.map((b) => b.line));
  const suspectSet = new Set(suspects);

  const rowState = (lineNo: number): "idle" | "suspect" | "correct" | "false" | "missed" => {
    if (!grade) return suspectSet.has(lineNo) ? "suspect" : "idle";
    if (bugLineSet.has(lineNo) && suspectSet.has(lineNo)) return "correct";
    if (!bugLineSet.has(lineNo) && suspectSet.has(lineNo)) return "false";
    if (bugLineSet.has(lineNo)) return "missed";
    return "idle";
  };

  const rowCls = (state: string): string => {
    switch (state) {
      case "suspect":
        return "cursor-pointer border-amber-300 bg-amber-50 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:hover:bg-amber-950/60";
      case "correct":
        return "border-emerald-400 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/40";
      case "false":
        return "border-rose-400 bg-rose-50 dark:border-rose-600 dark:bg-rose-950/40";
      case "missed":
        return "border-dashed border-rose-300 bg-rose-50/40 dark:border-rose-700 dark:bg-rose-950/20";
      default:
        return "cursor-pointer border-transparent hover:bg-zinc-100 dark:hover:bg-zinc-800/60";
    }
  };

  const bugForLine = (lineNo: number) => challenge.bugs.find((b) => b.line === lineNo);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="h-8 shrink-0 border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
          onClick={backToList}
        >
          <ChevronLeft className="mr-1 h-3.5 w-3.5" />
          All hunts
        </Button>
        <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{challenge.title}</span>
        <Badge variant="outline" className={`text-[10px] ${DIFFICULTY_STYLES[challenge.difficulty]}`}>
          {challenge.difficulty}
        </Badge>
        {grade?.solved ? (
          <Badge
            variant="outline"
            className="gap-1 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-3 w-3" />
            exterminated
          </Badge>
        ) : (
          <Badge variant="outline" className="gap-1 text-[10px] border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300">
            <Search className="h-3 w-3" />
            {suspects.length} marked
          </Badge>
        )}
        <span className="ml-auto flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400" aria-label="Elapsed time">
          <Timer className="h-3.5 w-3.5" aria-hidden />
          {formatTime(elapsed)}
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">attempt {attempts + 1}</span>
      </div>

      {/* brief + result banner */}
      <div
        className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
          grade
            ? grade.solved
              ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-300"
        }`}
      >
        <span className="font-medium">Task: </span>
        {challenge.brief}
        {grade && (
          <span className="mt-1 block font-medium">
            {grade.solved
              ? `Perfect — all ${challenge.bugs.length} bug${challenge.bugs.length === 1 ? "" : "s"} found, no innocent lines flagged!`
              : `You caught ${grade.found.length} of ${challenge.bugs.length} bugs and flagged ${grade.falsePositives.length} innocent line${grade.falsePositives.length === 1 ? "" : "s"}. Adjust your marks and check again.`}
          </span>
        )}
      </div>

      {hintShown && !grade?.solved && (
        <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{challenge.hint}</span>
        </div>
      )}

      {/* code with clickable lines */}
      <ScrollArea className="min-h-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
        <div className="p-2" role="group" aria-label="Mark the buggy lines">
          {lines.map((text, i) => {
            const lineNo = i + 1;
            const state = rowState(lineNo);
            const bug = bugForLine(lineNo);
            const showExplanation = (grade || revealed) && bugLineSet.has(lineNo) && bug;
            return (
              <div key={lineNo}>
                <button
                  onClick={() => (grade ? toggleAfterGrade(lineNo) : toggleSuspect(lineNo))}
                  disabled={revealed}
                  className={`flex w-full items-start gap-2 rounded-md border px-2 py-1 text-left font-mono text-xs transition-colors ${rowCls(state)}`}
                  aria-pressed={suspectSet.has(lineNo)}
                  aria-label={`Line ${lineNo}: ${state === "suspect" ? "marked as suspicious" : "mark as suspicious"}`}
                >
                  <span className="w-6 shrink-0 select-none text-right text-[10px] leading-5 text-zinc-400 dark:text-zinc-500">
                    {lineNo}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-all text-zinc-700 dark:text-zinc-300">
                    {text || " "}
                  </span>
                  {state === "correct" && <CheckCircle2 className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                  {state === "false" && <XCircle className="mt-1 h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />}
                  {state === "missed" && <BugOff className="mt-1 h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />}
                  {state === "suspect" && <Bug className="mt-1 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
                </button>
                {showExplanation && bug && (
                  <div className="mx-2 mb-1 rounded-md bg-rose-50 px-2.5 py-2 text-[11px] leading-relaxed text-rose-800 dark:bg-rose-950/30 dark:text-rose-300">
                    <span className="font-semibold uppercase tracking-wide">{bug.kind}</span>{" "}
                    — {bug.explanation}
                    <span className="mt-1 block font-mono text-[11px] text-rose-700 line-through decoration-rose-400 dark:text-rose-300">
                      - {(lines[bug.line - 1] ?? "").trim()}
                    </span>
                    <span className="block font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                      + {bug.fix.trim()}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>

      {/* actions */}
      <div className="flex flex-wrap items-center gap-2">
        {!grade?.solved && !revealed && (
          <Button
            onClick={check}
            disabled={suspects.length === 0}
            className="h-10 flex-1 bg-rose-600 text-white hover:bg-rose-700"
          >
            <Search className="mr-2 h-4 w-4" />
            Check answers
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-10 border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
          onClick={() => onLoad(challenge.buggyCode)}
          aria-label="Run the buggy program in the visualization"
        >
          <RotateCcw className="mr-1.5 h-4 w-4" />
          Run program
        </Button>
        {!hintShown && !grade?.solved && !revealed && (
          <Button
            variant="outline"
            size="sm"
            className="h-10 border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
            onClick={useHint}
          >
            <Lightbulb className="mr-1.5 h-4 w-4" />
            Hint
          </Button>
        )}
        {!revealed && !grade?.solved && (
          <Button
            variant="ghost"
            size="sm"
            className="h-10 text-zinc-500 dark:text-zinc-400"
            onClick={() => {
              setRevealed(true);
              setGrade(null);
            }}
          >
            <Zap className="mr-1.5 h-4 w-4" />
            Reveal bugs
          </Button>
        )}
        {(grade?.solved || revealed) && (
          <Button
            variant="outline"
            size="sm"
            className="h-10 flex-1 border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
            onClick={backToList}
          >
            Next hunt
          </Button>
        )}
      </div>
    </div>
  );
}
