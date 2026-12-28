process.env.TZ = "America/Sao_Paulo"; // datas e horários como no PC do Felipe

import { defineConfig } from "vitest/config";

export default defineConfig({
  // O celular roda nos testes pelo react-native-web: mesmas telas, no jsdom.
  resolve: {
    alias: {
      "react-native": "react-native-web",
      // Os avisos do sistema não existem no jsdom: um falso guarda o que foi marcado (teste/notificacoesFalsas.ts).
      "expo-notifications": new URL("./teste/notificacoesFalsas.ts", import.meta.url).pathname,
    },
    extensions: [".web.tsx", ".web.ts", ".web.js", ".tsx", ".ts", ".mjs", ".js", ".jsx", ".json"],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./teste/preparar.ts"],
    include: ["teste/**/*.test.ts", "teste/**/*.test.tsx"],
  },
});
