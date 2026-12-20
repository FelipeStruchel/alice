process.env.TZ = "America/Sao_Paulo";

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["teste/**/*.test.ts"], environment: "node" },
});
