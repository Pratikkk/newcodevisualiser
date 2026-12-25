"use client";

import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Loader2, Sparkles, Gauge, FlaskConical } from "lucide-react";
import {
  ComplexityReport,
  complexityKey,
  opsForClass,
  formatOps,
  formatTime,
  opsTier,
} from "@/lib/complexity";
import { aiComplexityBrowser } from "@/lib/ai-browser";

const TIER_STYLES: Record<string, string> = {
  fast: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-900",
  ok: "text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-900",
  slow: "text-orange-700 bg-orange-50 border-orange-200 dark:text-orange-300 dark:bg-orange-950/40 dark:border-orange-900",
  danger: "text-red-700 bg-red-50 border-red-200 dark:text-red-300 dark:bg-red-950/40 dark:border-red-900",
};

// reference curves shown in the growth chart
const REFERENCE_CLASSES = ["1", "log n", "n", "n log n", "n^2", "2^n"];
const REFERENCE_LABELS: Record<string, string> = {
  "1": "O(1)",
  "log n": "O(log n)",
  n: "O(n)",
  "n log n": "O(n log n)",
  "n^2": "O(n²)",
  "2^n": "O(2ⁿ)",
};

const MAX_N = 50; // chart / slider domain
const Y_MAX_LOG = 9; // 10^9 ops cap on the y axis

interface Props {
  code: string;
  language: string;
  report: ComplexityReport;
  /** 0..1 fraction of the run completed (null when not started) */
  runProgress?: number | null;
  /** executed / total steps for the progress caption */
  executedSteps?: number;
  totalSteps?: number;
}

export function ComplexityPanel({ code, language, report, runProgress = null, executedSteps, totalSteps }: Props) {
  const reducedMotion = useReducedMotion();
  const [n, setN] = useState(12);
  const [explanation, setExplanation] = useState("");
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState("");
  const [provider, setProvider] = useState<string>("openai");
  const [baseUrl, setBaseUrl] = useState<string>("");
  const [model, setModel] = useState<string>("");

  const cls = complexityKey(report.estimate);

  // ops at the current slider position
  const currentOps = useMemo(() => (cls ? opsForClass(cls, n) : null), [cls, n]);
  const tier = currentOps !== null ? opsTier(currentOps) : null;

  // growth rows for the comparison table
  const growthRows = useMemo(
    () => [10, 100, 1_000, 10_000].map((size) => ({ size, ops: cls ? opsForClass(cls, size) : 0 })),
    [cls]
  );

  // polyline points for each reference curve (linear x, log y)
  const curves = useMemo(() => {
    const W = 300;
    const H = 130;
    const padX = 6;
    const padY = 8;
    const x = (v: number) => padX + (v / MAX_N) * (W - 2 * padX);
    const y = (ops: number) => {
      const log = Math.min(Math.log10(Math.max(ops, 1)), Y_MAX_LOG);
      return padY + (1 - log / Y_MAX_LOG) * (H - 2 * padY);
    };
    return REFERENCE_CLASSES.map((c) => {
      const pts: [number, number][] = [];
      for (let v = 1; v <= MAX_N; v += 1) {
        const ops = opsForClass(c, v);
        if (Math.log10(ops) > Y_MAX_LOG) break; // curve leaves the chart
        pts.push([x(v), y(ops)]);
      }
      return {
        cls: c,
        pts,
        points: pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" "),
        active: cls === c,
      };
    });
  }, [cls]);

  // point on the active curve at the run's current progress (interpolated)
  const progressPoint = useMemo(() => {
    if (runProgress === null || runProgress <= 0) return null;
    const activeCurve = curves.find((c) => c.active);
    if (!activeCurve || activeCurve.pts.length < 2) return null;
    const targetX = 6 + Math.min(runProgress, 1) * (300 - 12);
    const pts = activeCurve.pts;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      if (targetX <= x1) {
        const t = x1 === x0 ? 0 : (targetX - x0) / (x1 - x0);
        return { x: targetX, y: y0 + t * (y1 - y0), consumedPts: pts.slice(0, i + 1) };
      }
    }
    const [lx, ly] = pts[pts.length - 1];
    return { x: lx, y: ly, consumedPts: pts };
  }, [curves, runProgress]);

  const consumedPointsStr = progressPoint
    ? progressPoint.consumedPts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" ")
    : null;

  const explainWithAi = async () => {
    setExplaining(true);
    setExplainError("");
    setExplanation("");
    try {
      const { explanation, source } = await aiComplexityBrowser({
        code,
        language,
        estimate: report.estimate,
        basis: report.basis,
        recursion: report.recursion,
        maxLoopDepth: report.maxLoopDepth,
        measured: report.measured,
        provider,
        baseUrl: baseUrl || null,
        model: model || null,
      });
      setExplanation(explanation);
      if (source === "fallback") {
        setExplainError("No AI key configured — add one in Settings to use AI features.");
      }
    } catch (e) {
      setExplainError(e instanceof Error ? e.message : "Failed to generate explanation.");
    } finally {
      setExplaining(false);
    }
  };

  return (
    <div className="max-h-[300px] min-h-[200px] w-full overflow-y-auto rounded-lg border border-zinc-200 p-4 dark:border-zinc-800 xl:max-h-none xl:h-full fc-scroll">
      {/* -------- estimate header -------- */}
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          {report.estimate ? (
            <span className="font-mono text-base font-bold text-emerald-800 dark:text-emerald-300">{report.estimate}</span>
          ) : (
            <span className="text-sm text-emerald-800 dark:text-emerald-300">estimate unavailable</span>
          )}
          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">estimated time complexity</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-emerald-800/80 dark:text-emerald-300/80">{report.basis}.</p>
        {report.recursion && (
          <p className="mt-0.5 text-[11px] leading-snug text-emerald-800/80 dark:text-emerald-300/80">Recursion: {report.recursion}.</p>
        )}
      </div>

      {/* -------- growth curve chart -------- */}
      {cls && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Growth of work as input size n increases (log scale)
          </p>
          <div className="rounded-lg border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
            <svg viewBox="0 0 300 130" className="h-32 w-full" role="img" aria-label="Complexity growth chart">
              {[0, 3, 6, 9].map((logv) => (
                <g key={logv}>
                  <line
                    x1="6"
                    x2="294"
                    y1={8 + (1 - logv / Y_MAX_LOG) * 114}
                    y2={8 + (1 - logv / Y_MAX_LOG) * 114}
                    className="stroke-zinc-200 dark:stroke-zinc-700"
                    strokeWidth="0.5"
                  />
                  <text x="296" y={10 + (1 - logv / Y_MAX_LOG) * 114} fontSize="6" className="fill-zinc-400 dark:fill-zinc-500" textAnchor="end">
                    1e{logv}
                  </text>
                </g>
              ))}
              {curves.map((c) => (
                <polyline
                  key={c.cls}
                  points={c.points}
                  fill="none"
                  strokeWidth={c.active ? 2.2 : 1}
                  strokeLinejoin="round"
                  pathLength={c.active && !reducedMotion ? 1 : undefined}
                  className={`${c.active && !reducedMotion ? "curve-draw" : ""} ${
                    c.active
                      ? "stroke-emerald-600 dark:stroke-emerald-400"
                      : "stroke-zinc-300 dark:stroke-zinc-600"
                  }`}
                />
              ))}
              {/* consumed work overlay: solid line up to the run's current progress */}
              {consumedPointsStr && (
                <polyline
                  points={consumedPointsStr}
                  fill="none"
                  className="stroke-emerald-700 dark:stroke-emerald-300"
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {/* marker at slider n */}
              {currentOps !== null && Math.log10(currentOps) <= Y_MAX_LOG && (
                <g>
                  <line
                    x1={6 + (n / MAX_N) * 288}
                    x2={6 + (n / MAX_N) * 288}
                    y1="4"
                    y2="126"
                    className="stroke-zinc-400 dark:stroke-zinc-500"
                    strokeWidth="0.75"
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={6 + (n / MAX_N) * 288}
                    cy={8 + (1 - Math.min(Math.log10(currentOps), Y_MAX_LOG) / Y_MAX_LOG) * 114}
                    r="3"
                    className="fill-emerald-600 dark:fill-emerald-400"
                  />
                </g>
              )}
              {/* glowing "you are here" head that travels along the curve as the run progresses */}
              {progressPoint && (
                <g
                  style={{
                    transform: `translate(${progressPoint.x}px, ${progressPoint.y}px)`,
                    transition: reducedMotion ? "none" : "transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                  aria-hidden
                >
                  <circle r={7} opacity={0.25} className="chart-marker fill-emerald-600 dark:fill-emerald-400" />
                  <circle r={3.5} strokeWidth={1.2} className="fill-emerald-700 dark:fill-emerald-300 stroke-background" />
                </g>
              )}
            </svg>
            {progressPoint && (
              <div
                className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                aria-live="polite"
              >
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden />
                work consumed so far:
                {typeof executedSteps === "number" && typeof totalSteps === "number" && totalSteps > 0
                  ? ` ${executedSteps}/${totalSteps} steps`
                  : ` ${Math.round((runProgress ?? 0) * 100)}%`}
              </div>
            )}
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {REFERENCE_CLASSES.map((c) => (
                <span
                  key={c}
                  className={`font-mono text-[10px] ${cls === c ? "font-bold text-emerald-700 dark:text-emerald-300" : "text-zinc-400 dark:text-zinc-500"}`}
                >
                  {REFERENCE_LABELS[c]}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* -------- interactive input-size simulator -------- */}
      {cls && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Simulate an input of size <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">n = {n}</span>
          </p>
          <Slider
            value={[n]}
            min={1}
            max={MAX_N}
            step={1}
            onValueChange={(v) => setN(v[0] ?? n)}
            aria-label="Input size n"
          />
          {currentOps !== null && tier && (
            <div className={`mt-2 flex items-center justify-between rounded-lg border p-2.5 ${TIER_STYLES[tier]}`}>
              <div>
                <div className="font-mono text-sm font-bold">{formatOps(currentOps)} ops</div>
                <div className="text-[10px] opacity-80">at ~10M ops/sec</div>
              </div>
              <div className="text-right">
                <div className="font-mono text-sm font-bold">{formatTime(currentOps)}</div>
                <div className="text-[10px] opacity-80">estimated runtime</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* -------- growth table -------- */}
      {cls && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Projected cost at common input sizes</p>
          <div className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-zinc-50 text-zinc-500 dark:bg-zinc-900/40 dark:text-zinc-400">
                  <th className="px-2.5 py-1.5 font-medium">n</th>
                  <th className="px-2.5 py-1.5 font-medium">Operations</th>
                  <th className="px-2.5 py-1.5 font-medium">Runtime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 font-mono dark:divide-zinc-800">
                {growthRows.map(({ size, ops }) => (
                  <tr key={size}>
                    <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-300">{size.toLocaleString()}</td>
                    <td className="px-2.5 py-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          tier === null
                            ? ""
                            : {
                                fast: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
                                ok: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
                                slow: "bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300",
                                danger: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
                              }[opsTier(ops)]
                        }`}
                      >
                        {formatOps(ops)}
                      </span>
                    </td>
                    <td className={`px-2.5 py-1.5 ${tier === null ? "text-zinc-600 dark:text-zinc-300" : TIER_STYLES[opsTier(ops)].split(" ")[0]}`}>
                      {formatTime(ops)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* -------- measured profile -------- */}
      <div className="mt-4">
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
          <FlaskConical className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
          Measured on this run
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-2 text-center dark:border-zinc-800/70 dark:bg-zinc-900/40">
            <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{report.measured.steps}</div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">steps</div>
          </div>
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-2 text-center dark:border-zinc-800/70 dark:bg-zinc-900/40">
            <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{report.measured.calls}</div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">function calls</div>
          </div>
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-2 text-center dark:border-zinc-800/70 dark:bg-zinc-900/40">
            <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{report.measured.maxCallDepth}</div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">max call depth</div>
          </div>
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-2 text-center dark:border-zinc-800/70 dark:bg-zinc-900/40">
            <div className="font-mono text-lg font-semibold text-zinc-800 dark:text-zinc-200">{report.measured.uniqueLines}</div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">lines executed</div>
          </div>
        </div>
        {report.measured.steps === 0 && (
          <p className="mt-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">Run the visualization to measure real execution counts.</p>
        )}
      </div>

      {/* -------- AI explanation -------- */}
      <div className="mt-4">
        <Button
          size="sm"
          variant="outline"
          className="w-full border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          onClick={explainWithAi}
          disabled={explaining}
        >
          {explaining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {explaining ? "Thinking..." : "Explain this complexity with AI"}
        </Button>
        {explainError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{explainError}</p>}
        {explanation && (
          <div className="prose prose-xs mt-3 max-w-none rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-200 dark:[&_strong]:text-zinc-200 [&_li]:my-0 [&_p]:my-1 [&_strong]:text-zinc-800">
            <ReactMarkdown>{explanation}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}
