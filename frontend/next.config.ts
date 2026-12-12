import path from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// The repo's shared ../.env is the connection seam (AGENTS.md, Golden rule 3): read CARDANO_NETWORK from it. Secrets
// (DEMETER_API_KEY) live in this folder's gitignored .env.local and stay on the server.
loadEnvConfig(path.resolve(process.cwd(), ".."));

const network = (process.env.CARDANO_NETWORK || "preview").toLowerCase();

const config: NextConfig = {
  env: { NEXT_PUBLIC_CARDANO_NETWORK: network },
  // /api/blueprint reads ../blueprint/plutus.json at runtime: trace from the repo root so the file ships with the
  // serverless function (e.g. on Vercel, where the project's Root Directory is `frontend`).
  outputFileTracingRoot: path.resolve(process.cwd(), ".."),
  outputFileTracingIncludes: { "/api/blueprint": ["../blueprint/plutus.json"] },
};

export default config;
