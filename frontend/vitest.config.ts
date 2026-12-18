import { defineConfig } from "vitest/config";

// Transaction tests (*.spec.ts): they import modules with extensionless paths, which `node --test` can't load. The
// plain unit tests (*.test.ts) stay on node --test.
export default defineConfig({ test: { include: ["src/**/*.spec.ts"] } });
