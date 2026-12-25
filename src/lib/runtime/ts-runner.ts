// ---------------------------------------------------------------------------
// ts-runner.ts — LOCAL TypeScript playground.
//
// Transpiles TypeScript to JavaScript using the TypeScript compiler (bundled
// with the app, no network round-trip), then runs the emitted JavaScript
// through the same tree-walking interpreter used for plain JavaScript.
//
// Everything runs in the user's browser:
//   1. ts.transpileModule strips types → plain ES2017 JavaScript
//   2. compileAndTrace parses, builds a flowchart and executes step by step
//
// Type errors are surfaced as parse errors before execution. Runtime errors
// (undefined variables, type mismatches at runtime, etc.) are caught by the
// interpreter and shown as runtime errors with line numbers.
//
// Limitations:
//   - No import/export or require() — single-file scripts only.
//   - TypeScript's type system is erased at compile time; only runtime type
//     errors surface (e.g. calling .map() on a number).
//   - The full type checker is intentionally not run: transpile-only keeps the
//     playground instant and the bundle small-ish (the TS compiler is loaded
//     lazily only when a TypeScript file is visualized).
// ---------------------------------------------------------------------------

import type { CompileResult } from "@/lib/interpreter";
import { compileAndTrace } from "@/lib/interpreter";

let tsModule: typeof import("typescript") | null = null;
let tsLoading: Promise<void> | null = null;

async function loadTs(): Promise<typeof import("typescript")> {
  if (tsModule) return tsModule;
  if (!tsLoading) {
    tsLoading = (async () => {
      tsModule = await import("typescript");
    })();
  }
  await tsLoading;
  return tsModule!;
}

export class TsTranspileError extends Error {
  constructor(message: string, public line: number) {
    super(message);
    this.name = "TsTranspileError";
  }
}

/** Transpile TypeScript source to plain JavaScript. Throws TsTranspileError
 *  on syntax errors (with a line number when available). */
async function transpile(code: string): Promise<string> {
  const ts = await loadTs();
  const result = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2017,
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
    },
    fileName: "index.ts",
    reportDiagnostics: true,
  });

  const diagnostics = result.diagnostics;
  if (diagnostics && diagnostics.length > 0) {
    // Surface the first syntax/semantic diagnostic as a transpile error.
    const d = diagnostics[0];
    const line = d.file
      ? d.file.getLineAndCharacterOfPosition(d.start!).line + 1
      : 0;
    const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n");
    throw new TsTranspileError(String(msg), line);
  }

  return result.outputText;
}

/** Run TypeScript code locally: transpile to JS, then trace with the JS
 *  interpreter. Returns a CompileResult identical in shape to compileAndTrace. */
export async function runTypeScript(code: string): Promise<CompileResult> {
  let js: string;
  try {
    js = await transpile(code);
  } catch (e) {
    if (e instanceof TsTranspileError) {
      return { parseError: { message: e.message, line: e.line } };
    }
    return { parseError: { message: String(e), line: 0 } };
  }

  // The emitted JS may contain import/export syntax that the interpreter
  // does not support. compileAndTrace will surface a clean parse error in
  // that case, which is acceptable for a single-file playground.
  return compileAndTrace(js);
}
