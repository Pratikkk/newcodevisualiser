"use client";

import { useState } from "react";
import { PredictQuestion } from "@/lib/predict";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, SkipForward, ArrowRight, Lightbulb } from "lucide-react";

interface Props {
  question: PredictQuestion;
  stepDesc: string; // what actually happens (for feedback)
  onResult: (correct: boolean) => void;
  onSkip: () => void;
}

export function PredictionOverlay({ question, stepDesc, onResult, onSkip }: Props) {
  const [selected, setSelected] = useState<number | null>(null);

  const answered = selected !== null;
  const correct = answered && selected === question.answer;

  const kindLabel: Record<string, string> = {
    output: "Predict the output",
    decision: "Predict the branch",
    var: "Predict the value",
    desc: "Predict the next action",
  };

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center rounded-lg bg-zinc-900/40 p-4 backdrop-blur-[2px] dark:bg-zinc-950/70"
      role="dialog"
      aria-modal="true"
      aria-label="Prediction challenge"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-2 flex items-center justify-between">
          <Badge className="bg-violet-600 text-white hover:bg-violet-600">
            {kindLabel[question.kind]}
          </Badge>
          <button
            onClick={onSkip}
            className="flex items-center gap-1 text-xs text-zinc-500 transition-colors hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
            aria-label="Skip prediction"
          >
            <SkipForward className="h-3.5 w-3.5" />
            skip
          </button>
        </div>

        <p className="mb-3 text-sm font-medium text-zinc-800 dark:text-zinc-200">{question.prompt}</p>

        <div className="grid gap-2">
          {question.options.map((opt, i) => {
            const isAnswer = i === question.answer;
            const isPicked = i === selected;
            let cls =
              "border-zinc-200 bg-white hover:border-violet-400 hover:bg-violet-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-violet-500 dark:hover:bg-violet-950/40 dark:text-zinc-200";
            if (answered && isAnswer) {
              cls = "border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300";
            } else if (answered && isPicked && !isAnswer) {
              cls = "border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300";
            } else if (answered) {
              cls = "border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-500";
            }
            return (
              <button
                key={i}
                onClick={() => !answered && setSelected(i)}
                disabled={answered}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left font-mono text-sm transition-all ${cls}`}
                aria-label={`Option ${i + 1}: ${opt}`}
              >
                <span className="truncate">{opt}</span>
                {answered && isAnswer && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                {answered && isPicked && !isAnswer && (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
                )}
              </button>
            );
          })}
        </div>

        {!answered && (
          <p className="mt-3 flex items-start gap-1.5 text-xs text-zinc-400 dark:text-zinc-500">
            <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {question.hint}
          </p>
        )}

        {answered && (
          <div className="mt-3">
            <div
              className={`rounded-lg border px-3 py-2 text-sm ${
                correct
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
              }`}
            >
              <span className="font-semibold">{correct ? "Correct!" : "Not quite."}</span>{" "}
              The next step is: <code className="font-mono text-xs">{stepDesc}</code>
            </div>
            <Button
              onClick={() => onResult(!!correct)}
              className={`mt-3 h-11 w-full text-white ${
                correct ? "bg-emerald-600 hover:bg-emerald-700" : "bg-zinc-800 hover:bg-zinc-900 dark:bg-zinc-700 dark:hover:bg-zinc-600"
              }`}
            >
              Continue <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
