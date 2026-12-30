// A primeira instalação (canvas "Alice: primeira instalação revisada" e "Alice: peças instaláveis"). O app não
// instala nada por conta própria: roda o instalador da Alice (instalar/instalar.sh ou .ps1, o mesmo do terminal),
// depois pede ao núcleo o resto (alice claude, alice nome, e a porta de controle para medir e instalar as peças).
// A página (src/paginas/instalar.ts) só desenha o estado que sai daqui.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, renameSync, statfsSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { comandoAlice, type Sistema } from "./caminhos";
import type { EstadoAlice, Memoria, Supervisor } from "./supervisor";

export type Erro = { motivo: string; detalhes: [string, string][] };
export type Fase = "esperando" | "trabalhando" | "pronto" | "erro";

export type EstadoBase = { fase: Fase; etapa: number; total: number; texto: string; erro: Erro | null };
export type EstadoClaude = {
  fase: "esperando" | "conferindo" | "falta" | "instalando" | "pronto" | "erro";
  origem: "alice" | "pc" | "configurado" | null;
  versao: string | null;
  entrou: boolean;
  erro: Erro | null;
};
export type EstadoLogin = {
  fase: "parado" | "esperando" | "testando" | "pronto" | "erro";
  url: string | null;
  erro: Erro | null;
};
export type Existente = { pasta: string; pastaCurta: string; nome: string; relay: string | null; ligada: boolean };

export type EstadoInstalacao = {
  existente: Existente | null;
  nomeSugerido: string;
  sistema: Sistema;
  base: EstadoBase;
  claude: EstadoClaude;
  login: EstadoLogin;
  discoLivre: number | null;
  /** Ajustes > Memória pela porta de controle: a medição deste PC e as peças (download e progresso). */
  memoria: Memoria | null;
  medindo: boolean;
  /** Passo Ligando: as partes da Alice como o supervisor conta. */
  ligar: EstadoAlice | null;
};

// --- o que dá para testar sem rodar nada --------------------------------------------------------------------

/** O primeiro nome do campo de nome completo (GECOS no Linux, "Nome completo" no Mac e no Windows), se houver. */
export function primeiroNome(completo: string | null | undefined): string {
  const nome = (completo ?? "").split(",")[0].trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'-]{0,39}$/u.test(nome) ? nome : "";
}

/** Do /etc/passwd, a linha do usuário: login:x:uid:gid:GECOS:casa:shell. */
export function nomeDoPasswd(passwd: string, login: string): string {
  const linha = passwd.split("\n").find((l) => l.startsWith(`${login}:`));
  const completo = (linha?.split(":")[4] ?? "").split(",")[0].trim();
  return completo === login ? "" : primeiroNome(completo); // "root" no campo de nome do root não é um nome
}

const ETAPAS: [RegExp, string][] = [
  [/^\s*uv /, "Preparando o instalador"],
  [/^\s*Python /, "Instalando o Python"],
  [/^\s*núcleo:/, "Instalando a Alice"],
  [/^\s*Node:/, "Instalando o Node"],
];

/** "  Python 3.13: instalando" → etapa 2 de 4, "Instalando o Python". */
export function etapaDaLinha(linha: string): { etapa: number; texto: string } | null {
  const i = ETAPAS.findIndex(([re]) => re.test(linha));
  return i < 0 ? null : { etapa: i + 1, texto: ETAPAS[i][1] };
}

/** O motivo em português, de quem falhou: a linha "Erro: ..." do instalador ou a última que ele escreveu. */
export function motivoDoErro(saida: string): string {
  const linhas = saida
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const erro = linhas.reverse().find((l) => /^Erro:/i.test(l)) ?? linhas[0] ?? "";
  const texto = erro.replace(/^Erro:\s*/i, "");
  if (/could not resolve|resolve host|getaddrinfo|network|ENOTFOUND|ECONNRESET|timed? ?out|conex/i.test(texto))
    return "O download parou: sem internet. Confira a conexão e tente de novo.";
  if (/no space|ENOSPC|espaço/i.test(texto)) return "Falta espaço no disco. Libere espaço e tente de novo.";
  if (/hash|não confere/i.test(texto))
    return "O arquivo baixado não bateu com o hash fixo e foi apagado. Tente de novo.";
  return texto
    ? `${texto.charAt(0).toUpperCase()}${texto.slice(1)}${/[.!?]$/.test(texto) ? "" : "."}`
    : "O instalador parou sem dizer por quê.";
}

/** Para copiar e mandar a quem ajuda: sem o nome da pessoa nos caminhos e sem nada que pareça chave. */
export function semSegredos(texto: string, casa: string): string {
  let t = texto;
  if (casa) t = t.split(casa).join("~");
  return t.replace(/(sk-[\w-]{8,}|AIza[\w-]{20,}|[A-Za-z0-9_-]{40,})/g, "(escondido)");
}

export function lerExistente(base: string, sistema: Sistema = process.platform as Sistema): Existente | null {
  if (!existsSync(comandoAlice(base, sistema))) return null;
  const json = (arq: string): Record<string, unknown> => {
    try {
      return JSON.parse(readFileSync(join(base, arq), "utf8")) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const nome = typeof json("voce.json").nome === "string" ? String(json("voce.json").nome) : "";
  const relay =
    typeof json(join("no", "no.json")).relay === "string" ? String(json(join("no", "no.json")).relay) : null;
  const casa = userInfo().homedir;
  const pastaCurta = casa && base.startsWith(casa) ? `~${base.slice(casa.length)}` : base;
  return { pasta: base, pastaCurta, nome, relay, ligada: false };
}

/** "Instalar outra do zero": a que existe muda de nome ao lado (~/.alice-antes-2026-12-21-1530) e nada é apagado. */
export function guardarExistente(base: string, agora = new Date()): string {
  const d = agora;
  const p = (n: number) => String(n).padStart(2, "0");
  let destino = `${base}-antes-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  for (let i = 2; existsSync(destino); i++) destino = `${destino.replace(/-\d+$/, "")}-${i}`;
  renameSync(base, destino);
  return destino;
}

// --- o que roda ---------------------------------------------------------------------------------------------

export async function nomeSugerido(sistema: Sistema = process.platform as Sistema): Promise<string> {
  const login = userInfo().username;
  const saida = (cmd: string, args: string[]) =>
    new Promise<string>((ok) =>
      execFile(cmd, args, { timeout: 5000, windowsHide: true }, (_e, out) => ok(String(out ?? ""))),
    );
  try {
    if (sistema === "linux") return nomeDoPasswd(readFileSync("/etc/passwd", "utf8"), login);
    if (sistema === "darwin") return primeiroNome(await saida("id", ["-F"]));
    return primeiroNome(
      await saida("powershell.exe", [
        "-NoProfile",
        "-Command",
        "(Get-CimInstance Win32_UserAccount -Filter \"Name='$env:USERNAME'\" | Select-Object -First 1).FullName",
      ]),
    );
  } catch {
    return "";
  }
}

export function discoLivre(pasta: string): number | null {
  try {
    const s = statfsSync(existsSync(pasta) ? pasta : join(pasta, ".."));
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

type Rodar = typeof spawn;

export class Instalacao {
  estado: EstadoInstalacao;
  private login: ChildProcess | null = null;

  constructor(
    readonly base: string,
    readonly pastaInstalador: string,
    private readonly avisar: (e: EstadoInstalacao) => void,
    private readonly sup: Pick<
      Supervisor,
      "garantir" | "memoria" | "memoriaMedir" | "memoriaBusca" | "memoriaGrafo" | "instalarPeca" | "ligar" | "estado"
    >,
    private readonly rodar: Rodar = spawn,
    readonly sistema: Sistema = process.platform as Sistema,
  ) {
    this.estado = {
      existente: lerExistente(base, sistema),
      nomeSugerido: "",
      sistema,
      base: { fase: "esperando", etapa: 0, total: ETAPAS.length, texto: "", erro: null },
      claude: { fase: "esperando", origem: null, versao: null, entrou: false, erro: null },
      login: { fase: "parado", url: null, erro: null },
      discoLivre: discoLivre(base),
      memoria: null,
      medindo: false,
      ligar: null,
    };
  }

  /** Começar (passo 1): guarda a Alice que já existe se for do zero, instala a base, grava o nome e confere. */
  async comecar(nome: string, modo: "nova" | "existente" | "do-zero"): Promise<void> {
    if (modo === "do-zero" && this.estado.existente) {
      guardarExistente(this.base);
      this.mudar({ existente: null });
    }
    this.nome = nome;
    await this.seguir();
  }

  private nome = "";

  sugerirNome(nome: string): void {
    this.mudar({ nomeSugerido: nome });
  }

  /** "Agora: ligada pelo terminal": a alice-api responde na porta de sempre, sem o supervisor do app. */
  async verSeLigada(url = "http://127.0.0.1:8766/api/saude"): Promise<void> {
    const e = this.estado.existente;
    if (!e) return;
    try {
      await fetch(url, { signal: AbortSignal.timeout(1500) });
      this.mudar({ existente: { ...e, ligada: true } });
    } catch {}
  }

  /** Do começo do passo 2 em diante; Tentar de novo na base volta aqui. */
  async seguir(): Promise<void> {
    if (!(await this.instalarBase())) return;
    if (this.nome) await this.gravarNome(this.nome);
    await this.sup.garantir({ ligar: false });
    await Promise.all([this.conferirClaude(), this.medir()]);
  }

  /** Mede este PC (placa de vídeo, processador e memória) para mostrar os jeitos da busca que rodam bem nele. */
  async medir(): Promise<void> {
    this.mudar({ medindo: true });
    try {
      let m = await this.sup.memoriaMedir(false);
      for (let i = 0; i < 60 && (m.busca.medindo || !m.busca.medicao); i++) {
        await new Promise((ok) => setTimeout(ok, 1000));
        m = await this.sup.memoria();
      }
      this.mudar({ memoria: m, medindo: false, discoLivre: discoLivre(this.base) });
    } catch {
      this.mudar({ medindo: false });
    }
  }

  async atualizarMemoria(): Promise<void> {
    try {
      this.mudar({ memoria: await this.sup.memoria() });
    } catch {}
  }

  /** Instalar e continuar: o jeito da busca, o grafo ligado ou não, e as peças que faltam baixando. */
  async escolher(busca: "pc" | "voyage" | "palavras", modelos: "lite" | "padrao" | undefined, grafo: boolean) {
    await this.sup.garantir({ ligar: false });
    await this.sup.memoriaBusca(busca, modelos, busca === "voyage");
    let m = await this.sup.memoriaGrafo({ ligado: grafo });
    const pecas = [busca === "pc" ? m.busca.peca : null, grafo ? m.grafo.peca : null];
    let falha: unknown = null;
    for (const p of pecas) {
      if (!p || p.instalada || p.trabalhando) continue;
      try {
        m = await this.sup.instalarPeca(p.id);
      } catch (e) {
        falha ??= e; // uma peça que não começa não segura a outra
      }
    }
    if (falha) m = await this.sup.memoria();
    this.mudar({ memoria: m });
    if (falha) throw falha;
  }

  /** Passo Ligando: liga a Alice e acompanha cada parte. */
  async ligarAlice(): Promise<void> {
    await this.sup.garantir({ ligar: false });
    this.mudar({ ligar: await this.sup.ligar("instalacao") });
  }

  async acompanhar(): Promise<void> {
    if (this.estado.ligar) {
      try {
        this.mudar({ ligar: await this.sup.estado() });
      } catch {}
    }
    const m = this.estado.memoria;
    if (m && [m.busca.peca, m.grafo.peca].some((p) => p?.trabalhando)) await this.atualizarMemoria();
  }

  private mudar(parte: Partial<EstadoInstalacao>): void {
    this.estado = { ...this.estado, ...parte };
    this.avisar(this.estado);
  }

  private env(): NodeJS.ProcessEnv {
    return { ...process.env, ALICE_HOME: this.base };
  }

  /** Roda e junta a saída; avisa linha a linha. */
  private executar(
    cmd: string,
    args: string[],
    linha?: (l: string) => void,
  ): Promise<{ codigo: number; saida: string }> {
    return new Promise((ok) => {
      let saida = "";
      let resto = "";
      const filho = this.rodar(cmd, args, { env: this.env(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      const ler = (b: Buffer) => {
        const t = b.toString("utf8");
        saida += t;
        resto += t;
        const partes = resto.split(/\r?\n/);
        resto = partes.pop() ?? "";
        for (const p of partes) linha?.(p);
      };
      filho.stdout?.on("data", ler);
      filho.stderr?.on("data", ler);
      filho.on("error", (e) => ok({ codigo: -1, saida: `${saida}\nErro: ${e.message}` }));
      filho.on("close", (codigo) => {
        if (resto) linha?.(resto);
        ok({ codigo: codigo ?? -1, saida });
      });
    });
  }

  /** Começo do passo 2: a base (uv, Python, núcleo e Node) entra na pasta da Alice, se ainda não está lá. */
  async instalarBase(fonte?: string): Promise<boolean> {
    if (existsSync(comandoAlice(this.base, this.sistema))) {
      this.mudar({ base: { ...this.estado.base, fase: "pronto", etapa: ETAPAS.length, texto: "", erro: null } });
      return true;
    }
    this.mudar({ base: { fase: "trabalhando", etapa: 1, total: ETAPAS.length, texto: ETAPAS[0][1], erro: null } });
    const [cmd, args] =
      this.sistema === "win32"
        ? [
            "powershell.exe",
            [
              "-NoProfile",
              "-ExecutionPolicy",
              "Bypass",
              "-File",
              join(this.pastaInstalador, "instalar.ps1"),
              ...(fonte ? [fonte] : []),
            ],
          ]
        : ["/bin/sh", [join(this.pastaInstalador, "instalar.sh"), ...(fonte ? [fonte] : [])]];
    const r = await this.executar(cmd, args as string[], (l) => {
      const e = etapaDaLinha(l);
      if (e) this.mudar({ base: { ...this.estado.base, etapa: e.etapa, texto: e.texto } });
    });
    if (r.codigo === 0 && existsSync(comandoAlice(this.base, this.sistema))) {
      this.mudar({ base: { ...this.estado.base, fase: "pronto", etapa: ETAPAS.length, texto: "", erro: null } });
      return true;
    }
    const casa = userInfo().homedir;
    this.mudar({
      base: {
        ...this.estado.base,
        fase: "erro",
        erro: {
          motivo: motivoDoErro(r.saida),
          detalhes: [
            ["O que instalava", `Base da Alice: ${this.estado.base.texto.toLowerCase() || "começo"}`],
            ["O que houve", semSegredos(r.saida.trim().split(/\r?\n/).slice(-6).join("\n"), casa)],
          ],
        },
      },
    });
    return false;
  }

  private alice(args: string[], linha?: (l: string) => void) {
    return this.executar(comandoAlice(this.base, this.sistema), args, linha);
  }

  async gravarNome(nome: string): Promise<boolean> {
    return (await this.alice(["nome", nome])).codigo === 0;
  }

  async conferirClaude(): Promise<void> {
    this.mudar({ claude: { ...this.estado.claude, fase: "conferindo", erro: null } });
    const r = await this.alice(["claude"]);
    try {
      const s = JSON.parse(r.saida.trim().split("\n").pop() ?? "{}") as {
        caminho: string | null;
        origem: EstadoClaude["origem"];
        versao: string | null;
        entrou: boolean;
      };
      this.mudar({
        claude: {
          fase: s.caminho ? "pronto" : "falta",
          origem: s.origem,
          versao: s.versao,
          entrou: s.entrou,
          erro: null,
        },
      });
    } catch {
      this.mudar({ claude: { ...this.estado.claude, fase: "falta" } });
    }
  }

  async instalarClaude(): Promise<void> {
    this.mudar({ claude: { ...this.estado.claude, fase: "instalando", erro: null } });
    const r = await this.alice(["claude", "instalar"]);
    if (r.codigo === 0) return this.conferirClaude();
    this.mudar({
      claude: {
        ...this.estado.claude,
        fase: "erro",
        erro: {
          motivo: motivoDoErro(r.saida.replace(/^Não deu:\s*/m, "Erro: ")),
          detalhes: [
            ["O que instalava", "Claude no terminal, pelo Node da Alice"],
            ["O que houve", semSegredos(r.saida.trim(), userInfo().homedir)],
          ],
        },
      },
    });
  }

  /** Entrar no Claude: o login do próprio Claude Code, que abre o navegador e às vezes pede um código colado. */
  async entrarNoClaude(abrir: (url: string) => void): Promise<void> {
    this.cancelarLogin();
    const r = await this.alice(["claude"]);
    let exe = "";
    try {
      exe = (JSON.parse(r.saida.trim().split("\n").pop() ?? "{}") as { caminho?: string }).caminho ?? "";
    } catch {}
    if (!exe) return this.erroLogin("Não achei o Claude neste PC. Volte ao passo Este computador e instale.");
    this.mudar({ login: { fase: "esperando", url: null, erro: null } });
    const filho = this.rodar(exe, ["auth", "login", "--claudeai"], {
      env: this.env(),
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.login = filho;
    let saida = "";
    const ler = (b: Buffer) => {
      saida += b.toString("utf8");
      const url = /https:\/\/(?:claude\.ai|console\.anthropic\.com)\/\S+/.exec(saida)?.[0];
      if (url && url !== this.estado.login.url) {
        this.mudar({ login: { ...this.estado.login, url } });
        abrir(url);
      }
    };
    filho.stdout?.on("data", ler);
    filho.stderr?.on("data", ler);
    const limite = setTimeout(() => {
      if (this.login === filho) {
        this.cancelarLogin();
        this.erroLogin("O login não terminou: passaram 10 minutos sem resposta do navegador.", saida);
      }
    }, 10 * 60_000);
    filho.on("close", async (codigo) => {
      clearTimeout(limite);
      if (this.login !== filho) return;
      this.login = null;
      if (codigo !== 0) return this.erroLogin("O login não terminou. Tente de novo.", saida);
      await this.testarModelo();
    });
  }

  enviarCodigo(codigo: string): boolean {
    const limpo = codigo.trim();
    if (!this.login?.stdin || !/^[\w#.-]{6,400}$/.test(limpo)) return false;
    this.login.stdin.write(`${limpo}\n`);
    return true;
  }

  cancelarLogin(): void {
    const filho = this.login;
    this.login = null;
    filho?.kill();
    if (this.estado.login.fase === "esperando") this.mudar({ login: { fase: "parado", url: null, erro: null } });
  }

  private erroLogin(motivo: string, saida = ""): void {
    this.mudar({
      login: {
        fase: "erro",
        url: null,
        erro: {
          motivo,
          detalhes: saida ? [["O que o Claude respondeu", semSegredos(saida.trim(), userInfo().homedir)]] : [],
        },
      },
    });
  }

  /** "Entrou e respondeu ao teste": uma pergunta curta, sem ferramentas. */
  async testarModelo(): Promise<void> {
    this.mudar({ login: { fase: "testando", url: null, erro: null } });
    await this.conferirClaude();
    if (!this.estado.claude.entrou) return this.erroLogin("O login não terminou. Tente de novo.");
    const r = await this.alice(["claude", "testar"]);
    if (r.codigo === 0) return this.mudar({ login: { fase: "pronto", url: null, erro: null } });
    this.erroLogin(
      "Entrou, mas a pergunta de teste não teve resposta: a sua conta do Claude não tem uma assinatura ativa.",
      r.saida,
    );
  }
}
