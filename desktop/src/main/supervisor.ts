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
    readonly codigo?: string,
    readonly dados: Record<string, unknown> = {},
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
  banco: BancoGrafo | null;
};
export type BancoGrafo = { endereco: string; usuario: string; docker: boolean; abrir_docker: boolean; desde: string };
export type PedidoBanco = { endereco: string; usuario: string; senha: string; docker: boolean; abrir_docker?: boolean };
export type TesteBanco = {
  resultado: "ok" | "recusou" | "sem_resposta" | "versao" | "docker_fechado" | "endereco";
  nos?: number;
  versao?: string;
  mensagem?: string;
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
    const dados = (await r.json().catch(() => ({}))) as T & { erro?: string; mensagem?: string };
    if (!r.ok && r.status !== 422) {
      const { erro, mensagem, ...resto } = dados as { erro?: string; mensagem?: string };
      throw new ErroSupervisor(mensagem || erro || `o supervisor respondeu ${r.status}`, r.status, erro, resto);
    }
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
  /** "Atualizar sozinha" em todas as peças de uma vez (Versões do núcleo e das peças). */
  pecasSozinha = (sim: boolean) =>
    this.pedir<{ pecas: Peca[]; catalogo_erro: string }>("POST", "/pecas/atualizar_sozinha", { sim });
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
  testarBanco = (p: PedidoBanco) => this.pedir<TesteBanco>("POST", "/memoria/banco/testar", p, 40_000);
  usarBanco = async (p: PedidoBanco): Promise<Memoria | TesteBanco> => {
    try {
      return await this.pedir<Memoria>("POST", "/memoria/banco", p, 40_000);
    } catch (e) {
      if (e instanceof ErroSupervisor && e.status === 409 && e.dados) return e.dados as TesteBanco;
      throw e;
    }
  };
  voltarParaPecaDoGrafo = () => this.pedir<Memoria>("POST", "/memoria/banco/voltar");
  abrirDocker = () => this.pedir<unknown>("POST", "/docker/abrir");
  memoriaMedir = (testar: boolean) => this.pedir<Memoria>("POST", "/memoria/medir", { testar });
  instalarPeca = (id: string) => this.pedir<Memoria>("POST", `/pecas/${encodeURIComponent(id)}/instalar`);

  /** Conta: um aviso da conta (código errado, servidor fora) volta como dado, para a tela mostrar o certo. */
  private async pedirConta<T>(metodo: "GET" | "POST", caminho: string, corpo?: unknown, espera = 30_000) {
    try {
      return await this.pedir<T>(metodo, caminho, corpo, espera);
    } catch (e) {
      if (e instanceof ErroSupervisor && e.status === 409) return { erro: e.codigo ?? "erro", ...e.dados } as ErroConta;
      throw e;
    }
  }
  clienteOauth = () => this.pedir<ClienteOauth>("GET", "/conectores/cliente");
  importarClienteOauth = async (texto: string): Promise<ClienteOauth | { erro: string }> => {
    try {
      return await this.pedir<ClienteOauth>("POST", "/conectores/cliente", { texto });
    } catch (e) {
      if (e instanceof ErroSupervisor && e.status === 409) return { erro: e.codigo ?? "arquivo" };
      throw e;
    }
  };
  voltarClienteOauth = () => this.pedir<ClienteOauth>("POST", "/conectores/cliente/voltar");
  reconstrucao = () => this.pedir<Reconstrucao>("GET", "/grafo/reconstrucao");
  estimativaGrafo = (deNovo = false) =>
    this.pedir<EstimativaGrafo>(
      "GET",
      `/grafo/reconstrucao/estimativa${deNovo ? "?de_novo=1" : ""}`,
      undefined,
      190_000,
    );
  reconstruir = (acao: "comecar" | "continuar" | "parar") =>
    this.pedir<Reconstrucao>("POST", acao === "comecar" ? "/grafo/reconstrucao" : `/grafo/reconstrucao/${acao}`);
  voce = () => this.pedir<{ nome: string }>("GET", "/voce");
  mudarVoce = (nome: string) => this.pedir<{ nome: string }>("POST", "/voce", { nome });
  conta = (atualizar = false) => this.pedirConta<DadosConta>("GET", `/conta${atualizar ? "?atualizar=1" : ""}`);
  contaGoogle = (maquina?: string) => this.pedirConta<DadosConta>("POST", "/conta/google", { maquina });
  contaEmail = (email: string, maquina?: string) =>
    this.pedirConta<DadosConta>("POST", "/conta/email", { email, maquina });
  contaReenviar = () => this.pedirConta<DadosConta>("POST", "/conta/email/reenviar");
  contaCodigo = (codigo: string) => this.pedirConta<DadosConta>("POST", "/conta/codigo", { codigo });
  contaCancelar = () => this.pedirConta<DadosConta>("POST", "/conta/cancelar");
  contaSair = () => this.pedirConta<DadosConta>("POST", "/conta/sair");
  contaTentar = () => this.pedirConta<DadosConta>("POST", "/conta/tentar");
  pedidos = () => this.pedirConta<Pedidos>("GET", "/conta/pedidos");
  responderPedido = (id: string, acao: "aprovar" | "recusar" | "tirar", mensagem = "") =>
    this.pedirConta<Pedidos>("POST", `/conta/pedidos/${encodeURIComponent(id)}/${acao}`, { mensagem });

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
  atualizar_sozinha: boolean;
  trabalhando: AcaoPeca | null;
  erro: string;
};
export type ClienteOauth = { proprio: boolean; desde: string | null };
export type Reconstrucao = {
  pode: boolean;
  fase: "andando" | "parou" | "pronta" | null;
  motivo: "voce" | "limite_mes" | "limite_dia" | "erro" | null;
  feitas: number | null;
  total: number | null;
  gasto_usd: number | null;
  inicio: string | null;
  fim: string | null;
  mes: number | null;
  limite_mes: number | null;
  limite_dia: number | null;
};
export type EstimativaGrafo =
  | {
      lembrancas: number;
      usd: number;
      minutos: number;
      provedor: string | null;
      modelo: string | null;
      gasto_mes_usd: number;
      limite_mes_usd: number;
      mes: number;
    }
  | { erro: string };
export type ContaInfo = {
  id: string;
  nome: string;
  email: string | null;
  metodo: "google" | "email" | null;
  situacao: "esperando" | "aprovada" | "recusada";
  admin: boolean;
  pedido_em: number | null;
  resposta_em: number | null;
  mensagem: string | null;
};
export type EntradaConta = {
  metodo: "google" | "email";
  pedido: string;
  endereco?: string;
  email?: string;
  vale_ate?: number;
  reenviar_em_s?: number;
};
export type DadosConta = {
  relay: string;
  servidor: string;
  servidor_fora: boolean;
  entrar: { google: boolean; email: boolean };
  conta: ContaInfo | null;
  entrada: EntradaConta | null;
  aviso: "recusou" | "google" | null; // o último pedido do Google não entrou
  maquina: string;
  sistema: string;
  no: { registrado: boolean; nome: string; ligado: boolean; erro: string };
};
export type ErroConta = {
  erro: string;
  mensagem?: string;
  reenviar_em_s?: number;
  travado_ate?: number;
  restam?: number;
};
export type PedidoAcesso = ContaInfo & {
  maquina: string | null;
  sistema: string | null;
  pcs: number;
  celulares: number;
  visto_em: number | null;
  voce: boolean;
};
export type Pedidos = {
  servidor: string;
  esperando: PedidoAcesso[];
  com_acesso: PedidoAcesso[];
  nao_aprovados: PedidoAcesso[];
};
export type Sobre = {
  llm: { id: string; nome: string; detalhe: string };
  relay: string | null;
  no_ativo: boolean;
};
