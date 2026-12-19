process.env.TZ = "America/Sao_Paulo"; // datas e horários como no PC do Felipe

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./teste/preparar.ts"],
    include: ["teste/**/*.test.ts", "teste/**/*.test.tsx"],
  },
});
