/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The OG route reads the display face from disk at request time.
  outputFileTracingIncludes: {
    "/opengraph-image": [
      "./assets/archivo-400.ttf",
      "./assets/archivo-800.ttf",
    ],
  },
  // Put title/meta in <head> for every client, not only crawler user agents.
  // Next otherwise streams metadata into the body and relies on hydration.
  htmlLimitedBots: /.*/,
  experimental: {
    optimizePackageImports: ["@ai-sdk/google", "@ai-sdk/groq"],
  },
};

export default nextConfig;
