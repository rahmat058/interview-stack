import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/tracks", destination: "/topics", permanent: true },
      { source: "/tracks/:track", destination: "/topics/track/:track", permanent: true },
      { source: "/dsa", destination: "/topics/dsa-patterns", permanent: true },
      { source: "/dsa/:slug", destination: "/topics/dsa-patterns", permanent: true },
      {
        source: "/vibecoding/ai-prompts",
        destination: "/vibecoding/frontend-backend-project-guardrails",
        permanent: true,
      },
    ];
  },
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
