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
  de: string;
  estado: string;
  rota?: string;
  passos?: string;
};

const TELAS: Tela[] = [
  {
    id: "pc-frente",
    onde: "pc",
    nome: "Escolher frente direto na fila",
    de: "Sai de: PC, aprovações pendentes. No design, “Trocar ou somar outra frente” era só um link; abri um painel na própria fila para marcar as frentes do trecho ou criar uma nova.",
    estado: "conectado",
    rota: "#/aprovacoes",
    passos: "Trocar ou somar outra frente",
  },
  {
    id: "pc-sem",
    onde: "pc",
    nome: "WhatsApp não configurado",
    de: "Sai de: PC, WhatsApp conectado. É o que aparece quando a Alice sobe sem o worker do WhatsApp.",
    estado: "sem-whatsapp",
    rota: "#/whatsapp",
  },
  {
    id: "pc-desv",
    onde: "pc",
    nome: "Desvinculado, com o QR",
    de: "Sai de: PC, vincular de novo (QR). Depois que você desvincula: o mesmo QR, com outro título e sem envio esperando.",
    estado: "desvinculado",
    rota: "#/whatsapp",
  },
  {
    id: "pc-codigo",
    onde: "pc",
    nome: "Código de 8 letras no PC",
    de: "Sai de: PC, vincular de novo (QR), e celular, vincular com código. O design tinha o botão “Vincular com código em vez do QR”, mas não a tela com o código.",
    estado: "desvinculado",
    rota: "#/whatsapp",
    passos: "Vincular com código em vez do QR",
  },
  {
    id: "pc-pausa",
    onde: "pc",
    nome: "Leitura pausada",
    de: "Sai de: PC, WhatsApp conectado. Depois de “Pausar a leitura”: o estado muda de cor e o botão vira “Retomar a leitura”.",
    estado: "pausado",
    rota: "#/whatsapp",
  },
  {
    id: "cel-recusadas",
    onde: "cel",
    nome: "Recusadas",
    de: "Sai de: celular, aprovadas, e PC, recusadas.",
    estado: "conectado",
    passos: "Aprovações|Recusadas",
  },
  {
    id: "cel-parado",
    onde: "cel",
    nome: "WhatsApp parado",
    de: "Sai de: celular, WhatsApp conectado, e PC, worker parado.",
    estado: "parado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-pausa",
    onde: "cel",
    nome: "Leitura pausada",
    de: "Sai de: celular, WhatsApp conectado.",
    estado: "pausado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-desv",
    onde: "cel",
    nome: "Desvinculado",
    de: "Sai de: celular, vincular com código. O mesmo código, com o título “Não vinculado”.",
    estado: "desvinculado",
    passos: "Mais|WhatsApp",
  },
  {
    id: "cel-sem",
    onde: "cel",
    nome: "Mais, sem WhatsApp",
    de: "Sai da tela Mais aprovada antes. Sem o worker, a linha do WhatsApp não aparece.",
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
  $("de").textContent = t.de;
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

for (const t of TELAS) {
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

abrir(TELAS[0]);
