export * from "./parser";
export * from "./flowchart";
export * from "./interpreter";

import { parseCode, Program, SyntaxErrorX } from "./parser";
import { buildFlowchart, Flowchart, FlowMeta, StmtMeta } from "./flowchart";
import { traceProgram, ExecStep, TraceResult, CallNode } from "./interpreter";

export interface CompileResult {
  program?: Program;
  flow?: Flowchart;
  meta?: FlowMeta;
  steps?: ExecStep[];
  calls?: CallNode[];
  parseError?: { message: string; line: number };
  runtimeError?: { message: string; line: number };
}

export function compileAndTrace(src: string): CompileResult {
  let program: Program;
  try {
    program = parseCode(src);
  } catch (e) {
    if (e instanceof SyntaxErrorX) {
      return { parseError: { message: e.message, line: e.line } };
    }
    return { parseError: { message: String(e), line: 0 } };
  }

  const { flow, meta } = buildFlowchart(program);
  const trace: TraceResult = traceProgram(program, meta);
  return {
    program,
    flow,
    meta,
    steps: trace.steps,
    calls: trace.calls,
    runtimeError: trace.error ? { message: trace.error, line: trace.errorLine ?? 0 } : undefined,
  };
}

export type { StmtMeta };
