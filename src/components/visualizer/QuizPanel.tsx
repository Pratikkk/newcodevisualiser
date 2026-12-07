"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ClipboardCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Trophy,
} from "lucide-react";

interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

interface Props {
  code: string;
  language: string;
  output: string[];
  /** fired once per generated quiz, after the last question is answered */
  onComplete?: (correct: number, total: number) => void;
}

export function QuizPanel({ code, language, output, onComplete }: Props) {
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const reportedRef = useRef(false);

  const generate = async () => {
    setLoading(true);
    setError("");
    setQuestions(null);
    setAnswers({});
    reportedRef.current = false;
    try {
      const res = await fetch("/api/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, language, output }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      setQuestions(data.questions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const answeredCount = questions ? Object.keys(answers).length : 0;
  const correctCount = questions
    ? Object.entries(answers).filter(([i, a]) => questions[Number(i)]?.answer === a).length
    : 0;
  const allAnswered = questions !== null && answeredCount === questions.length;

  // report the finished quiz once per generated quiz
  useEffect(() => {
    if (allAnswered && !reportedRef.current) {
      reportedRef.current = true;
      onComplete?.(correctCount, questions?.length ?? 0);
    }
    if (!allAnswered) reportedRef.current = false;
  }, [allAnswered, correctCount, questions, onComplete]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button
          onClick={generate}
          disabled={loading || !code}
          className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
        >
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <ClipboardCheck className="mr-2 h-4 w-4" />
          )}
          {questions ? "New quiz" : "Generate quiz with AI"}
        </Button>
        {questions && answeredCount > 0 && (
          <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300">
            <Trophy className="h-3 w-3" />
            {correctCount}/{answeredCount}
          </Badge>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm p-3 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {questions && (
        <ScrollArea className="min-h-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
          <div className="space-y-4 p-3">
            {allAnswered && (
              <div
                className={`rounded-lg border px-3 py-2.5 text-sm font-medium ${
                  correctCount === questions.length
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : correctCount >= questions.length / 2
                      ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                }`}
              >
                Quiz complete: {correctCount}/{questions.length} correct.{" "}
                {correctCount === questions.length
                  ? "Perfect — you can trace this program in your head!"
                  : "Step through the visualization to see where your tracing went wrong."}
              </div>
            )}

            {questions.map((q, qi) => {
              const picked = answers[qi];
              const answered = picked !== undefined;
              return (
                <div key={qi} className="rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="mb-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    <span className="mr-1.5 text-zinc-400 dark:text-zinc-500">{qi + 1}.</span>
                    {q.question}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {q.options.map((opt, oi) => {
                      const isAnswer = oi === q.answer;
                      const isPicked = oi === picked;
                      let cls = "border-zinc-200 bg-white hover:border-emerald-400 hover:bg-emerald-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/40 dark:text-zinc-200";
                      if (answered && isAnswer) cls = "border-emerald-500 bg-emerald-50 text-emerald-800 font-medium dark:bg-emerald-950/40 dark:text-emerald-300";
                      else if (answered && isPicked && !isAnswer) cls = "border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300";
                      else if (answered) cls = "border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-500";
                      return (
                        <button
                          key={oi}
                          onClick={() => !answered && setAnswers((a) => ({ ...a, [qi]: oi }))}
                          disabled={answered}
                          className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-all ${cls}`}
                        >
                          <span className="truncate font-mono">{opt}</span>
                          {answered && isAnswer && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                          {answered && isPicked && !isAnswer && <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />}
                        </button>
                      );
                    })}
                  </div>
                  {answered && q.explanation && (
                    <p className="mt-2 rounded-md bg-zinc-50 px-2.5 py-2 text-xs leading-relaxed text-zinc-600 dark:bg-zinc-900/40 dark:text-zinc-300">
                      {q.explanation}
                    </p>
                  )}
                </div>
              );
            })}

            <Button
              onClick={generate}
              variant="outline"
              className="h-9 w-full border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
              size="sm"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Regenerate quiz
            </Button>
          </div>
        </ScrollArea>
      )}

      {!questions && !loading && !error && (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-500 dark:border-zinc-600 dark:bg-zinc-900/40 dark:text-zinc-400">
          The AI tutor turns the current program into a 5-question multiple-choice quiz: predict
          outputs, final variable values, loop counts, and which branches run. Answer, then check
          yourself against the step-by-step visualization.
        </div>
      )}
    </div>
  );
}
