// A caixa do atalho (tela "Perguntar à Alice", aprovada em 19/12/2026): pergunta rápida, resposta curta; para
// seguir conversando, leva para a janela. Esc ou clicar fora fecha sem perder o que foi digitado.
import { type Cartao, CartaoNaCaixa } from "./cartao";
import { esc, ic, onda } from "./icones";
import { pagina } from "./pagina";

const caixa = document.getElementById("caixa") as HTMLDivElement;
const form = document.getElementById("form") as HTMLFormElement;
const entrada = document.getElementById("pergunta") as HTMLInputElement;
const enviar = document.getElementById("enviar") as HTMLButtonElement;
const corpo = document.getElementById("corpo") as HTMLDivElement;
document.getElementById("logo")?.insertAdjacentHTML("afterbegin", onda("#3438D1"));
enviar.innerHTML = ic("enviar", 18, 2);

let ligada = true;
let conversa: string | null = null;
let texto = "";
let trilha: string[] = [];
let atalho = ["Ctrl"];
/** O que ela propôs criar nesta resposta, e o pedido que gerou: Enter de novo, sem mudar o texto, cria. */
let cartoes: CartaoNaCaixa[] = [];
let propostos: Cartao[] = [];
let perguntado = "";
let fechando: ReturnType<typeof setTimeout> | undefined;
/** Depois de criar, a caixa fecha sozinha; com um erro na tela, não. */
const FECHA_MS = 4000;
/** O cartão já diz tudo. Uma resposta maior que isto fala de outra coisa também, e fica em cima dele. */
const FALA_CURTA = 160;

function ajustar(): void {
  void pagina.tamanho(caixa.getBoundingClientRect().height + 40);
}

function dicas(): void {
  const k = (t: string) => `<kbd>${esc(t)}</kbd>`;
  corpo.innerHTML = `<div class="dicas"><span>${k("Enter")} envia</span><span>${k("Esc")} fecha</span><span>${k(atalho[0] ?? "Ctrl")} ${k("Enter")} continua na janela</span></div>`;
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

function resposta(final: boolean): void {
  const linhas = trilha
    .map((t) => `<p class="trilha">${ic(/agenda/i.test(t) ? "agenda" : "aprovacoes", 15, 2)}<span>${esc(t)}</span></p>`)
    .join("");
  const limpo = texto.replace(/\[\[([^\]]*)\]\]/g, "$1");
  corpo.innerHTML = `<div class="resposta">${linhas}<p class="texto">${esc(limpo)}</p>${
    final && conversa
      ? `<div class="acoes"><button type="button" class="btn sec peq" id="continuar">Continuar na janela</button><span>Fica salva como conversa nova.</span></div>`
      : ""
  }</div>`;
  document
    .getElementById("continuar")
    ?.addEventListener("click", () => conversa && void pagina.continuarNaJanela(conversa));
  ajustar();
}

async function perguntar(): Promise<void> {
  const q = entrada.value.trim();
  if (!q) return;
  if (!ligada) return desligada();
  texto = "";
  trilha = [];
  conversa = null;
  cartoes = [];
  propostos = [];
  perguntado = q;
  clearTimeout(fechando);
  vivo("Pensando");
  try {
    conversa = await pagina.perguntar(q);
    if (propostos.length) mostrarCartoes();
    else resposta(true);
  } catch {
    corpo.innerHTML = `<div class="desligada"><span>Não consegui enviar.</span></div>`;
    ajustar();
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
  } else if (ev.evento === "erro") {
    texto = String(ev.dados.mensagem ?? "Algo deu errado. Tente de novo.");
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
  entrada.focus();
  entrada.select();
});

entrada.addEventListener("input", () => {
  enviar.disabled = !entrada.value.trim();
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
