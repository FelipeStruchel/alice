// Telas conferidas (docs/telas.md): o app só abre um build cuja assinatura e cujos arquivos conferem. A versão
// boa fica guardada; uma versão nova que não confere não entra, e o app avisa.
import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";

export const MANIFESTO = "manifesto.json";
export const ASSINATURA = "manifesto.json.sig";
const PREFIXO_SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

export type Manifesto = {
  formato: number;
  versao: string;
  commit: string;
  gerado_em: string;
  arquivos: Record<string, { sha256: string; bytes: number }>;
};

export class NaoConfere extends Error {
  constructor(
    mensagem: string,
    readonly arquivo = "",
    readonly esperado = "",
    readonly recebido = "",
  ) {
    super(mensagem);
  }
  /** A versão e o commit que vieram, quando o manifesto chegou a ser lido. */
  versao = "";
  commit = "";
}

export function caminhoSeguro(nome: string): boolean {
  if (!nome || nome.includes("\\") || nome.includes(":") || nome.startsWith("/")) return false;
  return nome.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}

export function assinaturaConfere(conteudo: Buffer, assinaturaB64: string, chaves: string[]): boolean {
  let sig: Buffer;
  try {
    sig = Buffer.from(assinaturaB64.trim(), "base64");
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;
  for (const c of chaves) {
    try {
      const raw = Buffer.from(c, "base64");
      if (raw.length !== 32) continue;
      const chave = createPublicKey({ key: Buffer.concat([PREFIXO_SPKI_ED25519, raw]), format: "der", type: "spki" });
      if (verify(null, conteudo, chave, sig)) return true;
    } catch {}
  }
  return false;
}

export function lerManifesto(conteudo: Buffer): Manifesto {
  let d: Manifesto;
  try {
    d = JSON.parse(conteudo.toString("utf8"));
  } catch {
    throw new NaoConfere("o manifesto das telas não é um JSON válido", MANIFESTO);
  }
  if (d?.formato !== 1 || !d.arquivos || typeof d.arquivos !== "object")
    throw new NaoConfere("o manifesto das telas está num formato que este app não conhece", MANIFESTO);
  for (const [nome, info] of Object.entries(d.arquivos)) {
    if (!caminhoSeguro(nome) || !/^[0-9a-f]{64}$/.test(info?.sha256 ?? ""))
      throw new NaoConfere("o manifesto das telas tem um arquivo inválido", nome);
  }
  if (!d.arquivos["index.html"]) throw new NaoConfere("o manifesto das telas não tem index.html", MANIFESTO);
  return d;
}

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function listar(pasta: string): string[] {
  const out: string[] = [];
  const andar = (p: string) => {
    for (const n of readdirSync(p)) {
      const c = join(p, n);
      if (statSync(c).isDirectory()) andar(c);
      else out.push(relative(pasta, c).split(sep).join(posix.sep));
    }
  };
  andar(pasta);
  return out.filter((n) => n !== MANIFESTO && n !== ASSINATURA);
}

/** Confere a pasta inteira: assinatura do manifesto, hash de cada arquivo e nada a mais. */
export function conferirPasta(pasta: string, chaves: string[]): Manifesto {
  const conteudo = readFileSync(join(pasta, MANIFESTO));
  if (!existsSync(join(pasta, ASSINATURA)))
    throw new NaoConfere("as telas vieram sem a assinatura da Alice", ASSINATURA);
  if (!chaves.length) throw new NaoConfere("este app ainda não tem a chave pública das telas");
  if (!assinaturaConfere(conteudo, readFileSync(join(pasta, ASSINATURA), "utf8"), chaves))
    throw new NaoConfere("o manifesto das telas não tem a assinatura da Alice", MANIFESTO);
  const m = lerManifesto(conteudo);
  for (const [nome, info] of Object.entries(m.arquivos)) {
    const arq = join(pasta, ...nome.split("/"));
    if (!existsSync(arq)) throw new NaoConfere("falta um arquivo das telas", nome, info.sha256);
    const recebido = sha256(readFileSync(arq));
    if (recebido !== info.sha256)
      throw new NaoConfere("um arquivo das telas não bate com o manifesto", nome, info.sha256, recebido);
  }
  for (const nome of listar(pasta))
    if (!m.arquivos[nome]) throw new NaoConfere("há um arquivo nas telas que o manifesto não lista", nome);
  return m;
}

export type Guardadas = { pasta: string; manifesto: Manifesto; conferidasEm: string };

type Buscar = (url: string) => Promise<Buffer>;

async function buscarPadrao(url: string): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000), redirect: "error" });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/**
 * As telas guardadas em `raiz` (userData/telas): uma pasta por versão e `atual.json` com a versão boa. Quando
 * não há nada guardado, as telas que vieram dentro do instalador (conferidas também) servem.
 */
export class Telas {
  constructor(
    readonly raiz: string,
    readonly chaves: string[],
    readonly embutidas: string | null,
    private readonly buscar: Buscar = buscarPadrao,
  ) {}

  atual(): Guardadas | null {
    try {
      const a = JSON.parse(readFileSync(join(this.raiz, "atual.json"), "utf8")) as { versao: string; em: string };
      if (!/^[\w.+-]+$/.test(a.versao)) return null;
      const pasta = join(this.raiz, a.versao);
      return { pasta, manifesto: conferirPasta(pasta, this.chaves), conferidasEm: a.em };
    } catch {
      if (!this.embutidas) return null;
      try {
        return { pasta: this.embutidas, manifesto: conferirPasta(this.embutidas, this.chaves), conferidasEm: "" };
      } catch {
        return null;
      }
    }
  }

  /**
   * Baixa a versão que o servidor tem em `base` (…/telas/). Se for nova e conferir, vira a atual. Se não conferir,
   * levanta NaoConfere e a atual continua a mesma.
   */
  async atualizar(base: string, agora = new Date()): Promise<{ nova: boolean; manifesto: Manifesto }> {
    const raizUrl = base.endsWith("/") ? base : `${base}/`;
    const conteudo = await this.buscar(raizUrl + MANIFESTO);
    const sig = (await this.buscar(raizUrl + ASSINATURA)).toString("utf8");
    if (!assinaturaConfere(conteudo, sig, this.chaves))
      throw new NaoConfere("a versão nova não tem a assinatura da Alice", MANIFESTO);
    const m = lerManifesto(conteudo);
    const atual = this.atual();
    if (atual && atual.manifesto.versao === m.versao) return { nova: false, manifesto: m };
    if (!/^[\w.+-]+$/.test(m.versao)) throw new NaoConfere("a versão nova tem um nome inválido", MANIFESTO);
    const tmp = join(this.raiz, `.baixando-${process.pid}`);
    rmSync(tmp, { recursive: true, force: true });
    try {
      for (const [nome, info] of Object.entries(m.arquivos)) {
        const dados = await this.buscar(raizUrl + nome.split("/").map(encodeURIComponent).join("/"));
        const recebido = sha256(dados);
        if (recebido !== info.sha256)
          throw Object.assign(
            new NaoConfere("um arquivo das telas não bate com o manifesto", nome, info.sha256, recebido),
            { versao: m.versao, commit: m.commit ?? "" },
          );
        const destino = join(tmp, ...nome.split("/"));
        mkdirSync(dirname(destino), { recursive: true });
        writeFileSync(destino, dados);
      }
      writeFileSync(join(tmp, MANIFESTO), conteudo);
      writeFileSync(join(tmp, ASSINATURA), sig);
      conferirPasta(tmp, this.chaves);
      const final = join(this.raiz, m.versao);
      rmSync(final, { recursive: true, force: true });
      renameSync(tmp, final);
      writeFileSync(join(this.raiz, "atual.json"), JSON.stringify({ versao: m.versao, em: agora.toISOString() }));
      this.limpar(m.versao, atual?.manifesto.versao);
      return { nova: true, manifesto: m };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  /** Fica só a atual e a anterior. */
  private limpar(atual: string, anterior?: string) {
    for (const n of readdirSync(this.raiz)) {
      const c = join(this.raiz, n);
      if (n !== atual && n !== anterior && n !== "atual.json" && statSync(c).isDirectory())
        rmSync(c, { recursive: true, force: true });
    }
  }
}
