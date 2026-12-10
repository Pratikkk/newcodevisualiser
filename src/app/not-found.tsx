import Link from "next/link";

// 404 page — this app is a single-route visualizer, so any unknown path lands
// here with a clear way back to the editor.

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background p-6 text-center">
      <p className="text-6xl font-bold tracking-tight text-zinc-300 dark:text-zinc-700">404</p>
      <h1 className="mt-3 text-xl font-semibold">Page not found</h1>
      <p className="mt-1 max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
        The visualizer lives on the home page. Anything else on this site is a typo,
        a stale link, or a bookmark pointing at a moved route.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Back to the visualizer
      </Link>
    </main>
  );
}
