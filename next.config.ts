import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static export for GitHub Pages hosting
  output: "export",
  trailingSlash: true,
  // Disable image optimization for static export (no image server)
  images: {
    unoptimized: true,
  },
  // Ignore build errors during static export (typescript, etc.)
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Skip server-only checks for API routes that won't be used in static build
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
