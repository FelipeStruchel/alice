/**
 * A alice-api de mentira com os pedidos do navegador na fila, com os exemplos do design "Alice: navegador no app".
 * As regras de verdade (domínio, digital, nada gravado) são testadas em Python (tests/test_navegador.py).
 */
import type { DadosNavegador, Pedido, ResumoNavegador } from "../src/nucleo";
import { servidorFalso } from "./servidorFalso";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const agora = new Date();
const em = (min: number) => new Date(agora.getTime() + min * 60000).toISOString();

const dadosBase: DadosNavegador = {
  navegador_id: "n1",
  pedido: "confirmacao",
  acao: "type",
  handoff: null,
  aba: "t3",
  dominio: "github.com",
  url: "https://github.com/FelipeStruchel/alice/issues/new",
  titulo: "New issue",
  elemento: 'textbox "Title"',
  efeito: 'Digitar em textbox "Title"',
  motivo: "Site exige confirmação para escrever.",
  valores: ["Ícone do app no celular"],
  campos: [],
  enviar: null,
  vence: em(8),
  tem_imagem: true,
  sensivel: false,
  digital: false,
  resumo: "Digitar em “Title” em **github.com**",
};

function pedido(id: string, dados: Partial<DadosNavegador>, o: Partial<Pedido> = {}): Pedido {
  const d = { ...dadosBase, ...dados };
  return {
    id,
    tipo: "navegador",
    estado: "pendente",
    aba: "pendentes",
    criado_em: em(-2),
    atualizado_em: em(-2),
    resolvido_em: null,
    origem: "alice",
    por_que: d.motivo,
    conversa_origem: null,
    conversa_origem_titulo: null,
    destino: d.dominio ?? "",
    conversa_ext: null,
    trecho: null,
    responde: null,
    base_em: null,
    texto_alice: d.efeito,
    texto: d.efeito,
    editado: false,
    versoes: 1,
    lembrancas: [],
    dados: d as unknown as Record<string, unknown>,
    desatualizado: null,
    aprovado_em: null,
    aprovado_onde: null,
    aparelho: null,
    confirmado_com: null,
    expira_em: null,
    vence_em: d.vence,
    motivo: null,
    nota: null,
    falha: null,
    entrega: null,
    frentes: [],
    ...o,
  };
}

export const LOGIN: Partial<DadosNavegador> = {
  navegador_id: "l1",
  pedido: "hand_off",
  acao: "hand_off",
  handoff: "login",
  dominio: "www.amazon.com.br",
  url: "https://www.amazon.com.br/ap/signin",
  titulo: "Amazon",
  elemento: "",
  efeito: "Entrar na conta",
  motivo: "A Alice estava vendo o prazo de entrega do presente da Marina e caiu na tela de login.",
  valores: [],
  campos: [
    { chave: "usuario", numero: 1, rotulo: "E-mail ou celular" },
    { chave: "senha", numero: 2, rotulo: "Senha" },
  ],
  enviar: { numero: 3, rotulo: "Continuar" },
  vence: null,
  resumo: "Entrar na sua conta em **www.amazon.com.br**",
};

export function pedidosDoNavegador(): Pedido[] {
  return [
    pedido("a-digitar", {}),
    pedido("a-enviar", {
      navegador_id: "n2",
      acao: "click",
      elemento: 'button "Enviar"',
      efeito: 'Clicar em button "Enviar"',
      motivo: "Envio, compra, postagem ou exclusão sempre pede confirmação.",
      valores: [],
      sensivel: true,
      digital: true,
    }),
    pedido("a-login", LOGIN, { vence_em: null }),
    pedido("a-desafio", {
      navegador_id: "c1",
      pedido: "hand_off",
      acao: "hand_off",
      handoff: "captcha",
      dominio: "www.mercadolivre.com.br",
      url: "https://www.mercadolivre.com.br/compras",
      elemento: "",
      efeito: "Resolver o desafio",
      motivo: "Resolver o desafio",
      valores: [],
      vence: null,
    }),
    pedido(
      "r-golpe",
      { ...LOGIN, navegador_id: "l0", dominio_mudou: true, dominio_atual: "amazon-conta-segura.net" },
      {
        estado: "cancelada",
        aba: "recusadas",
        resolvido_em: em(-1),
        nota: "A aba saiu de www.amazon.com.br para amazon-conta-segura.net. Nada foi preenchido nem feito.",
      },
    ),
  ];
}

export function servidorComNavegador(o: { resumo?: ResumoNavegador } = {}) {
  const resto = servidorFalso();
  const pedidos = pedidosDoNavegador();
  const feitos: { metodo: string; caminho: string; corpo: unknown }[] = [];
  let resumo: ResumoNavegador = o.resumo ?? {
    instalado: true,
    online: true,
    parado: false,
    modo: "cdp",
    conexao: { estado: "conectado" },
    logins: [{ dominio: "github.com", desde: em(-60), ultimo: em(-5) }],
    config: {
      modo: "cdp",
      sites: { "github.com": "confirmar", "wikipedia.org": "livre" },
      sempreBloqueados: 22,
      extensao: { perfil: "Default", cor: "purple", comToken: false },
    },
  };
  let resultadoPreencher: "entrou" | "proximo_passo" | "dominio_mudou" = "entrou";

  const buscar = async (url: string, init: RequestInit = {}) => {
    const metodo = init.method ?? "GET";
    const u = new URL(url, "http://127.0.0.1:8766");
    const caminho = u.pathname;
    const corpo = init.body ? JSON.parse(String(init.body)) : undefined;
    if (caminho.startsWith("/api/aprovacoes/") || caminho.startsWith("/api/navegador"))
      feitos.push({ metodo, caminho, corpo });
    const achar = (id: string) => pedidos.find((p) => p.id === id);
    const mudar = (id: string, x: Partial<Pedido>) => {
      const p = achar(id);
      if (!p) return json({ detail: "pedido não existe" }, 404);
      Object.assign(p, x);
      return json(p);
    };

    if (caminho === "/api/aprovacoes/resumo")
      return json({
        ativo: true,
        pendentes: pedidos.filter((p) => p.aba === "pendentes").length,
        whatsapp: { configurado: false, conexao: "desvinculado", pausado: false },
      });
    if (caminho === "/api/aprovacoes") {
      const aba = u.searchParams.get("aba") ?? "pendentes";
      return json({
        itens: pedidos.filter((p) => p.aba === aba),
        frentes: [],
        pendentes: pedidos.filter((p) => p.aba === "pendentes").length,
        resolvidas_hoje: 2,
      });
    }
    const nav = /^\/api\/aprovacoes\/([^/]+)\/navegador\/(imagem|preencher|janela)$/.exec(caminho);
    if (nav) {
      const [, id, oque] = nav;
      const p = achar(id);
      if (!p) return json({ detail: "pedido não existe" }, 404);
      if (oque === "imagem") return json({ tipo: "image/jpeg", dados: "aGVsbG8=" });
      if (oque === "janela") return json({ ok: true });
      const d = p.dados as unknown as DadosNavegador;
      if (resultadoPreencher === "dominio_mudou") {
        Object.assign(p, {
          estado: "cancelada",
          aba: "recusadas",
          dados: { ...d, dominio_mudou: true, dominio_atual: "amazon-conta-segura.net" },
        });
        return json({ desfecho: "dominio_mudou", pedido: p, proximo: null });
      }
      Object.assign(p, { estado: "feita", aba: "aprovadas", nota: "Você entrou pelo app." });
      let proximo: Pedido | null = null;
      if (resultadoPreencher === "proximo_passo") {
        proximo = pedido(
          "a-codigo",
          {
            ...LOGIN,
            navegador_id: "l2",
            handoff: "2fa",
            campos: [{ chave: "codigo", numero: 1, rotulo: "Código" }],
            enviar: { numero: 2, rotulo: "Verificar" },
            motivo: "",
          },
          { vence_em: null },
        );
        pedidos.push(proximo);
      }
      return json({ desfecho: resultadoPreencher, pedido: p, proximo });
    }
    const acao = /^\/api\/aprovacoes\/([^/]+)(?:\/([a-z-]+))?$/.exec(caminho);
    if (acao) {
      const [, id, oque] = acao;
      if (!oque) {
        const p = achar(id);
        return p ? json({ pedido: p, conversa: null, mensagens: [] }) : json({ detail: "pedido não existe" }, 404);
      }
      if (oque === "aprovar")
        return mudar(id, { estado: "feita", aba: "aprovadas", aprovado_onde: "pc", resolvido_em: em(0) });
      if (oque === "recusar") return mudar(id, { estado: "recusada", aba: "recusadas", resolvido_em: em(0) });
    }
    if (caminho === "/api/navegador") return json(resumo);
    if (caminho === "/api/navegador/parar" && resumo.instalado) {
      resumo = { ...resumo, parado: true };
      return json(resumo);
    }
    if (caminho === "/api/navegador/retomar" && resumo.instalado) {
      resumo = { ...resumo, parado: false };
      return json(resumo);
    }
    if (caminho === "/api/navegador/config" && resumo.instalado && resumo.config) {
      const c = resumo.config;
      const sites = { ...c.sites };
      for (const [k, v] of Object.entries(corpo.sites ?? {})) {
        if (v === null) delete sites[k];
        else sites[k] = v as (typeof sites)[string];
      }
      resumo = {
        ...resumo,
        modo: corpo.modo ?? resumo.modo,
        config: { ...c, modo: corpo.modo ?? c.modo, sites },
      };
      return json(resumo);
    }
    if (caminho === "/api/navegador/entrar") {
      const p = pedido("a-entrar", { ...LOGIN, navegador_id: "e1", dominio: corpo.url.replace(/^https?:\/\//, "") });
      pedidos.push(p);
      return json(p);
    }
    if (caminho === "/api/whatsapp") return json({ configurado: false });
    if (caminho === "/api/celulares") return json({ registrado: false });
    return resto(url, init);
  };
  return {
    buscar,
    feitos,
    pedidos,
    preencherVai(r: typeof resultadoPreencher) {
      resultadoPreencher = r;
    },
  };
}
