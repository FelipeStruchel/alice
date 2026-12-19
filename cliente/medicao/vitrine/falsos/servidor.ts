// A alice-api de mentira dos testes (com os exemplos do design), num estado do WhatsApp escolhido pela URL:
// ?estado=conectado|pausado|parado|vincular|desvinculado|sem-whatsapp
import type { ResumoWhatsApp } from "../../../src/nucleo";
import { servidorComFila } from "../../../teste/servidorAprovacoes";

// Um QR de enfeite (25 × 25, com os três quadrados de canto), no lugar do 3 × 3 dos testes.
function qrDeEnfeite(): string[] {
  const n = 25;
  const canto = (x: number, y: number) => {
    const m = Math.max(Math.abs(x - 3), Math.abs(y - 3));
    return m === 3 || m <= 1;
  };
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      if (x < 8 && y < 8) return canto(x, y) && x < 7 && y < 7 ? "1" : "0";
      if (x >= n - 8 && y < 8) return canto(x - (n - 7), y) && x >= n - 7 && y < 7 ? "1" : "0";
      if (x < 8 && y >= n - 8) return canto(x, y - (n - 7)) && x < 7 && y >= n - 7 ? "1" : "0";
      return (x * 7 + y * 13 + x * y) % 5 < 2 ? "1" : "0";
    }).join(""),
  );
}

export const servidorDaUrl = () => servidorPara(new URLSearchParams(location.search).get("estado") ?? "conectado");

export function servidorPara(estado: string) {
  const conexao = (
    estado === "pausado" || estado === "sem-whatsapp" ? "conectado" : estado
  ) as ResumoWhatsApp["conexao"];
  const s = servidorComFila({ conexao });
  return async (url: string, init?: RequestInit): Promise<Response> => {
    const r = await s.buscar(url, init);
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho === "/api/whatsapp/vincular") {
      const d = await r.json();
      if (d.vinculo?.qr_modulos) d.vinculo.qr_modulos = qrDeEnfeite();
      return new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
    }
    if (estado !== "pausado" && estado !== "sem-whatsapp") return r;
    if (caminho !== "/api/whatsapp" && caminho !== "/api/aprovacoes/resumo") return r;
    const d = await r.json();
    const zap = caminho === "/api/whatsapp" ? d : d.whatsapp;
    if (estado === "pausado") zap.pausado = true;
    else Object.assign(zap, { configurado: false, conexao: "desvinculado" });
    return new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
  };
}
