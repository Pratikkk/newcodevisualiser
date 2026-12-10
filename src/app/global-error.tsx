"use client";

// Root-level error boundary — last resort when the layout/parent shell itself
// fails (e.g. theme provider or fonts). Must render its own <html>/<body>.
// Keep styling inline-safe: globals.css may not have loaded here.

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#fafafa",
          color: "#18181b",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div
          role="alert"
          aria-live="assertive"
          style={{
            maxWidth: 420,
            width: "100%",
            padding: 24,
            border: "1px solid #e4e4e7",
            borderRadius: 12,
            background: "#fff",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 18, fontWeight: 600, margin: "0 0 8px" }}>
            The visualizer failed to start
          </h1>
          <p style={{ fontSize: 14, color: "#71717a", margin: "0 0 16px" }}>
            {error.message}
            {error.digest ? ` (digest: ${error.digest})` : ""}
          </p>
          <button
            onClick={reset}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              border: "1px solid #e4e4e7",
              background: "#18181b",
              color: "#fff",
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
