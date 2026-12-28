// O cartão dos lembretes na caixa do atalho (quadro 4 do canvas "Alice: lembretes e Avisos", aprovado em 28/12/2026):
// o mesmo da conversa. Enter faz o botão principal, as setas escolhem a hora, e Mudar abre os campos ali mesmo.
import { esc, ic } from "./icones";

type Item = {
  titulo: string;
  frente: { id: string; nome: string; inicial: string; cor: string } | null;
  repete: boolean;
  negrito: string;
  resto: string;
  quando: string;
  em: string | null;
  linha?: string;
  evento?: string;
  dia?: string;
  antes?: string;
  depois?: string;
  botao_sim?: string;
  botao_nao?: string;
};
export type Cartao = {
  id: string;
  tipo: "lembrete" | "tarefa" | "mudar" | "apagar" | "pedido";
  situacao: string;
  itens: Item[];
  parecido: string | null;
  agenda: boolean;
  agenda_ficou?: "ok" | "falhou";
  partes?: [string, string, string];
  frase?: string;
  desfazer?: boolean;
  lembrete?: string;
  pedido?: { id: string; titulo: string; texto: string };
};
type Mudanca = Record<string, unknown>;
export type Ponte = {
  cartao(id: string, acao: "aceitar" | "recusar" | "desfazer", corpo?: Mudanca): Promise<Cartao>;
  entender(quando: string): Promise<{ texto: string | null; erro: string | null }>;
  frentes(): Promise<{ id: string; nome: string; status: string }[]>;
  avisos(id?: string): void;
  /** mudou de tamanho */
  ajustar(): void;
  /** tudo decidido: a caixa pode fechar daqui a pouco (`false`: ele mexeu de novo, não feche) */
  resolvido(sim: boolean): void;
};

const SELO: Record<Cartao["tipo"], [string, string, string]> = {
  lembrete: ["sino", "Lembrete", ""],
  mudar: ["sino", "Lembrete", ""],
  apagar: ["sino", "Lembrete", ""],
  tarefa: ["relogio", "Tarefa agendada", " tarefa"],
  pedido: ["aprovacoes", "Pedido de aprovação", " pedido"],
};
const NAO_DEU: Record<Cartao["tipo"], string> = {
  lembrete: "Não consegui criar o lembrete agora. O texto continua aqui.",
  tarefa: "Não consegui agendar a tarefa agora. O texto continua aqui.",
  mudar: "Não consegui mudar o lembrete agora. O texto continua aqui.",
  apagar: "Não consegui apagar o lembrete agora. O texto continua aqui.",
  pedido: "",
};
const OUTRA_HORA = "Escolher outra hora";
const PAUSA_MS = 350;

export function fichas(agora: Date): string[] {
  const saida = agora.getHours() < 18 ? ["Hoje às 18h"] : [];
  saida.push("Amanhã às 9h");
  if (agora.getDay() !== 0) saida.push("Segunda às 9h");
  return saida;
}

const botao = (nome: string, rotulo: string, classe = "", extra = "") =>
  `<button type="button" class="btn peq${classe}" data-faz="${nome}"${extra}>${esc(rotulo)}</button>`;

/** Desenha um cartão dentro de `raiz` e cuida dele até o fim. */
export class CartaoNaCaixa {
  private ficha: string | null = null;
  private mudando = false;
  private falhou: (() => Promise<void>) | null = null;
  private ocupado = false;

  constructor(
    private raiz: HTMLElement,
    private c: Cartao,
    private ponte: Ponte,
  ) {
    raiz.className = "cartao";
    raiz.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-faz]");
      if (b) this.fazer(b.dataset.faz ?? "", b.dataset.v);
    });
    // Desmarcou um dos vários: o botão acompanha a conta.
    raiz.addEventListener("change", () => {
      const quais = [...raiz.querySelectorAll<HTMLInputElement>(".c-qual")];
      const b = raiz.querySelector<HTMLButtonElement>('[data-faz="aceitar"]');
      if (!quais.length || !b) return;
      const n = quais.filter((x) => x.checked).length;
      b.textContent = n > 1 ? `Criar os ${n}` : "Criar lembrete";
      b.disabled = !n;
    });
    this.desenhar();
  }

  get pendente(): boolean {
    return !this.c.partes && !["recusado", "apagado", "resolvido"].includes(this.c.situacao);
  }

  /** Enter com a caixa parada: o botão principal, se ele pode ser apertado. */
  enter(): boolean {
    const b = this.raiz.querySelector<HTMLButtonElement>(".btn:not(.sec):not(.texto)");
    if (!this.pendente || !b) return false;
    if (!b.disabled) b.click();
    return true;
  }

  /** As setas andam pelas horas prontas. */
  seta(passo: 1 | -1): boolean {
    const todas = [...this.raiz.querySelectorAll<HTMLElement>(".fichas button")];
    if (!todas.length || this.mudando) return false;
    const atual = todas.findIndex((b) => b.dataset.v === this.ficha);
    const i = atual < 0 ? (passo > 0 ? 0 : todas.length - 1) : (atual + passo + todas.length) % todas.length;
    this.ficha = todas[i].dataset.v ?? null;
    this.desenhar();
    return true;
  }

  private fazer(nome: string, v?: string): void {
    if (this.ocupado) return;
    const { c } = this;
    if (nome === "ficha") {
      this.ficha = v ?? null;
      if (v === OUTRA_HORA) this.mudando = true;
      this.desenhar();
    } else if (nome === "mudar") {
      this.mudando = true;
      this.desenhar();
    } else if (nome === "cancelar") {
      this.mudando = false;
      this.ficha = null;
      this.desenhar();
    } else if (nome === "de-novo") void this.falhou?.();
    else if (nome === "ver") this.ponte.avisos(c.situacao === "feito" ? undefined : c.lembrete);
    else if (nome === "aceitar") void this.agir("aceitar", this.escolhas());
    else if (nome === "so-lembrar") void this.agir("aceitar", { so_lembrar: true });
    else if (nome === "recusar" || nome === "desfazer") void this.agir(nome);
  }

  private escolhas(): Mudanca {
    const m: Mudanca = {};
    const valor = (id: string) => this.raiz.querySelector<HTMLInputElement | HTMLSelectElement>(id)?.value.trim() ?? "";
    if (this.mudando) {
      m.titulo = valor(".c-titulo");
      m.quando = valor(".c-quando");
      m.frente_id = valor(".c-frente") || null;
      return m;
    }
    if (this.c.situacao === "sem_hora" && this.ficha) m.quando = this.ficha;
    const caixas = [...this.raiz.querySelectorAll<HTMLInputElement>(".c-qual")];
    if (caixas.length) m.quais = caixas.flatMap((x, i) => (x.checked ? [i] : []));
    if (this.raiz.querySelector<HTMLInputElement>(".c-agenda")?.checked) m.na_agenda = true;
    return m;
  }

  private async agir(acao: "aceitar" | "recusar" | "desfazer", corpo: Mudanca = {}): Promise<void> {
    this.ocupado = true;
    this.ponte.resolvido(false);
    try {
      this.c = await this.ponte.cartao(this.c.id, acao, corpo);
      this.falhou = null;
      this.mudando = false;
      this.ficha = null;
    } catch {
      this.falhou = () => this.agir(acao, corpo);
    }
    this.ocupado = false;
    this.desenhar();
    if (!this.falhou && !this.pendente && this.c.agenda_ficou !== "falhou") this.ponte.resolvido(true);
  }

  private desenhar(): void {
    const { c } = this;
    if (this.falhou)
      this.raiz.innerHTML = `<p class="falha" role="alert">${ic("aviso", 18, 2)}<span>${esc(NAO_DEU[c.tipo])}</span></p><div class="acoes">${botao("de-novo", "Tentar de novo")}</div>`;
    else if (!this.pendente || c.partes) this.raiz.innerHTML = this.linha();
    else this.raiz.innerHTML = this.selo() + (this.mudando ? this.campos() : this.corpo());
    if (this.mudando && !this.falhou) this.ligarCampos();
    this.ponte.ajustar();
  }

  private selo(): string {
    const [icone, nome, classe] = SELO[this.c.tipo];
    const n = this.c.itens.length;
    return `<span class="selo${classe}">${ic(icone, 15, 2)}${n > 1 ? `${n} lembretes` : nome}</span>`;
  }

  private linha(): string {
    const { c } = this;
    const ok = ["criado", "agendado", "mudado", "feito"].includes(c.situacao);
    const texto = c.partes
      ? `${esc(c.partes[0])}<strong>${esc(c.partes[1])}</strong>${esc(c.partes[2].replace(/: .*$/s, "."))}` // o título está logo acima, no pedido dele
      : esc(c.frase ?? "");
    const agenda =
      c.agenda_ficou === "ok"
        ? " Também marquei na Google Agenda."
        : c.agenda_ficou === "falhou"
          ? " Não consegui marcar na Google Agenda. O lembrete continua valendo."
          : "";
    const desfaz = ["criado", "agendado", "mudado"].includes(c.situacao) || c.desfazer;
    return `<div class="linha-cartao${ok ? " ok" : ""}">${ic(ok ? "aprovacoes" : "sair", 20, 2.2)}<span role="status">${texto}${agenda}</span>${
      desfaz ? `<button type="button" class="link" data-faz="desfazer">Desfazer</button>` : ""
    }</div>`;
  }

  private quando(i: Item): string {
    return `<p class="quando">${ic(i.repete ? "repete" : "relogio", 18, 1.9)}<span>${i.evento ? `${esc(i.evento)} ` : ""}<strong>${esc(i.negrito)}</strong>${i.resto ? ` ${esc(i.resto)}` : ""}</span></p>`;
  }

  private corpo(): string {
    const { c } = this;
    const i = c.itens[0];
    const agoraNao = botao("recusar", "Agora não", " texto");
    const enter = `<span class="cria"><kbd>Enter</kbd> cria</span>`;
    if (c.tipo === "pedido")
      return `<h2>${esc(c.pedido?.titulo ?? "")}</h2><p class="pe">Vai sair em seu nome, então espera o seu sim. Sem ele, nada é enviado.</p>`;
    const titulo = `<h2>${esc(i.titulo)}</h2>`;
    if (c.itens.length > 1)
      return `<ul class="varios">${c.itens
        .map(
          (x) =>
            `<li><label><input type="checkbox" class="c-qual" checked><span>${esc(x.titulo)}<small>${esc(x.linha ?? "")}${x.frente ? ` · frente ${esc(x.frente.nome)}` : ""}</small></span></label></li>`,
        )
        .join("")}</ul><div class="acoes">${botao("aceitar", `Criar os ${c.itens.length}`)}${agoraNao}${enter}</div>`;
    if (c.situacao === "sem_hora") {
      const fs = [...fichas(new Date()), OUTRA_HORA]
        .map(
          (t) =>
            `<button type="button" data-faz="ficha" data-v="${esc(t)}" aria-pressed="${t === this.ficha}">${esc(t)}</button>`,
        )
        .join("");
      const falta = !this.ficha || this.ficha === OUTRA_HORA ? " disabled" : "";
      return `${titulo}<p class="pergunta">Quando eu te lembro?</p><div class="fichas">${fs}</div><div class="acoes">${botao("aceitar", "Criar lembrete", "", falta)}</div>`;
    }
    if (c.situacao === "igual")
      return `${titulo}<p class="quando">${ic("info", 18, 1.9)}<span>Você já tem um lembrete parecido: <strong>${esc(c.parecido ?? "")}</strong></span></p><div class="acoes">${botao("recusar", "Ficar com o que já tenho")}${botao("aceitar", "Criar mais um", " sec")}</div>`;
    if (c.situacao === "passou")
      return `${titulo}<p class="quando">${ic("relogio", 18, 1.9)}<span>${esc(i.resto)} <strong>${esc(i.negrito)}</strong></span></p><div class="acoes">${botao("aceitar", "Criar para amanhã")}${botao("mudar", "Mudar", " sec")}${enter}</div>`;
    if (c.situacao === "antigo")
      return `${titulo}<p class="quando">${ic("relogio", 18, 1.9)}<span>${esc(c.frase ?? "")}</span></p>${c.tipo === "mudar" ? "" : `<div class="acoes">${botao("mudar", OUTRA_HORA, " sec")}</div>`}`;
    if (c.tipo === "mudar")
      return `${titulo}<p class="quando">${ic("relogio", 18, 1.9)}<span>${i.dia ? `${esc(i.dia)}, ` : ""}<s>${esc(i.antes ?? "")}</s> <strong>${esc(i.depois ?? "")}</strong></span></p><div class="acoes">${botao("aceitar", i.botao_sim ?? "Mudar")}${botao("recusar", i.botao_nao ?? "Manter", " sec")}</div>`;
    if (c.tipo === "apagar")
      return `${titulo}<p class="quando">${ic("relogio", 18, 1.9)}<span>${esc(i.linha ?? "")}</span></p><div class="acoes">${botao("aceitar", "Apagar lembrete", " perigo")}${botao("recusar", "Manter", " sec")}</div>`;
    const frente = i.frente ? `<p class="frente">Frente ${esc(i.frente.nome)}</p>` : "";
    if (c.tipo === "tarefa")
      return `${titulo}${this.quando(i)}${frente}<p class="pe">Na hora, eu leio o que precisar e deixo um relatório na frente. Não mando mensagem nem gasto nada.</p><div class="acoes">${botao("aceitar", "Agendar tarefa")}${botao("so-lembrar", "Só me lembrar", " sec")}</div>`;
    const agenda = c.agenda
      ? `<label class="na-agenda"><input type="checkbox" class="c-agenda">Marcar também na Google Agenda</label>`
      : "";
    return `${titulo}${this.quando(i)}${frente}${agenda}<div class="acoes">${botao("aceitar", "Criar lembrete")}${botao("mudar", "Mudar", " sec")}${enter}</div>`;
  }

  private campos(): string {
    const i = this.c.itens[0];
    const quando = ["antigo", "sem_hora"].includes(this.c.situacao) ? "" : i.quando;
    const criar = this.c.tipo === "tarefa" ? "Agendar tarefa" : "Criar lembrete";
    return `<div class="campos"><label>O que lembrar<input class="c-titulo" autocomplete="off" maxlength="200" value="${esc(i.titulo)}"></label><label>Quando<input class="c-quando" autocomplete="off" maxlength="200" value="${esc(quando)}"></label><p class="leitura" aria-live="polite"></p><label>Frente<select class="c-frente"><option value="">Sem frente</option></select></label></div><div class="acoes">${botao("aceitar", criar, "", " disabled")}${botao("cancelar", "Cancelar", " texto")}</div>`;
  }

  private ligarCampos(): void {
    const um = <T extends Element>(s: string) => this.raiz.querySelector<T>(s) as T;
    const titulo = um<HTMLInputElement>(".c-titulo");
    const quando = um<HTMLInputElement>(".c-quando");
    const leitura = um<HTMLElement>(".leitura");
    const criar = um<HTMLButtonElement>('[data-faz="aceitar"]');
    const frente = um<HTMLSelectElement>(".c-frente");
    let entendido = false;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const conferir = () => {
      criar.disabled = !entendido || !titulo.value.trim();
    };
    const ler = async () => {
      const q = quando.value.trim();
      const r = q ? await this.ponte.entender(q).catch(() => null) : null;
      if (quando.value.trim() !== q || !quando.isConnected) return;
      entendido = !!r?.texto;
      leitura.className = r?.erro ? "leitura ruim" : "leitura";
      leitura.innerHTML = r?.texto
        ? `${ic("aprovacoes", 16, 2.2)}<span>${esc(r.texto)}</span>`
        : r?.erro
          ? `${ic("aviso", 16, 2)}<span>${esc(r.erro)}</span>`
          : "";
      conferir();
      this.ponte.ajustar();
    };
    quando.addEventListener("input", () => {
      entendido = false;
      conferir();
      clearTimeout(relogio);
      relogio = setTimeout(ler, PAUSA_MS);
    });
    titulo.addEventListener("input", conferir);
    for (const campo of [titulo, quando])
      campo.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        this.enter();
      });
    void this.ponte
      .frentes()
      .then((fs) => {
        const atual = this.c.itens[0].frente?.id;
        for (const f of fs.filter((x) => x.status === "ativa" || x.id === atual))
          frente.add(new Option(f.nome, f.id, false, f.id === atual));
      })
      .catch(() => {});
    void ler();
    quando.focus();
  }
}
