// Monta o app do celular para o navegador (react-native-web), só para a medição fotografar as telas.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const aqui = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const expo = aqui("./falsos/expo.tsx");

export default defineConfig({
  root: aqui("."),
  base: "./",
  logLevel: "warn",
  build: {
    outDir: aqui("../saida/celular-web"),
    emptyOutDir: true,
    target: "es2022",
  },
  esbuild: { jsx: "automatic" },
  define: { __DEV__: "false", "process.env.NODE_ENV": '"production"', global: "globalThis" },
  resolve: {
    extensions: [".web.tsx", ".web.ts", ".web.js", ".tsx", ".ts", ".mjs", ".js", ".jsx", ".json"],
    alias: [
      { find: /^react-native$/, replacement: "react-native-web" },
      { find: /^react-native-svg$/, replacement: aqui("./falsos/svg.tsx") },
      {
        find: /^(expo-font|expo-status-bar|expo-secure-store|expo-local-authentication|expo-clipboard|expo-camera|react-native-safe-area-context)$/,
        replacement: expo,
      },
      { find: /^\.\.?\/(\.\.\/)?conexao$/, replacement: aqui("./falsos/conexao.tsx") },
    ],
  },
  plugins: [
    {
      // tema.ts carrega as fontes com require() do Metro; aqui elas vêm do fontes.css
      name: "fontes-do-metro",
      transform(codigo, id) {
        if (id.endsWith("celular/tema.ts")) return codigo.replace(/require\("[^"]+\.ttf"\)/g, '""');
      },
    },
  ],
});
