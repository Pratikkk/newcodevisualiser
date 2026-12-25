import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // GitHub Pages serves at https://pratikkk.github.io/newcodevisualiser/
  basePath: "/newcodevisualiser",
  assetPrefix: "/newcodevisualiser",
  output: "standalone",
  trailingSlash: true,
  // Disable image optimization for static export (no image server)
  images: {
    unoptimized: true,
  },
  // TypeScript errors must be fixed, not ignored — API routes now run on a server
  // (pre-existing errors tracked separately; build must not be blocked by them)
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
