import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repository root AGENTS.md is the delivery contract. Disable Next.js
  // auto-generating a second, framework-version-specific agent file in apps/web.
  agentRules: false,
  experimental: {
    agentUpgrade: "security"
  }
};

export default nextConfig;
