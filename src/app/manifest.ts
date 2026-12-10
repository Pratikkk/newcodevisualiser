import type { MetadataRoute } from "next";

// PWA manifest — makes the visualizer installable as a standalone app
// (desktop/mobile "Add to home screen") with proper icons and theming.
// Next.js serves this at /manifest.webmanifest and injects the <link> tag.

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Code Visualizer — Interactive Flowchart Execution",
    short_name: "Code Visualizer",
    description:
      "Watch code execute step by step on an interactive flowchart, with live variable state, console output and AI explanations.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#18181b",
    icons: [
      { src: "/icon2.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon3.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon3.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
