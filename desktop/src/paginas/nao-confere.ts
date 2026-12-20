// "Telas que não conferem" (aprovada em 19/12/2026), com o que Ver detalhes abre e o caso sem nenhuma versão
// conferida (quadros aprovados em 20/12/2026).

import { oQueNaoBateu } from "./frases";
import { ic } from "./icones";
import { type DetalhesNaoConfere, pagina } from "./pagina";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const semTelas = location.hash === "#sem-telas";

$("faixa").insertAdjacentHTML("afterbegin", ic("escudo", 22, 2));

function quando(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

function linhas(d: DetalhesNaoConfere): [string, string, boolean][] {
  const out: [string, string, boolean][] = [["O que não bateu", oQueNaoBateu(d.motivo), false]];
  const comArquivo = !/assinatura/.test(d.motivo);
  if (comArquivo && d.arquivo) out.push(["Arquivo", d.arquivo, true]);
  if (d.esperado) out.push(["SHA-256 esperado", d.esperado, true]);
  if (d.recebido) out.push(["SHA-256 recebido", d.recebido, true]);
  if (d.versao) out.push(["Versão que veio", d.commit ? `${d.versao}, commit ${d.commit}` : d.versao, false]);
  if (d.aberta)
    out.push(["Versão aberta agora", `${d.aberta.versao}, conferida em ${quando(d.aberta.conferidasEm)}`, false]);
  return out;
}

let detalhes: DetalhesNaoConfere | null = null;
const det = $<HTMLDivElement>("det");
const botaoDet = $<HTMLButtonElement>("detalhes");
const copiar = $<HTMLButtonElement>("copiar");
copiar.insertAdjacentHTML("afterbegin", ic("copiar", 18, 2));

function desenharDetalhes(): void {
  det.replaceChildren();
  for (const [rotulo, valor, mono] of detalhes ? linhas(detalhes) : [["O que não bateu", "Não sei", false] as const]) {
    const l = document.createElement("div");
    l.className = "linha-det";
    const r = document.createElement("span");
    r.className = "rot";
    r.textContent = rotulo;
    const v = document.createElement("span");
    v.className = mono ? "val mono" : "val";
    v.textContent = valor;
    l.append(r, v);
    det.append(l);
  }
}

botaoDet.addEventListener("click", () => {
  const abrir = det.hidden;
  if (abrir) desenharDetalhes();
  det.hidden = !abrir;
  copiar.hidden = !abrir;
  botaoDet.textContent = abrir ? "Esconder detalhes" : "Ver detalhes";
  botaoDet.setAttribute("aria-expanded", String(abrir));
  $("nota").textContent = abrir
    ? "Copiar detalhes copia estas linhas para você colar numa issue do GitHub ou comparar com o release publicado."
    : semTelas
      ? "O app também tenta de novo sozinho a cada hora. Ver detalhes mostra o mesmo quadro de detalhes, com o motivo de cada versão recusada."
      : "Detalhes mostra o arquivo que não bateu, o hash esperado e o recebido, para conferir no GitHub.";
});

copiar.addEventListener("click", () => {
  const texto = (detalhes ? linhas(detalhes) : []).map(([r, v]) => `${r}: ${v}`).join("\n");
  void pagina.copiar(texto);
});

void pagina.naoConfere().then((d) => {
  detalhes = d;
});

const continuar = $<HTMLButtonElement>("continuar");
if (semTelas) {
  $("nc-titulo").textContent = "Nenhuma versão das telas confere neste PC";
  $("texto").textContent =
    "Não achei neste PC nenhuma versão das telas com a assinatura da Alice, nem uma anterior para abrir no lugar. Por segurança, a janela fica fechada até chegar uma versão que confira.";
  $("texto2").textContent =
    "A Alice continua ligada: o celular, a bandeja, o atalho e os avisos funcionam normalmente.";
  $("nota").textContent =
    "O app também tenta de novo sozinho a cada hora. Ver detalhes mostra o mesmo quadro de detalhes, com o motivo de cada versão recusada.";
  continuar.innerHTML = `${ic("baixar", 18, 2)}Baixar as telas de novo`;
  continuar.addEventListener("click", async () => {
    continuar.disabled = true;
    const r = await pagina.baixarTelas().catch(() => ({ ok: false, proxima: undefined }));
    continuar.disabled = false;
    if (r.ok) return;
    const falhou = $<HTMLDivElement>("falhou");
    const hora = r.proxima
      ? new Date(r.proxima).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
      : "";
    falhou.innerHTML = `${ic("aviso", 16, 2)}<span></span>`;
    (falhou.querySelector("span") as HTMLSpanElement).textContent =
      `Baixei de novo e a versão ainda não confere.${hora ? ` Vou tentar outra vez às ${hora}.` : ""}`;
    falhou.hidden = false;
    void pagina.naoConfere().then((d) => {
      detalhes = d;
    });
  });
} else {
  continuar.addEventListener("click", () => void pagina.continuarConferida());
}
