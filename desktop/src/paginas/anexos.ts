// Os arquivos na caixa do atalho (quadro "Perguntar à Alice com arquivos", aprovado em 28/12/2026): o clipe, colar e
// arrastar, com os mesmos avisos da conversa. A fila de envio é a mesma do app (cliente/src/nucleo/arquivos.ts).
import {
  type Anexo,
  coresDaFolha,
  type Escolhido,
  FilaDeAnexos,
  FRASE_NAO_ABRI_PASTA,
  linhaDoAnexo,
  type TipoArquivo,
  tipoPeloNome,
} from "../../../cliente/src/nucleo/arquivos";
import { ErroDaApi } from "../../../cliente/src/nucleo/transporte";
import { esc, ic } from "./icones";

export type PonteAnexos = {
  arquivos(metodo: string, caminho: string, corpo?: unknown): Promise<{ status: number; corpo: unknown }>;
  caminhoSolto(f: File): string;
  /** segura a caixa aberta enquanto a escolha de arquivo do sistema está na frente */
  prender(sim: boolean): void;
  /** mudou o que aparece ou o que dá para enviar */
  mudou(): void;
};
type Pedido = { caminho: string; nome: string; arquivos: number };

export function folhinha(tipo: TipoArquivo, selo: string, t = 30): string {
  const { fundo, letra } = coresDaFolha(tipo, selo);
  return `<svg width="${t}" height="${Math.round((t * 44) / 36)}" viewBox="0 0 36 44" aria-hidden="true"><path d="M4 0h20l12 12v28a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill="${fundo}"/><path d="M24 0l12 12H27a3 3 0 0 1-3-3z" fill="${letra}" opacity=".35"/><text x="18" y="32" text-anchor="middle" font-size="${selo.length > 3 ? 9.6 : 11}" font-weight="700" fill="${letra}">${esc(selo)}</text></svg>`;
}
const PASTA =
  '<svg width="30" height="30" viewBox="0 0 38 38" aria-hidden="true"><path d="M3 11a4 4 0 0 1 4-4h8l4 4h12a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#A9ADFF"/><path d="M3 16h32v13a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#D3D5FB"/></svg>';

async function base64(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export class AnexosDaCaixa {
  private readonly fila: FilaDeAnexos;
  private conversa: Promise<string> | null = null;
  private pedido: Pedido | null = null;
  private recado: string | null = null;
  private readonly entrada: HTMLInputElement;
  /** esta Alice tem arquivos na conversa; sem isso o clipe não aparece */
  ligado = false;

  constructor(
    private readonly raiz: HTMLElement,
    private readonly clipe: HTMLButtonElement,
    private readonly p: PonteAnexos,
  ) {
    const pedir = async <T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> => {
      const r = await p.arquivos(metodo, caminho, corpo);
      const d = (r.corpo ?? {}) as { erro?: string; codigo?: string; detail?: unknown };
      if (r.status >= 400)
        throw new ErroDaApi(d.erro ?? (typeof d.detail === "string" ? d.detail : "Não deu certo."), r.status, d.codigo);
      return r.corpo as T;
    };
    this.pedir = pedir;
    this.fila = new FilaDeAnexos(
      {
        resumoArquivos: () => pedir("GET", "/api/arquivos"),
        comecarEnvio: (conversa, nome, tamanho) => pedir("POST", "/api/arquivos/envios", { conversa, nome, tamanho }),
        mandarPedaco: (id, de, dados) => pedir("PUT", `/api/arquivos/envios/${id}`, { de, dados }),
        verArquivo: (id) => pedir("GET", `/api/arquivos/${id}`),
        descartarEnvio: (id) => pedir("DELETE", `/api/arquivos/envios/${id}`),
        abrirComSenha: (id, senha) => pedir("POST", `/api/arquivos/${id}/senha`, { senha }),
      },
      () => this.garantir(),
    );
    this.fila.ouvir(() => this.desenhar());
    this.entrada = document.createElement("input");
    this.entrada.type = "file";
    this.entrada.multiple = true;
    this.entrada.hidden = true;
    clipe.after(this.entrada);
    clipe.addEventListener("click", () => {
      p.prender(true);
      this.entrada.click();
    });
    this.entrada.addEventListener("cancel", () => p.prender(false));
    this.entrada.addEventListener("change", () => {
      p.prender(false);
      const fs = [...(this.entrada.files ?? [])];
      this.entrada.value = "";
      void this.por(fs);
    });
    document.addEventListener("paste", (e) => {
      const fs = [...(e.clipboardData?.files ?? [])];
      if (!this.ligado || !fs.length || e.clipboardData?.getData("text/plain").trim()) return;
      e.preventDefault();
      void this.por(fs);
    });
    document.addEventListener("dragover", (e) => e.preventDefault());
    document.addEventListener("drop", (e) => {
      e.preventDefault();
      if (this.ligado && e.dataTransfer) void this.soltou(e.dataTransfer);
    });
  }

  private readonly pedir: <T>(metodo: string, caminho: string, corpo?: unknown) => Promise<T>;

  async ligar(): Promise<void> {
    this.ligado = await this.pedir("GET", "/api/arquivos").then(
      () => true,
      () => false,
    );
    this.clipe.hidden = !this.ligado;
  }

  /** Uma conversa nova, criada só quando ele põe o primeiro arquivo. */
  private garantir(): Promise<string> {
    this.conversa ??= this.pedir<{ id: string }>("POST", "/api/conversas").then((c) => c.id);
    this.conversa.catch(() => {
      this.conversa = null;
    });
    return this.conversa;
  }

  get tem(): boolean {
    const q = this.fila.quadro();
    return q.itens.length > 0 || q.pastas.length > 0;
  }
  /** falta preparar, abrir com senha ou responder sobre a pasta */
  get presa(): boolean {
    return !!this.pedido || this.fila.quadro().itens.some((i) => i.estado !== "pronto");
  }
  /** O que vai na pergunta. As fichas ficam na caixa, junto com a pergunta, até a próxima. */
  async anexos(): Promise<{ conversa: string; arquivos: string[]; pastas: string[] } | undefined> {
    if (!this.tem) return undefined;
    const q = this.fila.quadro();
    return {
      conversa: await this.garantir(),
      arquivos: q.itens.flatMap((i) => (i.arquivo ? [i.arquivo.id] : [])),
      pastas: q.pastas.map((x) => x.id),
    };
  }
  /** Já foram: a próxima pergunta começa outra conversa, sem eles. */
  esvaziar(): void {
    this.conversa = null;
    this.recado = null;
    this.fila.levar();
  }

  async por(fs: File[]): Promise<void> {
    if (!fs.length) return;
    this.recado = null;
    const escolhidos: Escolhido[] = fs.map((f) => ({
      nome: /^image\.\w+$/.test(f.name) ? f.name.replace("image", "imagem-colada") : f.name,
      tamanho: f.size,
      ler: (de, quanto) => base64(f.slice(de, de + quanto)),
    }));
    await this.fila.adicionar(escolhidos);
  }

  private async soltou(dt: DataTransfer): Promise<void> {
    const fs: File[] = [];
    let pasta = "";
    for (const i of [...dt.items]) {
      const f = i.kind === "file" ? i.getAsFile() : null;
      if (!f) continue;
      if (i.webkitGetAsEntry?.()?.isDirectory) pasta ||= this.p.caminhoSolto(f);
      else fs.push(f);
    }
    await this.por(fs);
    if (!pasta) return;
    this.recado = null;
    this.fila.limparAvisos();
    try {
      const v = await this.pedir<{
        nome: string;
        arquivos: number;
        ja_pode: string | null;
        alcance: "conversa" | "sempre" | null;
      }>("POST", "/api/no-pc/pastas/olhar", { caminho: pasta, conversa: await this.garantir() });
      if (v.ja_pode)
        this.fila.porPasta({ id: v.ja_pode, nome: v.nome, arquivos: v.arquivos, alcance: v.alcance ?? "conversa" });
      else {
        this.pedido = { caminho: pasta, nome: v.nome, arquivos: v.arquivos };
        this.desenhar();
      }
    } catch (e) {
      this.fila.avisar((e as Error).message);
    }
  }

  private async deixarLer(alcance: "conversa" | "sempre"): Promise<void> {
    const p = this.pedido;
    if (!p) return;
    this.pedido = null;
    try {
      const r = await this.pedir<{ id: string; nome: string }>("POST", "/api/no-pc/pastas", {
        caminho: p.caminho,
        alcance,
        conversa: await this.garantir(),
      });
      this.fila.porPasta({ id: r.id, nome: r.nome, arquivos: p.arquivos, alcance });
    } catch (e) {
      this.fila.avisar((e as Error).message);
    }
  }

  private agoraNao(): void {
    this.pedido = null;
    this.recado = FRASE_NAO_ABRI_PASTA;
    this.desenhar();
  }

  // ---------------------------------------------------------------- desenho

  private desenhar(): void {
    const q = this.fila.quadro();
    const senha = q.itens.find((i) => i.estado === "senha");
    const digitado = this.raiz.querySelector<HTMLInputElement>(".aq-senha input")?.value ?? "";
    const aviso = (t: string, forte?: string) =>
      `<p class="aq-aviso" role="alert">${ic("aviso", 18, 2)}<span>${forte ? `<strong>${esc(forte)}</strong> ` : ""}${esc(t)}</span></p>`;
    const fichas = [
      ...q.itens.map((i) => this.ficha(i)),
      ...q.pastas.map((p) => fichaDaPasta(p.nome, "Pasta, já posso ler", `data-pasta="${esc(p.id)}"`)),
      ...(this.pedido
        ? [
            fichaDaPasta(
              this.pedido.nome,
              `Pasta, ${this.pedido.arquivos.toLocaleString("pt-BR")} ${this.pedido.arquivos === 1 ? "arquivo" : "arquivos"}`,
              "data-pedido",
            ),
          ]
        : []),
    ].join("");
    const embaixo = [
      ...q.avisos.map((a) => aviso(a.texto, a.nome)),
      ...q.itens
        .filter((i) => i.estado === "ruim")
        .map((i) => aviso(i.arquivo?.motivo ?? "Não consegui abrir este arquivo.")),
      senha ? this.senha(senha, digitado) : "",
      this.pedido ? pedidoDaPasta(this.pedido.nome) : "",
      this.recado ? `<p class="aq-recado" role="status">${esc(this.recado)}</p>` : "",
    ].join("");
    this.raiz.innerHTML = `${fichas ? `<div class="aq-fichas">${fichas}</div>` : ""}${embaixo ? `<div class="aq-avisos">${embaixo}</div>` : ""}`;
    this.ligarBotoes(senha);
    this.p.mudou();
  }

  private ficha(i: Anexo): string {
    const { tipo, selo } = i.arquivo ?? tipoPeloNome(i.nome);
    const tom = i.estado === "senha" ? " senha" : i.estado === "ruim" || i.estado === "falhou" ? " ruim" : "";
    const tentar =
      i.estado === "falhou"
        ? `. <button type="button" class="aq-link" data-tentar="${i.chave}">Tentar de novo</button>`
        : "";
    return `<div class="aq-ficha${tom}">${folhinha(tipo ?? "texto", selo)}<span><strong>${esc(i.nome)}</strong><small>${esc(linhaDoAnexo(i, false, 0))}${tentar}</small></span><button type="button" class="aq-x" data-tirar="${i.chave}" aria-label="Tirar ${esc(i.nome)}">${ic("sair", 16, 2.2)}</button></div>`;
  }

  private senha(i: Anexo, digitado: string): string {
    return `<div><div class="aq-senha"><label><span>Senha do PDF</span><input type="password" autocomplete="off" value="${esc(digitado)}"${i.erroSenha ? ' aria-invalid="true"' : ""}>${i.erroSenha ? `<span role="alert">${esc(i.erroSenha)}</span>` : ""}</label><button type="button" class="btn sec" data-senha${i.abrindo ? " disabled" : ""}>Abrir</button></div>${i.erroSenha ? "" : '<p class="aq-explica">Uso só para abrir este arquivo e não guardo. O PDF fica aqui já aberto.</p>'}</div>`;
  }

  private ligarBotoes(senha: Anexo | undefined): void {
    const em = (sel: string, f: (e: HTMLElement) => void) => {
      for (const b of this.raiz.querySelectorAll<HTMLElement>(sel)) b.addEventListener("click", () => f(b));
    };
    em("[data-tirar]", (b) => this.fila.tirar(Number(b.dataset.tirar)));
    em("[data-tentar]", (b) => this.fila.tentar(Number(b.dataset.tentar)));
    em("[data-pasta]", (b) => this.fila.tirarPasta(b.dataset.pasta ?? ""));
    em("[data-pedido]", () => this.agoraNao());
    em("[data-nao]", () => this.agoraNao());
    em("[data-deixar]", () => {
      const v = this.raiz.querySelector<HTMLInputElement>('input[name="alcance"]:checked')?.value;
      void this.deixarLer(v === "sempre" ? "sempre" : "conversa");
    });
    const campo = this.raiz.querySelector<HTMLInputElement>(".aq-senha input");
    if (!senha || !campo) return;
    const abrir = () => campo.value && void this.fila.senha(senha.chave, campo.value);
    em("[data-senha]", abrir);
    campo.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      abrir();
    });
    if (!senha.abrindo) campo.focus();
    if (senha.erroSenha) campo.select();
  }
}

const fichaDaPasta = (nome: string, linha: string, tirar: string) =>
  `<div class="aq-ficha">${PASTA}<span><strong>${esc(nome)}</strong><small>${esc(linha)}</small></span><button type="button" class="aq-x" ${tirar} aria-label="Tirar ${esc(nome)}">${ic("sair", 16, 2.2)}</button></div>`;

const opcao = (valor: string, titulo: string, linha: string, marcada: boolean) =>
  `<label><input type="radio" name="alcance" value="${valor}"${marcada ? " checked" : ""}><span><strong>${titulo}</strong><small>${linha}</small></span></label>`;

const pedidoDaPasta = (nome: string) =>
  `<fieldset class="aq-pedido"><legend>Posso ler a pasta ${esc(nome)}?</legend><p>Abro só o que precisar para o que você pedir. Não mudo, não apago e não copio nada. Para responder, o que eu ler vai para o Claude, como já acontece com o que você escreve.</p>${opcao("conversa", "Só nesta conversa", "Nas outras, eu peço de novo.", true)}${opcao("sempre", "Em qualquer conversa", "Sempre que você pedir algo que esteja nela.", false)}<button type="button" class="btn peq" data-deixar>Deixar ler</button><button type="button" class="btn sec peq" data-nao>Agora não</button></fieldset>`;
