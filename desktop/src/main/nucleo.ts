// O núcleo publicado e a atualização dele (canvas "Alice: peças instaláveis", quadro "Versões do núcleo e das peças,
// refeita", aprovado em 29/12/2026). Quem atualiza o núcleo é o app: o supervisor faz parte do núcleo e não troca
// os próprios arquivos com eles abertos (no Windows, o alice.exe fica travado). Então o app pede ao supervisor para
// sair, roda o mesmo instalador da primeira instalação com o release da versão nova e sobe o supervisor de novo.
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { arquivos, type Sistema } from "./caminhos";
import { motivoDoErro } from "./instalacao";
import type { Supervisor } from "./supervisor";

/**
 * Os releases do núcleo: um por versão (nucleo-vX.Y.Z), montados pelo workflow "núcleo oficial". A lista de
 * releases mistura os das telas (um a cada merge), então a versão mais nova sai das tags, e o release dela é
 * conferido em seguida: a tag existe uns minutos antes de o pacote estar publicado.
 */
const API = "https://api.github.com/repos/felipestruchel/alice";
export const TAGS = `${API}/git/matching-refs/tags/nucleo-v`;
export const releaseDa = (versao: string) => `${API}/releases/tags/nucleo-v${versao}`;
const TAG = /^nucleo-v(\d+)\.(\d+)\.(\d+)$/;
const ARQUIVO = "alice-nucleo.tar.gz";

export type NovaVersao = { versao: string; url: string; espera_voce: string };
export type EstadoNucleo = {
  /** A versão que o supervisor diz que está instalada; null enquanto ele não respondeu nenhuma vez. */
  versao: string | null;
  /** A versão publicada mais nova que a instalada, sem a que a pessoa escolheu pular (Ficar na). */
  nova: NovaVersao | null;
  trabalhando: { para: string } | null;
  /** A última atualização que não deu certo; o motivo fica em Registros. */
  erro: { para: string } | null;
};
const SEIS_HORAS = 6 * 3600_000;

type Release = {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: { name?: unknown; browser_download_url?: unknown }[];
};

const partes = (v: string) => v.split(".").map((x) => Number.parseInt(x, 10) || 0);

/** -1, 0 ou 1, comparando X.Y.Z número a número. */
export function comparar(a: string, b: string): number {
  const [x, y] = [partes(a), partes(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  return 0;
}

/** A versão mais nova entre as tags nucleo-vX.Y.Z (refs/tags/...); null se não houver nenhuma. */
export function tagMaisNova(refs: { ref?: unknown }[]): string | null {
  let melhor: string | null = null;
  for (const r of refs) {
    const m = typeof r.ref === "string" ? TAG.exec(r.ref.replace(/^refs\/tags\//, "")) : null;
    if (!m) continue;
    const v = `${m[1]}.${m[2]}.${m[3]}`;
    if (!melhor || comparar(v, melhor) > 0) melhor = v;
  }
  return melhor;
}

/** O release publicado mais novo do núcleo, com o endereço do pacote; null se não houver nenhum. */
export function maisNova(lista: Release[]): { versao: string; url: string } | null {
  let melhor: { versao: string; url: string } | null = null;
  for (const r of lista) {
    if (r.draft === true || r.prerelease === true || typeof r.tag_name !== "string") continue;
    const m = TAG.exec(r.tag_name);
    if (!m) continue;
    const a = r.assets?.find((x) => x.name === ARQUIVO);
    const url = typeof a?.browser_download_url === "string" ? a.browser_download_url : "";
    if (!url.startsWith("https://github.com/")) continue;
    const versao = `${m[1]}.${m[2]}.${m[3]}`;
    if (!melhor || comparar(versao, melhor.versao) > 0) melhor = { versao, url };
  }
  return melhor;
}

/**
 * Por que a versão nova espera o seu sim ("" quando entra sozinha): correções (só o último número muda) entram
 * sozinhas; versões que mudam o primeiro ou o segundo número trazem mais que correções.
 */
export function esperaVoce(atual: string, nova: string): string {
  const [a, n] = [partes(atual), partes(nova)];
  return a[0] === n[0] && a[1] === n[1] ? "" : "traz mais que correções";
}

export type OpcoesNucleo = {
  base: string;
  pastaInstalador: string;
  sup: Pick<Supervisor, "estado" | "sair" | "vivo" | "garantir">;
  /** A chave "Atualizar sozinha" e a versão que a pessoa escolheu pular, dos ajustes do app. */
  ajustes: () => { nucleoSozinho: boolean; nucleoFicarEm: string };
  avisar?: (e: EstadoNucleo) => void;
  buscar?: typeof fetch;
  rodar?: typeof spawn;
  sistema?: Sistema;
  esperarSaidaMs?: number;
};

export class Nucleo {
  private versao: string | null = null;
  private publicada: { versao: string; url: string } | null = null;
  private trabalhando: { para: string } | null = null;
  private erro: { para: string; em: number } | null = null;

  constructor(private readonly o: OpcoesNucleo) {}

  estado(): EstadoNucleo {
    const p = this.publicada;
    const nova =
      p && this.versao && comparar(p.versao, this.versao) > 0 && this.o.ajustes().nucleoFicarEm !== p.versao
        ? { ...p, espera_voce: esperaVoce(this.versao, p.versao) }
        : null;
    return {
      versao: this.versao,
      nova,
      trabalhando: this.trabalhando,
      erro: this.erro ? { para: this.erro.para } : null,
    };
  }

  private mudou(): void {
    this.o.avisar?.(this.estado());
  }

  /** A versão instalada (pelo supervisor) e a publicada mais nova (pela API do GitHub). Sem rede, fica o que tinha. */
  async procurar(): Promise<EstadoNucleo> {
    try {
      const v = (await this.o.sup.estado()).alice.versao;
      if (v) this.versao = v;
    } catch {}
    try {
      const pedir = (u: string) =>
        (this.o.buscar ?? fetch)(u, {
          headers: { Accept: "application/vnd.github+json", "User-Agent": "Alice" },
          signal: AbortSignal.timeout(20_000),
        });
      const tags = await pedir(TAGS);
      const v = tags.ok ? tagMaisNova((await tags.json()) as { ref?: unknown }[]) : null;
      if (v && v !== this.publicada?.versao) {
        const r = await pedir(releaseDa(v));
        // Sem o release publicado ainda (ou sem o pacote nele), fica a versão de antes até a próxima procura.
        const achada = r.ok ? maisNova([(await r.json()) as Release]) : null;
        if (achada) this.publicada = achada;
      }
    } catch {}
    this.mudou();
    return this.estado();
  }

  /** "Ficar na X.Y": a versão nova para de pedir até sair outra mais nova. */
  ficarEm(): string | null {
    return this.estado().nova?.versao ?? null;
  }

  /**
   * Atualiza para a versão nova: o supervisor sai, o instalador troca o núcleo e o supervisor volta (ligando a
   * Alice se ela estava ligada). Devolve se deu certo.
   */
  async atualizar(): Promise<boolean> {
    const nova = this.estado().nova;
    if (!nova || this.trabalhando) return false;
    this.trabalhando = { para: nova.versao };
    this.erro = null;
    this.mudou();
    let ligada = false;
    try {
      ligada = (await this.o.sup.estado()).alice.estado !== "desligada";
    } catch {}
    try {
      await this.o.sup.sair();
    } catch {}
    const fim = Date.now() + (this.o.esperarSaidaMs ?? 30_000);
    while (Date.now() < fim && (await this.o.sup.vivo())) await new Promise((ok) => setTimeout(ok, 300));
    const r = await this.instalar(nova.url);
    const deu = r.codigo === 0;
    if (deu) this.registrar("info", `núcleo atualizado para ${nova.versao}`);
    else this.registrar("erro", `não atualizou para ${nova.versao}: ${motivoDoErro(r.saida)}`);
    await this.o.sup.garantir({ ligar: ligada }).catch(() => false);
    this.trabalhando = null;
    if (deu) this.versao = nova.versao;
    else this.erro = { para: nova.versao, em: Date.now() };
    await this.procurarVersao();
    this.mudou();
    return deu;
  }

  /** "Atualizar sozinha quando nada muda para você": só correções, com a chave ligada, entre 2h e 5h e o PC parado. */
  async talvezSozinho(agora: Date, ociosoS: number): Promise<void> {
    const e = this.estado();
    const h = agora.getHours();
    if (!this.o.ajustes().nucleoSozinho || !e.nova || e.nova.espera_voce || e.trabalhando) return;
    // Depois de um erro, a próxima tentativa sozinha espera 6 horas, como as peças.
    if (this.erro?.para === e.nova.versao && agora.getTime() - this.erro.em < SEIS_HORAS) return;
    if (h >= 2 && h < 5 && ociosoS > 15 * 60) await this.atualizar();
  }

  private async procurarVersao(): Promise<void> {
    try {
      const v = (await this.o.sup.estado()).alice.versao;
      if (v) this.versao = v;
    } catch {}
  }

  /** O mesmo instalador da primeira instalação, com o pacote da versão nova como fonte. */
  private instalar(fonte: string): Promise<{ codigo: number; saida: string }> {
    const sistema = this.o.sistema ?? (process.platform as Sistema);
    const [cmd, args] =
      sistema === "win32"
        ? [
            "powershell.exe",
            ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(this.o.pastaInstalador, "instalar.ps1"), fonte],
          ]
        : ["/bin/sh", [join(this.o.pastaInstalador, "instalar.sh"), fonte]];
    return new Promise((ok) => {
      let saida = "";
      const filho = (this.o.rodar ?? spawn)(cmd, args, {
        env: { ...process.env, ALICE_HOME: this.o.base },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const ler = (b: Buffer) => {
        saida += b.toString("utf8");
      };
      filho.stdout?.on("data", ler);
      filho.stderr?.on("data", ler);
      filho.on("error", (e) => ok({ codigo: -1, saida: `${saida}\nErro: ${e.message}` }));
      filho.on("close", (codigo) => ok({ codigo: codigo ?? -1, saida }));
    });
  }

  /** Uma linha no registro do supervisor (Registros, parte Alice), escrita pelo app: ele está fora do ar agora. */
  private registrar(nivel: "info" | "erro", texto: string): void {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const hora = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    try {
      const pasta = arquivos(this.o.base).logs;
      mkdirSync(pasta, { recursive: true });
      appendFileSync(join(pasta, "supervisor.log"), `${hora} ${nivel} ${texto.replace(/\s+/g, " ")}\n`, "utf8");
    } catch {}
  }
}
