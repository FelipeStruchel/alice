import type {
  Conversa,
  EventoResposta,
  Mensagem,
  PareamentoCelular,
  ResumoCelulares,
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
}
