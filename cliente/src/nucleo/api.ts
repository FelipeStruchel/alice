import type {
  AbaAprovacoes,
  Conversa,
  ConversaZap,
  DetalhePedido,
  EventoResposta,
  Frente,
  ListaAprovacoes,
  Mensagem,
  PareamentoCelular,
  Pedido,
  ResumoAprovacoes,
  ResumoCelulares,
  ResumoWhatsApp,
  Segredo,
  UsoSegredo,
} from "./tipos";
import type { Transporte } from "./transporte";

/** Tudo que as telas pedem ao núcleo, sobre qualquer transporte. */
export class ApiAlice {
  constructor(private readonly t: Transporte) {}

  // conversas
  conversas = () => this.t.pedir<Conversa[]>("GET", "/api/conversas");
  novaConversa = () => this.t.pedir<Conversa>("POST", "/api/conversas");
  mensagens = (id: string) => this.t.pedir<Mensagem[]>("GET", `/api/conversas/${id}/mensagens`);
  responder = (id: string, texto: string): AsyncIterable<EventoResposta> =>
    this.t.fluxo(`/api/conversas/${id}/mensagens`, { texto });
  reenviar = (id: string): AsyncIterable<EventoResposta> =>
    this.t.fluxo(`/api/conversas/${id}/mensagens`, { reenviar: true });

  // memória
  esquecer = (episodioId: string) => this.t.pedir<unknown>("DELETE", `/api/memoria/${encodeURIComponent(episodioId)}`);

  // cofre: a API nunca devolve valor
  segredos = () => this.t.pedir<Segredo[]>("GET", "/api/cofre");
  usos = () => this.t.pedir<UsoSegredo[]>("GET", "/api/cofre/historico");
  guardarSegredo = (s: { nome: string; valor: string; tipo: string; descricao: string }) =>
    this.t.pedir<Segredo>("POST", "/api/cofre", s);
  trocarValor = (nome: string, valor: string) =>
    this.t.pedir<Segredo>("PUT", `/api/cofre/${encodeURIComponent(nome)}/valor`, { valor });
  apagarSegredo = (nome: string) => this.t.pedir<null>("DELETE", `/api/cofre/${encodeURIComponent(nome)}`);

  // celulares: só o PC (o nó não repassa estas rotas aos aparelhos)
  celulares = () => this.t.pedir<ResumoCelulares>("GET", "/api/celulares");
  revogarCelular = (id: string) => this.t.pedir<null>("DELETE", `/api/celulares/${encodeURIComponent(id)}`);
  parearCelular = () => this.t.pedir<PareamentoCelular>("POST", "/api/celulares/pareamento");
  pareamento = () => this.t.pedir<PareamentoCelular>("GET", "/api/celulares/pareamento");
  conferirPareamento = (id: string, igual: boolean) =>
    this.t.pedir<PareamentoCelular>("POST", `/api/celulares/pareamento/${encodeURIComponent(id)}/conferencia`, {
      igual,
    });
  cancelarPareamento = () => this.t.pedir<null>("DELETE", "/api/celulares/pareamento");

  // fila de aprovação
  resumoAprovacoes = () => this.t.pedir<ResumoAprovacoes>("GET", "/api/aprovacoes/resumo");
  aprovacoes = (aba: AbaAprovacoes = "pendentes") => this.t.pedir<ListaAprovacoes>("GET", `/api/aprovacoes?aba=${aba}`);
  pedido = (id: string) => this.t.pedir<DetalhePedido>("GET", `/api/aprovacoes/${encodeURIComponent(id)}`);
  aprovar = (id: string, o: { texto?: string; mesmo_assim?: boolean; confirmado_com?: "digital" | "pin" } = {}) =>
    this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/aprovar`, o);
  recusar = (id: string, motivo = "") =>
    this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/recusar`, { motivo });
  reabrir = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/reabrir`);
  tentarEnvio = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/tentar`);
  cancelarEnvio = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/cancelar`);
  outraVersao = (id: string, pedido: string) =>
    this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/outra-versao`, { pedido });
  mudarPedido = (id: string, o: { texto?: string; nome?: string }) =>
    this.t.pedir<Pedido>("PATCH", `/api/aprovacoes/${encodeURIComponent(id)}`, o);
  frentesDoTrecho = (id: string, frentes: string[], nova?: string) =>
    this.t.pedir<Pedido>("PUT", `/api/aprovacoes/${encodeURIComponent(id)}/frentes`, { frentes, nova });
  frentes = () => this.t.pedir<Frente[]>("GET", "/api/frentes");

  // WhatsApp
  whatsapp = () => this.t.pedir<ResumoWhatsApp>("GET", "/api/whatsapp");
  pausarWhatsapp = (pausar: boolean) => this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/pausar", { pausar });
  desvincularWhatsapp = () => this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/desvincular");
  religarWhatsapp = () => this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/religar");
  vincularWhatsapp = (modo: "qr" | "codigo") =>
    this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/vincular", { modo });
  conversasZap = () => this.t.pedir<ConversaZap[]>("GET", "/api/whatsapp/conversas");
  configurarConversa = (id: string, o: { memoria?: boolean; sugerir?: boolean; retencao_dias?: number }) =>
    this.t.pedir<ConversaZap>("PATCH", `/api/whatsapp/conversas/${encodeURIComponent(id)}`, o);
  esquecerConversa = (id: string) =>
    this.t.pedir<{ esquecidas: number }>("DELETE", `/api/whatsapp/conversas/${encodeURIComponent(id)}/memoria`);
}
