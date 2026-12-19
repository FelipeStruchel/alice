/**
 * A página de revisão das telas da etapa 5 feitas sem design aprovado. Uma tela de cada vez, na própria
 * página (sem iframe): o PC monta o AppPC de verdade e o celular, o AppCelular pelo react-native-web,
 * cada um com a alice-api de mentira no estado escolhido. Os botões da barra trocam a tela.
 */
import { createRoot, type Root } from "react-dom/client";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { definirServidor } from "./falsos/conexao";
import { tocar } from "./falsos/passos";
import { servidorPara } from "./falsos/servidor";

type Tela = {
  id: string;
  onde: "pc" | "cel";
  nome: string;
  /** a prancheta do design aprovado de que a tela é a construção; sem ela, a tela foi feita sem design */
  aprovado?: string;
  de?: string;
  estado: string;
  rota?: string;
  passos?: string;
};

export const TELAS: Tela[] = [
  // as 15 do design aprovado
  {
    id: "pc-fila",
    onde: "pc",
    nome: "Aprovações pendentes",
    aprovado: "Main",
    estado: "conectado",
    rota: "#/aprovacoes",
  },
  {
    id: "pc-rascunho",
    onde: "pc",
    nome: "Rascunho de resposta na conversa",
    aprovado: "PcProposta",
    estado: "conectado",
    rota: "#/aprovacoes/p/p-marina",
  },
  {
    id: "pc-aprovadas",
    onde: "pc",
    nome: "Aprovadas, com o envio que falhou",
    aprovado: "PcAprovadas",
    estado: "parado",
    rota: "#/aprovacoes/aprovadas",
  },
  {
    id: "pc-recusadas",
    onde: "pc",
    nome: "Recusadas",
    aprovado: "PcRecusadas",
    estado: "conectado",
    rota: "#/aprovacoes/recusadas",
  },
  {
    id: "pc-conversas",
    onde: "pc",
    nome: "Ligar e desligar conversas",
    aprovado: "PcConversas",
    estado: "conectado",
    rota: "#/whatsapp/conversas/marina",
  },
  {
    id: "pc-zap",
    onde: "pc",
    nome: "WhatsApp conectado",
    aprovado: "PcZapOk",
    estado: "conectado",
    rota: "#/whatsapp",
  },
  {
    id: "pc-vincular",
    onde: "pc",
    nome: "Vincular de novo (QR)",
    aprovado: "PcZapQR",
    estado: "vincular",
    rota: "#/whatsapp",
  },
  { id: "pc-parado", onde: "pc", nome: "Worker parado", aprovado: "PcZapCaiu", estado: "parado", rota: "#/whatsapp" },
  { id: "cel-fila", onde: "cel", nome: "Pendentes", aprovado: "CelFila", estado: "conectado", passos: "Aprovações" },
  {
    id: "cel-editar",
    onde: "cel",
    nome: "Editar antes de enviar",
    aprovado: "CelEditar",
    estado: "conectado",
    passos: "Aprovações|Editar",
  },
  {
    id: "cel-digital",
    onde: "cel",
    nome: "Confirmar com a digital",
    aprovado: "CelDigital",
    estado: "conectado",
    passos: "Aprovações|Aprovar e enviar",
  },
  {
    id: "cel-aprovadas",
    onde: "cel",
    nome: "Aprovadas",
    aprovado: "CelAprovadas",
    estado: "parado",
    passos: "Aprovações|Aprovadas",
  },
  {
    id: "cel-conversas",
    onde: "cel",
    nome: "Ligar e desligar conversas",
    aprovado: "CelConversas",
    estado: "conectado",
    passos: "Mais|WhatsApp|Conversas ligadas",
  },
  {
    id: "cel-zap",
    onde: "cel",
    nome: "WhatsApp conectado",
    aprovado: "CelWhatsApp",
    estado: "conectado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-vincular",
    onde: "cel",
    nome: "Vincular com código",
    aprovado: "CelVincular",
    estado: "vincular",
    passos: "Mais|WhatsApp",
  },
  // feitas sem design aprovado
  {
    id: "pc-sem-whatsapp",
    onde: "pc",
    nome: "WhatsApp não configurado",
    de: "Mais perto de: WhatsApp conectado. É o que aparece quando a Alice sobe sem o worker do WhatsApp.",
    estado: "sem-whatsapp",
    rota: "#/whatsapp",
  },
  {
    id: "pc-desvinculado",
    onde: "pc",
    nome: "Desvinculado",
    de: "Mais perto de: vincular de novo (QR). Depois que você desvincula: o mesmo QR, com outro título.",
    estado: "desvinculado",
    rota: "#/whatsapp",
  },
  {
    id: "pc-codigo",
    onde: "pc",
    nome: "Código de 8 letras no PC",
    de: "Mais perto de: vincular de novo (QR). O design tinha o botão “Vincular com código em vez do QR”, mas não a tela com o código.",
    estado: "desvinculado",
    rota: "#/whatsapp",
    passos: "Vincular com código em vez do QR",
  },
  {
    id: "pc-pausado",
    onde: "pc",
    nome: "Leitura pausada",
    de: "Mais perto de: WhatsApp conectado. Depois de “Pausar a leitura”.",
    estado: "pausado",
    rota: "#/whatsapp",
  },
  {
    id: "cel-recusadas",
    onde: "cel",
    nome: "Recusadas",
    de: "Mais perto de: aprovadas no celular e recusadas no PC.",
    estado: "conectado",
    passos: "Aprovações|Recusadas",
  },
  {
    id: "cel-parado",
    onde: "cel",
    nome: "WhatsApp parado",
    de: "Mais perto de: WhatsApp conectado no celular e worker parado no PC.",
    estado: "parado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-pausado",
    onde: "cel",
    nome: "Leitura pausada",
    de: "Mais perto de: WhatsApp conectado no celular.",
    estado: "pausado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-desvinculado",
    onde: "cel",
    nome: "Desvinculado",
    de: "Mais perto de: vincular com código. O mesmo código, com o título “Não vinculado”.",
    estado: "desvinculado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-sem-whatsapp",
    onde: "cel",
    nome: "Mais, sem WhatsApp",
    de: "Mais perto de: a tela Mais aprovada antes. Sem o worker, a linha do WhatsApp não aparece.",
    estado: "sem-whatsapp",
    passos: "Mais",
  },
];

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const appPc = $("app");
const caixaCel = $("celular");
const raizCel = $("raiz");
const falta = $("falta");
let raiz: Root | null = null;

// O app.css do PC estiliza a página inteira (body, #app): entra só quando a tela é do PC.
const cssPc = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "app.css" });

const { AppPC } = await import("../../src/pc/App");
const { AppCelular } = await import("../../src/celular/App");

function marcar(id: string) {
  for (const b of document.querySelectorAll<HTMLButtonElement>("#barra button"))
    b.setAttribute("aria-pressed", String(b.dataset.id === id));
}

async function abrir(t: Tela) {
  raiz?.unmount();
  raiz = null;
  marcar(t.id);
  falta.hidden = true;
  $("de").textContent = t.de ?? `Construção da tela aprovada ${t.aprovado}.`;
  const buscar = servidorPara(t.estado);
  if (t.onde === "pc") {
    if (!cssPc.isConnected) document.head.append(cssPc);
    caixaCel.hidden = true;
    appPc.hidden = false;
    location.hash = t.rota ?? "#/";
    raiz = createRoot(appPc);
    raiz.render(<AppPC api={new ApiAlice(transporteLocal("", buscar))} />);
    await tocar(t.passos ?? null, appPc);
  } else {
    cssPc.remove();
    appPc.hidden = true;
    caixaCel.hidden = false;
    definirServidor(buscar);
    raiz = createRoot(raizCel);
    raiz.render(<AppCelular />);
    await tocar(t.passos ?? null, raizCel);
  }
}

// #pc-fila (um nome simples, sem barra) abre só aquela tela, sem a barra: é o que o canvas de comparação mostra.
const sozinha = TELAS.find((t) => `#${t.id}` === location.hash);
document.body.classList.toggle("sozinha", !!sozinha);

for (const t of TELAS.filter((x) => !x.aprovado)) {
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: t.nome });
  b.dataset.id = t.id;
  b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", () => abrir(t));
  $(t.onde === "pc" ? "botoes-pc" : "botoes-cel").append(b);
}
$("ver-falta").dataset.id = "falta";
$("ver-falta").addEventListener("click", () => {
  raiz?.unmount();
  raiz = null;
  marcar("falta");
  cssPc.remove();
  appPc.hidden = true;
  caixaCel.hidden = true;
  falta.hidden = false;
  $("de").textContent = "";
});

abrir(sozinha ?? TELAS.filter((x) => !x.aprovado)[0]);
