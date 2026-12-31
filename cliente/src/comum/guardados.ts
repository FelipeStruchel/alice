/** O que as telas de guardar e de entrar fazem igual no PC e no celular; cada uma desenha do seu jeito. */
import { useCallback, useEffect, useState } from "react";
import {
  type ApiAlice,
  type CampoEditado,
  type CartaoGuardado,
  type CliqueGuardado,
  type Confirmado,
  campoVazio,
  type Dado,
  type DadosNavegador,
  daquiA,
  ErroDaApi,
  enderecoDeSite,
  type ItemAberto,
  type ItemCofre,
  type LoginsDoCofre,
  oQueFalta,
  type PastaCofre,
  type Pedido,
  preenchidos,
  type RespostaPreencher,
  type TipoItem,
  type Vence,
} from "../nucleo";

type Falta = { id: number; texto: string } | null;
const frase = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";

/** Guardar um segredo nos quatro tipos, ou editar um (sem a senha). O valor existe só aqui e some depois de mandado. */
export function useSegredoNovo({
  api,
  comeca = "login",
  pasta = null,
  item,
  texto = "",
  aoGuardar,
}: {
  api: ApiAlice;
  comeca?: TipoItem;
  pasta?: string | null;
  item?: ItemCofre;
  texto?: string;
  aoGuardar: (i: ItemAberto) => void;
}) {
  const [tipo, setTipo] = useState<TipoItem>(item?.tipo ?? comeca);
  const [nome, setNome] = useState(item?.nome ?? "");
  const [site, setSite] = useState(item?.site ?? "");
  const [usuario, setUsuario] = useState(item?.usuario ?? "");
  const [serve, setServe] = useState(item?.serve ?? "");
  const [valor, setValor] = useState(texto);
  const [campos, setCampos] = useState<CampoEditado[]>(
    item?.tipo === "dado" ? item.campos.map((c) => campoVazio({ nome: c, antes: c })) : [campoVazio(), campoVazio()],
  );
  const [pastaId, setPastaId] = useState(item ? (item.pasta?.id ?? null) : pasta);
  const [vence, setVence] = useState<Vence>({ vence_em: item?.vence_em ?? null, ciclo: item?.ciclo ?? null });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<{ onde: string; texto: string } | null>(null);
  const [falta, setFalta] = useState<Falta>(null);

  async function guardar() {
    setErro(null);
    setFalta(null);
    if (!nome.trim()) return setErro({ onde: "nome", texto: "Dê um nome, para você achar depois." });
    if (tipo === "login" && !enderecoDeSite(site))
      return setErro({ onde: "site", texto: "Escreva o endereço, como contadeluz.com.br." });
    if (tipo === "dado") {
      const f = oQueFalta(campos);
      if (f) return setFalta(f);
    } else if (!valor && (!item || tipo === "nota")) {
      const texto = { login: "Escreva a senha.", chave: "Cole a chave.", nota: "Escreva a nota." }[tipo];
      return setErro({ onde: "valor", texto });
    }
    const comum = {
      nome: nome.trim(),
      ...(tipo === "login" && { site: site.trim(), usuario: usuario.trim() }),
      ...(tipo === "chave" && { serve: serve.trim() }),
      pasta_id: pastaId,
      ...vence,
    };
    const dosCampos = preenchidos(campos).map((c) => ({ nome: c.nome.trim(), valor: c.valor, antes: c.antes }));
    setOcupado(true);
    try {
      const r = item
        ? await api.editarNoCofre(item.id, {
            ...comum,
            ...(tipo === "dado" && { campos: dosCampos }),
            ...(tipo === "nota" && { nota: valor }),
          })
        : await api.guardarNoCofre({ ...comum, tipo, campos: tipo === "dado" ? dosCampos : [{ nome: "", valor }] });
      setValor("");
      aoGuardar(r);
    } catch (e) {
      setErro({ onde: e instanceof ErroDaApi && e.codigo === "ja_existe" ? "nome" : "geral", texto: frase(e) });
      setOcupado(false);
    }
  }
  return {
    tipo,
    mudarTipo: (t: TipoItem) => {
      setTipo(t);
      setErro(null);
      setValor("");
    },
    nome,
    setNome,
    site,
    setSite,
    usuario,
    setUsuario,
    serve,
    setServe,
    valor,
    setValor,
    campos,
    setCampos,
    pastaId,
    setPastaId,
    vence,
    setVence,
    ocupado,
    falta,
    erroEm: (onde: string) => (erro?.onde === onde ? erro.texto : null),
    guardar,
  };
}

/** Trocar a senha ou a chave: quem já usava a antiga passa a usar a nova, e a antiga só sai quando a nova funcionar. */
export function useTroca({
  api,
  item,
  aoTrocar,
}: {
  api: ApiAlice;
  item: Pick<ItemCofre, "id" | "nome" | "tipo" | "ciclo">;
  aoTrocar: (i: ItemAberto) => void;
}) {
  const senha = item.tipo === "login";
  const [valor, setValor] = useState("");
  const [vence, setVence] = useState<Vence>({ ciclo: item.ciclo, vence_em: item.ciclo ? daquiA(item.ciclo) : null });
  const [erro, setErro] = useState<string | null>(null);
  const [recusada, setRecusada] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  async function trocar(mesmo_assim = false) {
    if (!valor) return setErro(senha ? "Escreva a senha nova." : "Cole a chave nova.");
    setOcupado(true);
    setErro(null);
    try {
      const r = await api.trocarNoCofre(item.id, { valor, mesmo_assim, ...vence });
      setValor("");
      aoTrocar(r);
    } catch (e) {
      setRecusada(e instanceof ErroDaApi && e.codigo === "nao_funcionou");
      setErro(frase(e));
      setOcupado(false);
    }
  }
  return {
    rotulo: senha ? "Senha nova" : "Chave nova",
    ajuda: senha
      ? "Troque primeiro no site. Quem já usava a antiga passa a usar esta."
      : "Quem já usava a antiga passa a usar esta. A antiga só sai do cofre quando esta funcionar.",
    valor,
    setValor: (v: string) => {
      setValor(v);
      setErro(null);
    },
    vence,
    setVence,
    erro,
    recusada,
    ocupado,
    trocar,
  };
}

/** Um dado novo, ou editar os de um assunto. */
export function useDadoNovo({
  api,
  grupo,
  aoGuardar,
}: {
  api: ApiAlice;
  grupo?: { sobre: string; itens: Dado[] };
  aoGuardar: (r: { sobre: string; item?: string }) => void;
}) {
  const [sobre, setSobre] = useState(grupo?.sobre ?? "");
  const [campos, setTodos] = useState<CampoEditado[]>(
    grupo
      ? grupo.itens.filter((d) => !d.cofre_id).map((d) => campoVazio({ nome: d.nome, valor: d.valor, antes: d.nome }))
      : [campoVazio(), campoVazio()],
  );
  const [quem, setQuem] = useState<"alice" | "eu">("alice");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [falta, setFalta] = useState<Falta>(null);
  const [jaTem, setJaTem] = useState<{ nome: string; texto: string } | null>(null);

  async function guardar(como: { trocar?: boolean; com_numero?: boolean } = {}) {
    setErro(null);
    const f = oQueFalta(campos);
    setFalta(f);
    if (f) return;
    if (!sobre.trim()) return setErro("Diga sobre o que é, como Carro ou Casa.");
    const linhas = preenchidos(campos).map((c) => ({ nome: c.nome.trim(), valor: c.valor.trim(), antes: c.antes }));
    setOcupado(true);
    try {
      if (grupo) await api.editarGrupo({ sobre: grupo.sobre, novo: sobre.trim(), campos: linhas });
      const r = grupo ? {} : await api.guardarDados({ sobre: sobre.trim(), campos: linhas, quem, ...como });
      aoGuardar({ sobre: sobre.trim(), ...r });
    } catch (e) {
      setOcupado(false);
      if (e instanceof ErroDaApi && e.codigo === "ja_tem" && !grupo)
        setJaTem({ nome: (e.dados as { dado?: Dado }).dado?.nome ?? "", texto: e.message });
      else setErro(frase(e));
    }
  }
  return {
    sobre,
    setSobre,
    campos,
    setCampos: (c: CampoEditado[]) => {
      setTodos(c);
      setJaTem(null);
    },
    quem,
    setQuem,
    ocupado,
    erro,
    falta,
    jaTem,
    guardar,
  };
}

export const OUTRO_LOGIN = "outro";
/** Entrar num site: com um login do cofre, com a senha nova do que o site recusou, ou com um que ele digita agora. */
export function useEntrarNoSite({
  api,
  p,
  d,
  confirmar,
  aoResponder,
}: {
  api: ApiAlice;
  p: Pedido;
  d: DadosNavegador & LoginsDoCofre;
  /** no celular, a digital antes de mandar; null desiste */
  confirmar?: () => Promise<Confirmado | null>;
  aoResponder: (r: RespostaPreencher) => void;
}) {
  const tem = new Set(d.campos.map((c) => c.chave));
  const doCofre = (d.do_cofre ?? []).filter((i) => i.situacao !== "venceu");
  const { recusado, parece, continua } = d;
  const [qual, setQual] = useState(doCofre[0]?.id ?? OUTRO_LOGIN);
  const [sempre, setSempre] = useState(false);
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [depois, setDepois] = useState<"vez" | "cofre">("vez");
  const [atualizar, setAtualizar] = useState(true);
  const [nome, setNome] = useState("");
  const [pasta, setPasta] = useState<string | null>(null);
  const [pastas, setPastas] = useState<PastaCofre[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const noCofre = depois === "cofre";
  useEffect(() => {
    if (!noCofre) return;
    api.cofre().then(
      (c) => setPastas(c.pastas),
      () => {},
    );
  }, [api, noCofre]);

  const comItem = !recusado && !continua && qual !== OUTRO_LOGIN;
  const pronto = comItem || (tem.has("senha") ? senha : usuario).length > 0;
  async function entrar() {
    if (!pronto || ocupado) return;
    setErro(null);
    const com = confirmar ? await confirmar() : {};
    if (!com) return;
    setOcupado(true);
    try {
      const r = await api.preencherLogin(p.id, {
        ...com,
        enviar: true,
        ...(comItem
          ? { item: qual, nao_perguntar: sempre }
          : {
              ...(tem.has("usuario") && usuario && { usuario }),
              ...(tem.has("senha") && senha && { senha }),
              ...(recusado ? { atualizar } : noCofre && { guardar: { nome: nome.trim(), pasta_id: pasta } }),
            }),
      });
      setSenha("");
      aoResponder(r);
    } catch (x) {
      setErro(frase(x));
    } finally {
      setOcupado(false);
    }
  }
  return {
    tem,
    doCofre,
    recusado,
    parece,
    continua,
    comItem,
    pronto: pronto && !ocupado,
    qual,
    setQual,
    sempre,
    setSempre,
    usuario,
    setUsuario,
    senha,
    setSenha,
    depois,
    setDepois,
    noCofre,
    atualizar,
    setAtualizar,
    nome,
    setNome,
    pasta,
    setPasta,
    pastas,
    erro,
    setErro: (x: unknown) => setErro(frase(x)),
    entrar,
    botao: recusado ? "Tentar de novo" : !comItem && noCofre && !continua ? "Guardar e entrar" : "Entrar",
  };
}

/** Um cartão embaixo de uma resposta: o clique muda o cartão e pode trazer outros. */
export function useCartoesGuardados(cartoes: CartaoGuardado[]) {
  const [lista, setLista] = useState(cartoes);
  const mudar = useCallback(
    (novo: CartaoGuardado, novos: CartaoGuardado[]) =>
      setLista((l) => [
        ...l.map((o) => (o.id === novo.id ? novo : o)),
        ...novos.filter((n) => !l.some((o) => o.id === n.id)),
      ]),
    [],
  );
  return [lista, mudar] as const;
}
export type ClicarNoCartao = (acao: string, c?: CliqueGuardado) => Promise<boolean>;
export function useCliqueNoCartao(
  api: ApiAlice,
  c: CartaoGuardado,
  aoMudar: (c: CartaoGuardado, novos: CartaoGuardado[]) => void,
  recarregar: () => void,
) {
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const clicar: ClicarNoCartao = async (acao, corpo) => {
    setErro(null);
    setOcupado(true);
    try {
      const r = await api.clicarGuardado(c.id, acao, corpo);
      aoMudar(r.cartao, r.novos);
      if (c.tipo === "escondido" || c.tipo === "ja_sabia" || acao === "proteger") recarregar();
      return true;
    } catch (e) {
      setErro(frase(e));
      return false;
    } finally {
      setOcupado(false);
    }
  };
  return { clicar, erro, ocupado };
}
