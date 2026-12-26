"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  History,
  CalendarClock,
  Brain,
} from "lucide-react";
import {
  dueCards,
  loadSrs,
  questionId,
  recordReview,
  scheduleLabel,
  type SrsCard,
} from "@/lib/srs";
import { aiQuizBrowser } from "@/lib/ai-browser";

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
  /** fired once per spaced review session, after the last card is answered */
  onReview?: (correct: number, total: number) => void;
  /** bumps whenever a review lands on a card — lets parents refresh stats */
  onReviewed?: () => void;
}

export function QuizPanel({ code, language, output, onComplete, onReview, onReviewed }: Props) {
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [cards, setCards] = useState<Record<number, SrsCard>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState<string>("openai");
  const [baseUrl, setBaseUrl] = useState<string>("");
  const [model, setModel] = useState<string>("");
  const [due, setDue] = useState<SrsCard[]>([]);
  const [reviewQs, setReviewQs] = useState<QuizQuestion[] | null>(null);
  const reportedRef = useRef(false);

  const refreshDue = useCallback(() => setDue(dueCards(loadSrs())), []);
  useEffect(() => {
    refreshDue();
  }, [refreshDue]);

  const generate = async () => {
    setLoading(true);
    setError("");
    setQuestions(null);
    setAnswers({});
    setCards({});
    setReviewQs(null);
    reportedRef.current = false;
    try {
      const { questions, source } = await aiQuizBrowser({
        code,
        language,
        output,
        provider,
        baseUrl: baseUrl || null,
        model: model || null,
      });
      setQuestions(questions as QuizQuestion[]);
      if (source === "fallback") {
        setError("No AI key configured — add one in Settings to use AI features.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const startReview = () => {
    reportedRef.current = false;
    setQuestions(null);
    setAnswers({});
    setCards({});
    setReviewQs(due.map((c) => ({ question: c.question, options: c.options, answer: c.answer, explanation: c.explanation })));
  };

  const exitReview = () => {
    setReviewQs(null);
    setAnswers({});
    setCards({});
    reportedRef.current = false;
    refreshDue();
  };

  const active = reviewQs ?? questions;

  const answer = (qi: number, oi: number) => {
    if (!active || answers[qi] !== undefined) return;
    setAnswers((a) => ({ ...a, [qi]: oi }));
    const q = active[qi];
    const correct = q.answer === oi;
    try {
      const card = recordReview(q, correct);
      setCards((c) => ({ ...c, [qi]: card }));
      onReviewed?.();
    } catch {
      // srs storage unavailable — quiz still works
    }
    if (reviewQs) refreshDue();
  };

  const answeredCount = active ? Object.keys(answers).length : 0;
  const correctCount = active
    ? Object.entries(answers).filter(([i, a]) => active[Number(i)]?.answer === a).length
    : 0;
  const allAnswered = active !== null && answeredCount === active.length;

  // report the finished session once per generated quiz / review session
  useEffect(() => {
    if (allAnswered && !reportedRef.current) {
      reportedRef.current = true;
      if (reviewQs) onReview?.(correctCount, reviewQs.length);
      else onComplete?.(correctCount, questions?.length ?? 0);
    }
    if (!allAnswered) reportedRef.current = false;
  }, [allAnswered, correctCount, questions, reviewQs, onComplete, onReview]);

  const isReview = reviewQs !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!isReview && (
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
        )}
        {questions && answeredCount > 0 && !isReview && (
          <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300">
            <Trophy className="h-3 w-3" />
            {correctCount}/{answeredCount}
          </Badge>
        )}
        {isReview && (
          <Badge variant="outline" className="gap-1 border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
            <History className="h-3 w-3" />
            spaced review · {correctCount}/{answeredCount}
          </Badge>
        )}
        {isReview && (
          <Button
            onClick={exitReview}
            variant="outline"
            className="h-11 border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
          >
            <RotateCcw className="mr-2 h-4 w-4" />
            Back
          </Button>
        )}
      </div>

      {/* spaced repetition bar */}
      {!isReview && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-gradient-to-r from-zinc-50 to-white px-2.5 py-2 dark:border-zinc-800 dark:from-zinc-900/60 dark:to-zinc-900"
          role="group"
          aria-label="Spaced repetition reviews"
        >
          <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
            <Brain className="h-3 w-3" aria-hidden /> spaced repetition
          </span>
          {due.length > 0 ? (
            <Button
              onClick={startReview}
              size="sm"
              className="h-8 bg-amber-500 text-white hover:bg-amber-600"
            >
              <History className="mr-1.5 h-3.5 w-3.5" />
              Review {due.length} due card{due.length === 1 ? "" : "s"}
            </Button>
          ) : (
            <span className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <CalendarClock className="h-3 w-3" aria-hidden />
              Nothing due — answer quiz questions to build your review schedule
            </span>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm p-3 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {active && (
        <ScrollArea className="min-h-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
          <div className="space-y-4 p-3">
            {allAnswered && (
              <div
                className={`rounded-lg border px-3 py-2.5 text-sm font-medium ${
                  correctCount === active.length
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : correctCount >= active.length / 2
                      ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                }`}
              >
                {isReview ? "Review complete" : "Quiz complete"}: {correctCount}/{active.length}{" "}
                correct.{" "}
                {correctCount === active.length
                  ? isReview
                    ? "These cards just moved further out — see you next interval."
                    : "Perfect — you can trace this program in your head!"
                  : isReview
                    ? "Missed cards were reset and will come back tomorrow."
                    : "Step through the visualization to see where your tracing went wrong."}
              </div>
            )}

            {active.map((q, qi) => {
              const picked = answers[qi];
              const answered = picked !== undefined;
              const card = cards[qi];
              const dueNow = !answered && due.some((c) => c.id === questionId(q.question));
              return (
                <div key={qi} className="rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                      <span className="mr-1.5 text-zinc-400 dark:text-zinc-500">{qi + 1}.</span>
                      {q.question}
                    </p>
                    {answered && card ? (
                      <Badge
                        variant="outline"
                        className={`shrink-0 gap-1 text-[10px] ${
                          q.answer === picked
                            ? "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
                            : "border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300"
                        }`}
                      >
                        <CalendarClock className="h-3 w-3" />
                        {scheduleLabel(card)}
                      </Badge>
                    ) : dueNow ? (
                      <Badge
                        variant="outline"
                        className="shrink-0 gap-1 border-amber-400 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                      >
                        <History className="h-3 w-3" />
                        due
                      </Badge>
                    ) : null}
                  </div>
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
                          onClick={() => answer(qi, oi)}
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

            {!isReview && (
              <Button
                onClick={generate}
                variant="outline"
                className="h-9 w-full border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
                size="sm"
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Regenerate quiz
              </Button>
            )}
          </div>
        </ScrollArea>
      )}

      {!active && !loading && !error && (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-500 dark:border-zinc-600 dark:bg-zinc-900/40 dark:text-zinc-400">
          The AI tutor turns the current program into a 5-question multiple-choice quiz: predict
          outputs, final variable values, loop counts, and which branches run. Answer, then check
          yourself against the step-by-step visualization. Every question is scheduled with spaced
          repetition (SM-2) — cards you find hard come back sooner, easy ones later.
        </div>
      )}
    </div>
  );
}
