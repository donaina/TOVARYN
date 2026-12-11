import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Served under /web behind Caddy (issue #137). Caddy keeps the prefix.
  basePath: "/web",
  // Self-contained server for the container image; trace from the monorepo root
  // so workspace dependencies are included.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  // The repository root AGENTS.md is the delivery contract. Disable Next.js
  // auto-generating a second, framework-version-specific agent file in apps/web.
  agentRules: false,
  experimental: {
    agentUpgrade: "security"
  }
};

export default nextConfig;
