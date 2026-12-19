/**
 * O app do celular no Chromium, pelo react-native-web, para fotografar as telas da etapa 5 em cada estado.
 * Os dados vêm da alice-api de mentira dos testes (teste/servidorAprovacoes.ts), com os exemplos do design.
 * ?estado=conectado|pausado|parado|vincular|desvinculado|sem-whatsapp escolhe o estado do WhatsApp.
 */
import { createRoot } from "react-dom/client";
import type { ResumoWhatsApp } from "../../src/nucleo";
import { servidorComFila } from "../../teste/servidorAprovacoes";
import { definirServidor } from "./falsos/conexao";

const estado = new URLSearchParams(location.search).get("estado") ?? "conectado";
const conexao = (estado === "pausado" || estado === "sem-whatsapp" ? "conectado" : estado) as ResumoWhatsApp["conexao"];
const s = servidorComFila({ conexao });

definirServidor(async (url, init) => {
  const r = await s.buscar(url, init);
  const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
  if (estado !== "pausado" && estado !== "sem-whatsapp") return r;
  if (caminho !== "/api/whatsapp" && caminho !== "/api/aprovacoes/resumo") return r;
  const d = await r.json();
  const zap = caminho === "/api/whatsapp" ? d : d.whatsapp;
  if (estado === "pausado") zap.pausado = true;
  else Object.assign(zap, { configurado: false, conexao: "desvinculado" });
  return new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
});

const { AppCelular } = await import("../../src/celular/App");
const raiz = document.getElementById("raiz");
if (raiz) createRoot(raiz).render(<AppCelular />);
