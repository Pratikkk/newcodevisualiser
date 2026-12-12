import { analyzeTraceAi } from "../src/lib/ai-analyze";
import { readFileSync } from "fs";

const code = readFileSync("/home/z/my-project/tmp-heapsort.cpp", "utf8");
const t0 = Date.now();
try {
  const r = await analyzeTraceAi(code, "cpp", "Sorted array: 10 6 7 9 12 \n");
  const trace = r.trace as { nodes?: unknown[]; steps?: unknown[]; error?: unknown };
  console.log("elapsed:", Date.now() - t0, "ms");
  console.log("nodes:", trace?.nodes?.length, "steps:", trace?.steps?.length, "error:", JSON.stringify(trace?.error ?? null));
} catch (e) {
  console.log("elapsed:", Date.now() - t0, "ms | FAILED:", e instanceof Error ? e.message : e);
}
process.exit(0);
