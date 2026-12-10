"use client";

// Route-level error boundary — catches runtime crashes anywhere under the app
// so a broken panel never white-screens the whole visualizer. The editor draft
// and all preferences live in localStorage, so they survive both "Try again"
// and a full reload.

import { useEffect } from "react";
import { AlertTriangle, Copy, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // surface the real stack in the console for diagnostics
    console.error(error);
  }, [error]);

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(
        [error.message, error.stack ?? "", error.digest ? `digest: ${error.digest}` : ""]
          .filter(Boolean)
          .join("\n"),
      );
    } catch {
      // clipboard unavailable (e.g. insecure context) — nothing else to do
    }
  };

  return (
    <main
      className="flex min-h-screen items-center justify-center bg-background p-6"
      role="alert"
      aria-live="assertive"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <AlertTriangle aria-hidden className="mx-auto h-10 w-10 text-amber-500" />
        <h1 className="mt-3 text-lg font-semibold">Something went wrong</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          An unexpected error interrupted the visualizer. Your saved code draft and
          preferences are safe — reloading restores them.
        </p>
        <pre className="fc-scroll mt-4 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md bg-zinc-100 p-3 text-left text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {error.message}
          {error.digest ? `\n\ndigest: ${error.digest}` : ""}
        </pre>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button onClick={reset} aria-label="Retry rendering the app">
            <RotateCcw aria-hidden className="mr-1 h-4 w-4" /> Try again
          </Button>
          <Button variant="outline" onClick={copyDetails} aria-label="Copy error details to the clipboard">
            <Copy aria-hidden className="mr-1 h-4 w-4" /> Copy details
          </Button>
        </div>
      </div>
    </main>
  );
}
