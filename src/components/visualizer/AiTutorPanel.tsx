"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sparkles, GraduationCap, Loader2, AlertCircle, Footprints, BookOpen } from "lucide-react";
import ReactMarkdown from "react-markdown";

interface VarSnapshot {
  name: string;
  value: string;
  scope: string;
}

interface Props {
  code: string;
  language?: string;
  stepDesc?: string;
  stepIndex: number;
  totalSteps: number;
  nodeKind?: string;
  nodeLabel?: string;
  vars: VarSnapshot[];
  output: string[];
}

export function AiTutorPanel({ code, language = "javascript", stepDesc, stepIndex, totalSteps, nodeKind, nodeLabel, vars, output }: Props) {
  const [overview, setOverview] = useState<string>("");
  const [stepExplain, setStepExplain] = useState<string>("");
  const [loading, setLoading] = useState<"overview" | "step" | null>(null);
  const [error, setError] = useState<string>("");

  const ask = async (mode: "overview" | "step") => {
    setLoading(mode);
    setError("");
    try {
      const res = await fetch("/api/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, code, language, stepDesc, stepIndex, totalSteps, nodeKind, nodeLabel, vars, output }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      if (mode === "overview") {
        setOverview(data.explanation);
        setStepExplain("");
      } else {
        setStepExplain(data.explanation);
        setOverview("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="grid grid-cols-1 gap-2">
        <Button onClick={() => ask("overview")} disabled={loading !== null} className="bg-emerald-600 hover:bg-emerald-700 text-white h-11">
          {loading === "overview" ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BookOpen className="w-4 h-4 mr-2" />}
          Explain this program
        </Button>
        <Button
          onClick={() => ask("step")}
          disabled={loading !== null || totalSteps === 0}
          variant="outline"
          className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 h-11"
        >
          {loading === "step" ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Footprints className="w-4 h-4 mr-2" />}
          Explain current step
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm p-3">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {(overview || stepExplain) && (
        <Card className="flex min-h-0 flex-1 flex-col border-zinc-200">
          <CardHeader className="pb-2 px-4 pt-4">
            <CardTitle className="text-sm flex items-center gap-2 text-zinc-700">
              <GraduationCap className="w-4 h-4 text-emerald-600" />
              {overview ? "Program walkthrough" : `Step ${stepIndex} explained`}
            </CardTitle>
            <Separator className="mt-1" />
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 prose prose-sm prose-zinc max-w-none ai-markdown fc-scroll">
            <ReactMarkdown>{overview || stepExplain}</ReactMarkdown>
          </CardContent>
        </Card>
      )}

      {!overview && !stepExplain && !error && (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-500 flex items-start gap-2">
          <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <span>
            Ask the AI tutor to walk you through the whole program, or to zoom in on the exact step you are paused on
            in the flowchart.
          </span>
        </div>
      )}
    </div>
  );
}
