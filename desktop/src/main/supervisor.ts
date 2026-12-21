// O lado do app da porta de controle (src/alice_lancador/controle.py). O app não sobe nem para as partes da
// Alice por conta própria: pede ao supervisor, que fica de pé mesmo com a janela fechada.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { arquivos, comandoAlice } from "./caminhos";

export type SituacaoParte = "na_fila" | "ligando" | "funcionando" | "tentando" | "parado" | "desligada" | "fora";

export type Parte = {
  nome: string;
  titulo: string;
  peca: boolean;
  situacao: SituacaoParte;
  detalhe: string;
  desde: string;
  caiu_em: string | null;
  tentativa: number;
  tentativas: number;
  motivo: string;
  proxima_em_s: number | null;
};

export type EstadoAlice = {
  alice: {
    estado: "desligada" | "ligando" | "ligada" | "desligando";
    desde: string;
    como: string;
    problema: boolean;
    versao: string;
    api: string;
  };
  partes: Parte[];
};

export type Endereco = { url: string; token: string };

export function lerEndereco(base: string): Endereco | null {
  const a = arquivos(base);
  try {
    const info = JSON.parse(readFileSync(a.controle, "utf8")) as { porta: number };
    const token = readFileSync(a.tokenControle, "utf8").trim();
    if (!token || !Number.isInteger(info.porta)) return null;
    return { url: `http://127.0.0.1:${info.porta}`, token };
  } catch {
    return null;
  }
}

export class ErroSupervisor extends Error {
  constructor(
    mensagem: string,
    readonly status = 0,
  ) {
    super(mensagem);
  }
}

type Buscar = typeof fetch;

export type PecaMemoria = {
  id: string;
  instalada: boolean;
  ligada: boolean;
  disco_bytes: number;
  download_bytes: number;
  trabalhando: string | null;
  progresso: { baixado: number; total: number } | null;
  erro: string;
};
export type GrafoMemoria = {
  ligado: boolean;
  provedor: string;
  limite_mes: number;
  limite_dia: number;
  chave: boolean;
  provedores: { id: string; nome: string; modelo: string }[];
  peca: PecaMemoria | null;
};
export type Memoria = {
  grafo: GrafoMemoria;
  busca: {
    jeito: "pc" | "voyage" | "palavras" | null;
    modelo: string | null;
    rerank: string | null;
    desde: string | null;
    voyage_chave: boolean;
    peca: PecaMemoria | null;
    medicao: {
      quando?: string;
      teste: { busca_s: number } | null;
      recomendacao: { pc: string; onde: string; marcado: string; motivo: string };
      perfil: { aceleracao: string; placa: string; memoria_placa_gb: number };
    } | null;
    medindo: boolean;
    medir_erro: string;
  };
};

export class Supervisor {
  constructor(
    readonly base: string,
    private readonly buscar: Buscar = (u, i) => fetch(u, i),
  ) {}

  async pedir<T>(metodo: "GET" | "POST" | "PUT", caminho: string, corpo?: unknown, espera = 10_000): Promise<T> {
    const e = lerEndereco(this.base);
    if (!e) throw new ErroSupervisor("o supervisor da Alice não está rodando");
    const r = await this.buscar(e.url + caminho, {
      method: metodo,
      headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(espera),
    });
    const dados = (await r.json().catch(() => ({}))) as T & { erro?: string };
    if (!r.ok && r.status !== 422)
      throw new ErroSupervisor(dados.erro ?? `o supervisor respondeu ${r.status}`, r.status);
    return dados;
  }

  estado = () => this.pedir<EstadoAlice>("GET", "/estado");
  ligar = (como = "app") => this.pedir<EstadoAlice>("POST", "/ligar", { como });
  desligar = (como = "app") => this.pedir<EstadoAlice>("POST", "/desligar", { como });
  reiniciar = (como = "app") => this.pedir<EstadoAlice>("POST", "/reiniciar", { como });
  parte = (nome: string, acao: "reiniciar" | "desligar" | "tentar") =>
    this.pedir<EstadoAlice>("POST", `/partes/${encodeURIComponent(nome)}/${acao}`);
  registros = (q: { parte?: string; soProblemas?: boolean; linhas?: number; paraCopiar?: boolean }) => {
    const p = new URLSearchParams();
    if (q.parte) p.set("parte", q.parte);
    if (q.soProblemas) p.set("so_problemas", "1");
    if (q.linhas) p.set("linhas", String(q.linhas));
    if (q.paraCopiar) p.set("para_copiar", "1");
    return this.pedir<{ linhas: LinhaRegistro[]; pasta: string }>("GET", `/registros?${p}`);
  };
  config = () => this.pedir<{ texto: string; arquivo: string }>("GET", "/config");
  conferirConfig = (texto: string) => this.pedir<{ erros: ErroConfig[] }>("POST", "/config/conferir", { texto });
  salvarConfig = (texto: string) => this.pedir<{ salvo?: boolean; erros?: ErroConfig[] }>("PUT", "/config", { texto });
  sair = () => this.pedir<unknown>("POST", "/sair");
  sobre = () => this.pedir<Sobre>("GET", "/sobre");
  pecas = () => this.pedir<{ pecas: Peca[]; catalogo_erro: string }>("GET", "/pecas");
  peca = (id: string, acao: AcaoPeca) =>
    this.pedir<{ pecas: Peca[]; catalogo_erro: string }>("POST", `/pecas/${encodeURIComponent(id)}/${acao}`);

  memoria = () => this.pedir<Memoria>("GET", "/memoria");
  memoriaGrafo = (p: Partial<Pick<GrafoMemoria, "ligado" | "provedor" | "limite_mes" | "limite_dia">>) =>
    this.pedir<Memoria>("POST", "/memoria/grafo", p);
  memoriaBusca = (jeito: string, modelos?: string, aceito?: boolean) =>
    this.pedir<Memoria>("POST", "/memoria/busca", { jeito, modelos, aceito });
  // Testar a chave fala com o provedor pela internet: espera mais que o resto.
  memoriaChave = (qual: string, valor: string, guardar: boolean) =>
    this.pedir<{ resultado: "ok" | "recusou" | "rede"; guardada?: boolean }>(
      "POST",
      "/memoria/chave",
      { qual, valor, guardar },
      40_000,
    );
  memoriaMedir = (testar: boolean) => this.pedir<Memoria>("POST", "/memoria/medir", { testar });
  instalarPeca = (id: string) => this.pedir<Memoria>("POST", `/pecas/${encodeURIComponent(id)}/instalar`);

  /** Está de pé e responde? */
  async vivo(): Promise<boolean> {
    try {
      await this.estado();
      return true;
    } catch {
      return false;
    }
  }

  /** Sobe o supervisor (se ainda não está de pé) solto do app: fechar a janela não desliga a Alice. */
  async garantir(opcoes: { ligar: boolean; esperarMs?: number; rodar?: typeof spawn }): Promise<boolean> {
    if (await this.vivo()) return true;
    const exe = comandoAlice(this.base);
    if (!existsSync(exe)) return false;
    const args = ["supervisor", ...(opcoes.ligar ? ["--ligar"] : [])];
    const filho = (opcoes.rodar ?? spawn)(exe, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, ALICE_HOME: this.base },
    });
    filho.unref();
    const fim = Date.now() + (opcoes.esperarMs ?? 20_000);
    while (Date.now() < fim) {
      if (await this.vivo()) return true;
      await new Promise((ok) => setTimeout(ok, 300));
    }
    return false;
  }
}

export type LinhaRegistro = {
  hora: string;
  data: string;
  nivel: "info" | "aviso" | "erro";
  parte: string;
  texto: string;
};
export type ErroConfig = { linha: number | null; mensagem: string };

export type AcaoPeca = "atualizar" | "voltar" | "desinstalar" | "ficar" | "peca_da_alice";
export type Peca = {
  id: string;
  titulo: string;
  versao: string | null;
  anterior: string | null;
  ligada: boolean;
  servico_seu: boolean;
  variante: string | null;
  atualizacao: { para: string; espera_voce: string } | null;
  trabalhando: AcaoPeca | null;
  erro: string;
};
export type Sobre = {
  llm: { id: string; nome: string; detalhe: string };
  relay: string | null;
  no_ativo: boolean;
};
