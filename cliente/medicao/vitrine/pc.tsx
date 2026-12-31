/**
 * O app do PC com a mesma alice-api de mentira do celular (falsos/servidor.ts), para mostrar as telas da
 * etapa 5 em cada estado sem subir a alice-api. ?estado= escolhe o estado do WhatsApp.
 */
import { createRoot } from "react-dom/client";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { seguirPassos } from "./falsos/passos";
import { servidorDaUrl } from "./falsos/servidor";

// ?app=1 (ou o Mexer no PC): como dentro do app de PC, com uma ponte que não faz nada
const q = new URLSearchParams(location.search);
if (q.has("app") || q.get("fer")?.startsWith("mexer")) {
  const PASTAS = (q.get("escolhe") ?? "D:\\Fotos 2024").split(",");
  const ponte: Record<string, unknown> = {
    estado: async () => ({ alice: { estado: "ligada", problema: false }, partes: [] }),
    ajustes: async () => ({
      abrirComSistema: true,
      atalho: "Control+Alt+Space",
      comecarNaBandeja: true,
      atualizarSozinha: true,
      nucleoSozinho: true,
    }),
    aoMudar: () => () => {},
    escolherPasta: async () => PASTAS[0],
    escolherPastas: async () => PASTAS,
  };
  (window as { aliceApp?: unknown }).aliceApp = new Proxy(ponte, {
    get: (x, k) => x[k as string] ?? (String(k).startsWith("ao") ? undefined : async () => null),
  });
}

const raiz = document.getElementById("app");
if (raiz) createRoot(raiz).render(<AppPC api={new ApiAlice(transporteLocal("", servidorDaUrl()))} />);
seguirPassos();
