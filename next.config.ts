import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // GitHub Pages serves at https://pratikkk.github.io/newcodevisualiser/
  basePath: "/newcodevisualiser",
  assetPrefix: "/newcodevisualiser",
  output: "export",
  trailingSlash: true,
  // Disable image optimization for static export (no image server)
  images: {
    unoptimized: true,
  },
  // Ignore build errors during static export
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
