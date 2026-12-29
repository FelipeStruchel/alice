// A caixa do atalho (tela "Perguntar à Alice", aprovada em 19/12/2026): pergunta rápida, resposta curta; para
// seguir conversando, leva para a janela. Esc ou clicar fora fecha sem perder o que foi digitado.
import {
  type AnexosDaMensagem,
  type Arquivo,
  detalheDoArquivo,
  fraseMontando,
  iconeDaTrilha,
  linhaDaLeitura,
  type TipoArquivo,
} from "../../../cliente/src/nucleo/arquivos";
import { AnexosDaCaixa, folhinha } from "./anexos";
import { type Cartao, CartaoNaCaixa } from "./cartao";
import { formatada } from "./formatada";
import { esc, ic, onda } from "./icones";
import { pagina } from "./pagina";

const caixa = document.getElementById("caixa") as HTMLDivElement;
const form = document.getElementById("form") as HTMLFormElement;
const entrada = document.getElementById("pergunta") as HTMLInputElement;
const enviar = document.getElementById("enviar") as HTMLButtonElement;
const corpo = document.getElementById("corpo") as HTMLDivElement;
document.getElementById("logo")?.insertAdjacentHTML("afterbegin", onda("#3438D1"));
enviar.innerHTML = ic("enviar", 18, 2);
const clipe = document.getElementById("clipe") as HTMLButtonElement;
clipe.innerHTML = ic("clipe", 22, 1.9);

let ligada = true;
let conversa: string | null = null;
let texto = "";
let trilha: string[] = [];
let atalho = ["Ctrl"];
/** O que ela propôs criar nesta resposta, e o pedido que gerou: Enter de novo, sem mudar o texto, cria. */
let cartoes: CartaoNaCaixa[] = [];
let propostos: Cartao[] = [];
let perguntado = "";
/** O que ela fez, leu e perguntou nesta resposta. */
let anexosDela: AnexosDaMensagem = {};
/** A pergunta que está na tela já foi: escrever outra começa sem os arquivos dela. */
let respondida = false;
let respondendo = false;
let fechando: ReturnType<typeof setTimeout> | undefined;
/** Depois de criar, a caixa fecha sozinha; com um erro na tela, não. */
const FECHA_MS = 4000;
/** O cartão já diz tudo. Uma resposta maior que isto fala de outra coisa também, e fica em cima dele. */
const FALA_CURTA = 160;

// A janela cresce com a resposta, até caber na tela; daí em diante, a resposta rola.
document.documentElement.style.setProperty("--cabe", `${Math.round(Math.min(560, screen.availHeight / 2))}px`);

function ajustar(): void {
  void pagina.tamanho(caixa.getBoundingClientRect().height + 40);
}

const anexos = new AnexosDaCaixa(document.getElementById("anexos") as HTMLDivElement, clipe, {
  arquivos: (metodo, caminho, corpo) => pagina.arquivos(metodo, caminho, corpo),
  caminhoSolto: (f) => pagina.caminhoSolto(f),
  prender: (sim) => void pagina.prender(sim),
  mudou: () => {
    enviar.disabled = !podeEnviar();
    if (!conversa && !texto && ligada && !respondendo) dicas();
    else ajustar();
  },
});
const podeEnviar = () => !respondendo && !anexos.presa && (!!entrada.value.trim() || anexos.tem);

function dicas(): void {
  const k = (t: string) => `<kbd>${esc(t)}</kbd>`;
  const ctrl = k(atalho[0] ?? "Ctrl");
  const linhas = !anexos.ligado
    ? [`${k("Enter")} envia`, `${k("Esc")} fecha`, `${ctrl} ${k("Enter")} continua na janela`]
    : anexos.tem
      ? [`${k("Enter")} envia`, `${ctrl} ${k("Enter")} continua na janela`]
      : [`${k("Enter")} envia`, `${k("Esc")} fecha`, `${ctrl} ${k("V")} cola um arquivo ou print`];
  corpo.innerHTML = `<div class="dicas">${linhas.map((l) => `<span>${l}</span>`).join("")}</div>`;
  ajustar();
}

function desligada(): void {
  corpo.innerHTML = `<div class="desligada"><span>A Alice está desligada.</span><button type="button" class="btn peq" id="ligar">${ic("desligar", 16, 2)}Ligar e perguntar</button></div>`;
  document.getElementById("ligar")?.addEventListener("click", async () => {
    corpo.innerHTML = `<div class="vivo"><div role="status">${onda("#3438D1", "#F2C94C", 34, 22, 2.2, "onda")}<span>Ligando a Alice</span></div></div>`;
    await pagina.ligarEPerguntar();
    for (let i = 0; i < 300; i++) {
      const e = await pagina.estado().catch(() => null);
      if (e?.alice.estado === "ligada") break;
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    ligada = true;
    void perguntar();
  });
  ajustar();
}

function vivo(rotulo: string): void {
  corpo.innerHTML = `<div class="vivo"><div role="status">${onda("#3438D1", "#F2C94C", 34, 22, 2.2, "onda")}<span>${esc(rotulo)}</span></div></div>`;
  ajustar();
}

function fecharDaquiAPouco(sim: boolean): void {
  clearTimeout(fechando);
  if (!sim || cartoes.some((c) => c.pendente)) return;
  fechando = setTimeout(() => {
    void pagina.acao("fechar-perguntar");
    entrada.value = "";
    enviar.disabled = true;
    texto = "";
    conversa = null;
    cartoes = [];
    anexos.esvaziar();
    dicas();
  }, FECHA_MS);
}

/** Os cartões no lugar da resposta. */
function mostrarCartoes(): void {
  if (texto.length > FALA_CURTA) resposta(false);
  else corpo.innerHTML = "";
  cartoes = propostos.map((c) => {
    const div = document.createElement("div");
    corpo.append(div);
    return new CartaoNaCaixa(div, c, {
      cartao: (id, acao, dados) => pagina.cartao(id, acao, dados),
      entender: (q) => pagina.entender(q),
      frentes: () => pagina.frentes(),
      avisos: (id) => void pagina.avisos(id),
      ajustar,
      resolvido: fecharDaquiAPouco,
    });
  });
  ajustar();
}

const ICONE: Partial<Record<ReturnType<typeof iconeDaTrilha>, string>> = {
  cal: "agenda",
  folha: "folha",
  foto: "foto",
};

/** Sem prévia, porque a caixa é pequena: Abrir mostra a prévia na janela. */
function arquivoDela(a: Arquivo): string {
  const pronto = a.estado === "pronto";
  return `<div class="aq-feito">${folhinha(a.tipo, a.selo, 34)}<div><strong>${esc(a.nome)}</strong><small>${esc(pronto ? detalheDoArquivo(a) : fraseMontando(a.tipo))}</small></div>${
    pronto
      ? `<button type="button" class="btn peq" data-abrir="${esc(a.id)}"${conversa ? "" : " disabled"}>Abrir</button><button type="button" class="btn sec peq" data-salvar="${esc(a.id)}">Salvar uma cópia</button>`
      : ""
  }<p role="status" hidden></p></div>`;
}

async function salvar(b: HTMLButtonElement): Promise<void> {
  const r = await pagina.salvarArquivo(b.dataset.salvar ?? "").catch(() => ({}) as { salvo?: string; onde?: string });
  const p = b.parentElement?.querySelector("p");
  if (!r || !p) return;
  p.hidden = false;
  p.className = r.salvo ? "ok" : "ruim";
  p.textContent = r.salvo
    ? `Cópia salva em ${r.onde}.`
    : "Não consegui salvar nessa pasta. O arquivo continua aqui na conversa.";
  ajustar();
}

function resposta(final: boolean): void {
  const linhas = trilha
    .map((t) => `<p class="trilha">${ic(ICONE[iconeDaTrilha(t)] ?? "aprovacoes", 15, 2)}<span>${esc(t)}</span></p>`)
    .concat(
      (anexosDela.leituras ?? []).flatMap((l) => {
        const x = linhaDaLeitura(l);
        return x ? [`<p class="trilha">${ic("pasta", 15, 2)}<span>${esc(x.frase)}</span></p>`] : [];
      }),
    )
    .join("");
  const feitos = (anexosDela.arquivos ?? []).filter((a) => a.estado === "pronto" || a.estado === "montando");
  corpo.innerHTML = `<div class="resposta">${linhas}${formatada(texto, !final)}${feitos.map(arquivoDela).join("")}${
    final && conversa && !feitos.length
      ? `<div class="acoes"><button type="button" class="btn sec peq" id="continuar">Continuar na janela</button><span>Fica salva como conversa nova.</span></div>`
      : ""
  }</div>`;
  document
    .getElementById("continuar")
    ?.addEventListener("click", () => conversa && void pagina.continuarNaJanela(conversa));
  for (const b of corpo.querySelectorAll<HTMLButtonElement>("[data-abrir]"))
    b.addEventListener("click", () => conversa && void pagina.abrirArquivo(conversa, b.dataset.abrir ?? ""));
  for (const b of corpo.querySelectorAll<HTMLButtonElement>("[data-salvar]"))
    b.addEventListener("click", () => void salvar(b));
  ajustar();
}

async function perguntar(): Promise<void> {
  const q = entrada.value.trim();
  if (respondendo || anexos.presa || (!q && !anexos.tem)) return;
  if (!ligada) return desligada();
  if (respondida) anexos.esvaziar(); // já foram com a pergunta anterior
  respondendo = true;
  enviar.disabled = true;
  clipe.disabled = true;
  anexosDela = {};
  texto = "";
  trilha = [];
  conversa = null;
  cartoes = [];
  propostos = [];
  perguntado = q;
  clearTimeout(fechando);
  vivo("Pensando");
  try {
    conversa = await pagina.perguntar(q, await anexos.anexos());
    respondida = true;
    if (propostos.length) mostrarCartoes();
    else resposta(true);
  } catch {
    corpo.innerHTML = `<div class="desligada"><span>Não consegui enviar.</span></div>`;
    ajustar();
  } finally {
    respondendo = false;
    clipe.disabled = false;
    enviar.disabled = !podeEnviar();
  }
}

pagina.no("perguntar:evento", (ev: { evento: string; dados: Record<string, unknown> }) => {
  if (ev.evento === "etapa") {
    const depois = ev.dados.depois as string | undefined;
    if (depois && !trilha.includes(depois)) trilha.push(depois);
    if (!texto) vivo(String(ev.dados.rotulo ?? "Pensando"));
  } else if (ev.evento === "lembrancas") {
    const n = (ev.dados.itens as unknown[] | undefined)?.length ?? 0;
    if (n && !texto) vivo(n === 1 ? "Achei 1 lembrança" : `Achei ${n} lembranças`);
  } else if (ev.evento === "texto") {
    texto += String(ev.dados.texto ?? "");
    resposta(false);
  } else if (ev.evento === "cartoes") {
    propostos = (ev.dados.itens as Cartao[] | undefined) ?? [];
  } else if (ev.evento === "montando") {
    if (!texto) vivo(fraseMontando(ev.dados.tipo as TipoArquivo));
  } else if (ev.evento === "arquivos") {
    anexosDela = ev.dados as AnexosDaMensagem;
    if (Array.isArray(ev.dados.trilha)) trilha = ev.dados.trilha as string[];
    if (texto) resposta(false);
  } else if (ev.evento === "erro") {
    texto = ev.dados.arquivo
      ? `Não consegui ler ${ev.dados.arquivo} agora. O arquivo está guardado aqui, é só tentar de novo.`
      : String(ev.dados.mensagem ?? "Algo deu errado. Tente de novo.");
    resposta(false);
  }
});

pagina.no("perguntar:abrir", (d: { ligada: boolean }) => {
  ligada = d.ligada;
  if (!conversa && !texto) {
    if (ligada) dicas();
    else if (entrada.value.trim()) desligada();
    else dicas();
  }
  if (ligada)
    void anexos.ligar().then(() => {
      if (!conversa && !texto && !respondendo) dicas();
    });
  entrada.focus();
  entrada.select();
});

entrada.addEventListener("input", () => {
  if (respondida) {
    respondida = false;
    anexos.esvaziar();
  }
  enviar.disabled = !podeEnviar();
});
form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (entrada.value.trim() === perguntado && cartoes.find((c) => c.pendente)?.enter()) return;
  void perguntar();
});
document.addEventListener("keydown", (e) => {
  const passo = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key] as 1 | -1 | undefined;
  const noFim = entrada.selectionStart === entrada.value.length || e.key === "ArrowDown" || e.key === "ArrowUp";
  if (passo && noFim && cartoes.find((c) => c.pendente)?.seta(passo)) e.preventDefault();
  if (e.key === "Escape") void pagina.acao("fechar-perguntar");
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (conversa) void pagina.continuarNaJanela(conversa);
    else
      void perguntar().then(() => {
        if (conversa) void pagina.continuarNaJanela(conversa);
      });
  }
});
void pagina.info().then((i) => {
  atalho = i.atalho;
  if (!conversa) dicas();
});
