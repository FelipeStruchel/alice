import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { NomeDesenho } from "../../nucleo/desenhos";
import { type ConectorFora, frasesDaQueda, type QuedaConector } from "../../nucleo/ferramentas";
import { linhaDoInteiro, type PainelMexer } from "../../nucleo/mexer";
import { type EstadoPecaNav, estadoDaPeca, MB, type PecaNavegador, versaoCurta } from "../../nucleo/navegadorPeca";
import type { Conector, Pedido, ResumoNavegador, ResumoWhatsApp } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Desenho } from "../componentes/aprov";
import { estilos as base, T } from "../componentes/base";
import { Seta, Voltar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { lerOutro } from "../conversas/guarda";
import { cor, corDeFrente, fonte, tom } from "../tema";

const ddmm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const aviso = (m: number) => (m >= 1440 ? `${m / 1440} dia antes` : m >= 60 ? `${m / 60} h antes` : `${m} min antes`);

function VoltarPara({ rotulo, voltar }: { rotulo: string; voltar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={voltar} style={estilos.voltar}>
      <Voltar tamanho={22} cor={cor.ultramar} espessura={2} />
      <T style={estilos.voltarTexto}>{rotulo}</T>
    </Pressable>
  );
}

type Tom = "ok" | "warn" | "bad" | "neutro" | "andando";
const PONTO: Record<Tom, { fundo: string; borda?: string }> = {
  ok: { fundo: tom.pontoConcluida, borda: "#1E7B4B33" },
  andando: { fundo: tom.tracejado, borda: "#2A2EB033" },
  warn: { fundo: tom.pontoProposta },
  bad: { fundo: "#FF8A80" },
  neutro: { fundo: cor.linhaForte, borda: "#3A3F6333" },
};
type Marca = { letra: string; cor: keyof typeof corDeFrente };
type LinhaCel = {
  chave: string;
  marca: Marca;
  titulo: string;
  sub: string;
  /** cor do texto de baixo quando ele é o estado (ex.: "1 ação espera seu sim") */
  subCor?: string;
  ponto?: { tom: Tom; rotulo: string };
  botao?: { rotulo: string; onPress: () => void };
  seta?: boolean;
  onPress?: () => void;
  /** andamento do download no PC (0 a 1) */
  andamento?: number;
};

/** A linha do Mexer no PC: quantas pastas ela enxerga, ou até quando o PC inteiro fica ligado. */
function linhaDoMexer(p: PainelMexer, abrir: () => void, pcLigado: boolean): LinhaCel {
  const n = p.pastas.length;
  const pastas = n === 1 ? "1 pasta liberada" : n ? `${n} pastas liberadas` : "Nenhuma pasta liberada";
  return {
    chave: "mexer",
    marca: { letra: "P", cor: "azul" },
    titulo: "Mexer no PC",
    sub: p.inteiro.ligado ? linhaDoInteiro(p.inteiro) : pastas,
    ...(!p.ligado || !pcLigado
      ? { ponto: { tom: "neutro", rotulo: "Desligado" } }
      : p.inteiro.ligado
        ? { subCor: tom.ambar, seta: true }
        : { ponto: n ? { tom: "ok", rotulo: "Pronto" } : { tom: "neutro", rotulo: "Sem pastas" } }),
    onPress: abrir,
  };
}

const marcaDe = (c: Conector): Marca =>
  c.nome === "google-agenda"
    ? { letra: "A", cor: "azul" }
    : { letra: c.titulo.slice(0, 1).toUpperCase(), cor: "cinza" };

/** A linha do WhatsApp em Ligados (canvas "Alice: conectores", celular). */
function linhaDoZap(z: ResumoWhatsApp, abrir: () => void): LinhaCel | null {
  if (!z.configurado) return null;
  const ligadas = z.ligadas === 1 ? "1 conversa ligada" : `${z.ligadas} conversas ligadas`;
  const [t, texto]: [Tom, string] =
    z.conexao === "conectado"
      ? z.pausado
        ? ["warn", "Leitura pausada"]
        : ["ok", "Conectado"]
      : z.conexao === "vincular"
        ? ["warn", "Vincular de novo"]
        : z.conexao === "parado"
          ? ["bad", "Parado"]
          : ["neutro", "Desvinculado"];
  return {
    chave: "whatsapp",
    marca: { letra: "W", cor: "verde" },
    titulo: "WhatsApp",
    sub: t === "ok" ? ligadas : texto,
    ponto: { tom: t, rotulo: texto },
    onPress: abrir,
  };
}

/**
 * A linha do Navegador (canvas "Alice: navegador no app", celular). Os estados da peça (baixando, religando, não
 * religou, falta o Chrome, versão nova) passam na frente dos de sempre: pronto, ação esperando o seu sim, parado.
 */
function linhaDoNavegador(
  r: ResumoNavegador,
  pedidos: Pedido[],
  o: {
    abrir: () => void;
    abrirPedido: (p: Pedido) => void;
    abrirFila: () => void;
    retomar: () => void;
    tentar: () => void;
    resolverChrome: () => void;
    verVersao: () => void;
  },
  peca: EstadoPecaNav | null = null,
): LinhaCel | null {
  const base = { chave: "navegador", marca: { letra: "N", cor: "indigo" } as Marca, titulo: "Navegador" };
  switch (peca?.qual) {
    case "baixando":
      return {
        ...base,
        sub: `Baixando no PC, ${MB(peca.baixado)} de ${MB(peca.total)} MB`,
        subCor: "#2A2EB0",
        ponto: { tom: "andando", rotulo: "Baixando" },
        andamento: peca.total ? peca.baixado / peca.total : 0,
        onPress: o.abrir,
      };
    case "ligando":
      return { ...base, sub: "Ligando no PC", subCor: "#2A2EB0", ponto: { tom: "andando", rotulo: "Ligando" } };
    case "religando":
      return {
        ...base,
        sub: `Religando no PC, ${peca.tentativa} de ${peca.de}`,
        subCor: "#2A2EB0",
        ponto: { tom: "andando", rotulo: "Religando" },
        onPress: o.abrir,
      };
    case "nao_religou":
      return { ...base, sub: "Não religou no PC", subCor: cor.apagar, botao: { rotulo: "Tentar", onPress: o.tentar } };
    case "falta_chrome":
      return {
        ...base,
        sub: "Falta o Chrome no PC",
        subCor: tom.ambar,
        botao: { rotulo: "Resolver", onPress: o.resolverChrome },
        onPress: o.resolverChrome,
      };
    case "versao":
      return {
        ...base,
        sub: `A ${versaoCurta(peca.para)} espera você`,
        subCor: tom.ambar,
        seta: true,
        onPress: o.verVersao,
      };
    case "instalando_chrome":
      return {
        ...base,
        sub: `Instalando o Chrome no PC, ${MB(peca.baixado)} de ${MB(peca.total)} MB`,
        subCor: "#2A2EB0",
        ponto: { tom: "andando", rotulo: "Instalando o Chrome" },
        andamento: peca.total ? peca.baixado / peca.total : 0,
        onPress: o.resolverChrome,
      };
    case "senha_chrome":
      return { ...base, sub: "Falta a sua senha no PC", subCor: tom.ambar, seta: true, onPress: o.resolverChrome };
    case "nao_instalou_chrome":
      return {
        ...base,
        sub: "Não instalou o Chrome no PC",
        subCor: cor.apagar,
        botao: { rotulo: "Resolver", onPress: o.resolverChrome },
        onPress: o.resolverChrome,
      };
    case "disponivel":
      return null;
    default:
      break;
  }
  if (!r.instalado) return null;
  if (!r.online)
    return { ...base, sub: "Desligado no PC", ponto: { tom: "neutro", rotulo: "Desligado" }, onPress: o.abrir };
  if (r.parado)
    return {
      ...base,
      sub: "Parado por você",
      botao: { rotulo: "Retomar", onPress: o.retomar },
      onPress: o.abrir,
    };
  const esperando = pedidos.filter((p) => p.tipo === "navegador" && p.aba === "pendentes");
  if (esperando.length)
    return {
      ...base,
      sub: esperando.length === 1 ? "1 ação espera seu sim" : `${esperando.length} ações esperam seu sim`,
      subCor: tom.ambar,
      seta: true,
      onPress: esperando.length === 1 ? () => o.abrirPedido(esperando[0]) : o.abrirFila,
    };
  if (r.modo === "extensao" && r.conexao.estado === "conectando")
    return { ...base, sub: "Aprove no seu Chrome, no PC", subCor: tom.ambar, onPress: o.abrir };
  return { ...base, sub: "Pronto, abre quando precisar", ponto: { tom: "ok", rotulo: "Pronto" }, onPress: o.abrir };
}

/**
 * Conectores (a partir de Mais), em Ligados e Disponíveis como no desenho aprovado: o WhatsApp, o Navegador e os
 * plugins (hoje, o Google Agenda). Conectar o Google é feito no PC, nesta versão.
 */
export function Conectores({
  voltar,
  abrir,
  abrirWhatsApp,
  abrirNavegador,
  abrirPedido,
  abrirFila,
  ligarNavegador,
  resolverChrome,
  verVersaoNavegador,
  abrirHistorico,
  abrirSemPerguntar,
  abrirMexer,
}: {
  voltar: () => void;
  abrirHistorico: () => void;
  abrirSemPerguntar: () => void;
  abrirMexer: () => void;
  abrir: (nome: string) => void;
  abrirWhatsApp: () => void;
  abrirNavegador: () => void;
  abrirPedido: (p: Pedido) => void;
  abrirFila: () => void;
  ligarNavegador: () => void;
  resolverChrome: () => void;
  verVersaoNavegador: () => void;
}) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [lista, setLista] = useState<Conector[] | null>(null);
  const [zap, setZap] = useState<ResumoWhatsApp | null>(null);
  const [nav, setNav] = useState<ResumoNavegador | null>(null);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [peca, setPeca] = useState<PecaNavegador | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mexer, setMexer] = useState<PainelMexer | null>(null);
  const [liberadas, setLiberadas] = useState<number | null>(null);
  const [deFora, setDeFora] = useState<ConectorFora[]>([]);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  // com o PC desligado, as pastas da última vez continuam abrindo (dá para tirar um acesso)
  useEffect(() => {
    if (!pcLigado) void lerOutro<{ painel: PainelMexer }>("painel").then((c) => c && setMexer(c.painel));
  }, [pcLigado]);
  const estPeca = estadoDaPeca(peca, nav);
  const andando =
    !!estPeca && ["baixando", "ligando", "religando", "instalando_chrome", "senha_chrome"].includes(estPeca.qual);

  // A peça do navegador, do supervisor do PC; relida enquanto algo anda lá (baixando, ligando, religando).
  useEffect(() => {
    if (!pcLigado) return;
    const ler = () => api.pecaNavegador().then(setPeca, () => setPeca(null));
    ler();
    const t = setInterval(ler, andando ? 2000 : 15000);
    return () => clearInterval(t);
  }, [api, pcLigado, andando]);

  useEffect(() => {
    if (!pcLigado) return;
    api.conectores().then(setLista, (e) => setErro((e as Error).message));
    api.conectoresDeFora().then(setDeFora, () => setDeFora([]));
    api.painelMexer().then(setMexer, () => setMexer(null));
    api.regrasDela().then(
      (r) => setLiberadas(r.regras.length),
      () => setLiberadas(null),
    );
    api.whatsapp().then(setZap, () => setZap(null));
    api.navegador().then(setNav, () => setNav(null));
    api.aprovacoes("pendentes").then(
      (l) => setPedidos(l.itens),
      () => setPedidos([]),
    );
  }, [api, pcLigado]);

  const retomar = () =>
    api.retomarNavegador().then(setNav, (e) => setErro(`Não consegui retomar: ${(e as Error).message}`));

  /** Um conector que caiu: religando sozinho ou desligado por falha, com o botão. */
  const comQueda = (id: string, q: QuedaConector): Partial<LinhaCel> =>
    q.desligado
      ? {
          sub: "Desligado por falha",
          subCor: cor.apagar,
          ponto: undefined,
          botao: {
            rotulo: "Ligar de novo",
            onPress: () =>
              api.ligarDeNovo(id).then(
                (r) => {
                  setErro(r.ligou ? null : r.motivo);
                  api.conectores().then(setLista, () => {});
                  api.conectoresDeFora().then(setDeFora, () => {});
                },
                (e) => setErro((e as Error).message),
              ),
          },
        }
      : { sub: frasesDaQueda(q).estado, subCor: "#2A2EB0", ponto: { tom: "andando", rotulo: "Religando" } };

  const plugins = lista ?? [];
  const ligados: LinhaCel[] = [];
  if (mexer?.ligado || mexer?.pastas.length) ligados.push(linhaDoMexer(mexer, abrirMexer, pcLigado));
  const z = zap && linhaDoZap(zap, abrirWhatsApp);
  if (z) ligados.push(z);
  const tentar = () =>
    api.agirNaPecaNavegador("tentar").then(setPeca, (e) => setErro(`Não consegui: ${(e as Error).message}`));
  const n =
    nav &&
    linhaDoNavegador(
      nav,
      pedidos,
      {
        abrir: abrirNavegador,
        abrirPedido,
        abrirFila,
        retomar,
        tentar,
        resolverChrome,
        verVersao: verVersaoNavegador,
      },
      estPeca,
    );
  if (n) ligados.push(n);
  for (const c of plugins) {
    if (c.situacao === "conectado")
      ligados.push({
        chave: c.nome,
        marca: marcaDe(c),
        titulo: c.titulo,
        sub: c.nome === "google-agenda" ? "Compromissos" : "Pronto",
        ponto: { tom: "ok", rotulo: "Conectado" },
        onPress: () => abrir(c.nome),
        ...(c.queda ? comQueda(c.nome, c.queda) : {}),
      });
    else if (c.situacao === "reconectar")
      ligados.push({
        chave: c.nome,
        marca: marcaDe(c),
        titulo: c.titulo,
        sub: "Precisa reconectar",
        botao: { rotulo: "Reconectar", onPress: () => abrir(c.nome) },
        onPress: () => abrir(c.nome),
      });
  }
  for (const c of deFora)
    ligados.push({
      chave: `fora-${c.id}`,
      marca: { letra: c.titulo.slice(0, 1).toUpperCase(), cor: "cinza" },
      titulo: c.titulo,
      sub: "Fora do catálogo. Sempre pergunta.",
      ponto: { tom: "ok", rotulo: "Pronto" },
      ...(c.queda ? comQueda(c.id, c.queda) : {}),
      ...(c.mudou ? { sub: "Mudou. Confira no computador.", subCor: tom.ambar, ponto: undefined } : {}),
    });
  const disponiveis: LinhaCel[] = plugins
    .filter((c) => c.situacao === "desconectado")
    .map((c) => ({
      chave: c.nome,
      marca: marcaDe(c),
      titulo: c.titulo,
      sub: "Sua conta Google",
      botao: { rotulo: "Conectar", onPress: () => abrir(c.nome) },
      onPress: () => abrir(c.nome),
    }));
  if (estPeca?.qual === "disponivel") {
    const ligar = () =>
      estPeca.jaAqui
        ? api.agirNaPecaNavegador("ligar").then(setPeca, (e) => setErro(`Não consegui ligar: ${(e as Error).message}`))
        : ligarNavegador();
    disponiveis.unshift({
      chave: "navegador",
      marca: { letra: "N", cor: "indigo" },
      titulo: "Navegador",
      sub: "Abre sites e pesquisa por você",
      botao: { rotulo: "Ligar", onPress: ligar },
      onPress: ligar,
    });
  }

  return (
    <Tela>
      <ScrollView contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 16, paddingBottom: 24, gap: 10 }}>
        <VoltarPara rotulo="Mais" voltar={voltar} />
        <T accessibilityRole="header" style={[base.titulo, { marginTop: 4, paddingHorizontal: 4 }]}>
          Conectores
        </T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.nota}>{`Não consegui abrir: ${erro}`}</T>}
        {liberadas !== null && (
          <View style={estilos.secaoCon}>
            <Atalho
              icone="shield"
              titulo="O que ela faz sem perguntar"
              sub={liberadas === 1 ? "1 coisa liberada" : liberadas ? `${liberadas} coisas liberadas` : "Nada liberado"}
              aoTocar={abrirSemPerguntar}
              primeiro
            />
            <Atalho
              icone="historico"
              titulo="O que a Alice fez"
              sub="Cada ação e quem pediu"
              aoTocar={abrirHistorico}
            />
          </View>
        )}
        {ligados.length > 0 && <Secao titulo={`Ligados · ${ligados.length}`} linhas={ligados} />}
        {disponiveis.length > 0 && <Secao titulo={`Disponíveis · ${disponiveis.length}`} linhas={disponiveis} />}
      </ScrollView>
    </Tela>
  );
}

function Atalho({
  icone,
  titulo,
  sub,
  aoTocar,
  primeiro,
}: {
  primeiro?: boolean;
  icone: NomeDesenho;
  titulo: string;
  sub: string;
  aoTocar: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulo}
      onPress={aoTocar}
      style={[estilos.linhaCon, primeiro && { borderTopWidth: 0 }]}
    >
      <View style={[estilos.marca, { backgroundColor: corDeFrente.indigo.fundo }]}>
        <Desenho n={icone} t={20} c={corDeFrente.indigo.letra} e={1.9} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T style={estilos.nomeCon}>{titulo}</T>
        <T style={estilos.subCon}>{sub}</T>
      </View>
      <Seta tamanho={18} cor={cor.nevoa} />
    </Pressable>
  );
}

function Secao({ titulo, linhas }: { titulo: string; linhas: LinhaCel[] }) {
  return (
    <View style={estilos.secaoCon} accessibilityLabel={titulo.split(" · ")[0]}>
      <T accessibilityRole="header" style={estilos.secaoTitulo}>
        {titulo}
      </T>
      {linhas.map((l) => (
        <Pressable
          key={l.chave}
          accessibilityRole="button"
          accessibilityLabel={`${l.titulo}, ${l.ponto ? l.ponto.rotulo : l.sub}`}
          onPress={l.onPress}
          style={estilos.linhaCon}
        >
          <View style={[estilos.marca, { backgroundColor: corDeFrente[l.marca.cor].fundo }]}>
            <T style={[estilos.marcaLetra, { color: corDeFrente[l.marca.cor].letra }]}>{l.marca.letra}</T>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T style={estilos.nomeCon}>{l.titulo}</T>
            <T style={[estilos.subCon, l.subCor ? { color: l.subCor } : null]}>{l.sub}</T>
            {l.andamento !== undefined && (
              <View
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: Math.round(l.andamento * 100) }}
                style={estilos.trilho}
              >
                <View style={[estilos.barra, { width: `${Math.min(100, Math.round(l.andamento * 100))}%` }]} />
              </View>
            )}
          </View>
          {l.botao && (
            <Pressable accessibilityRole="button" onPress={l.botao.onPress} style={estilos.botaoCon}>
              <T style={estilos.botaoConTexto}>{l.botao.rotulo}</T>
            </Pressable>
          )}
          {l.ponto && !l.botao && (
            <View
              accessibilityLabel={l.ponto.rotulo}
              style={[
                estilos.pontoCon,
                { backgroundColor: PONTO[l.ponto.tom].fundo },
                PONTO[l.ponto.tom].borda
                  ? { borderWidth: 2, borderColor: PONTO[l.ponto.tom].borda, width: 14, height: 14, borderRadius: 7 }
                  : null,
              ]}
            />
          )}
          {l.seta && <Seta tamanho={18} cor={cor.nevoa} />}
        </Pressable>
      ))}
    </View>
  );
}

function Linha({ rotulo, sub, valor, ultimo }: { rotulo: string; sub?: string; valor: string; ultimo?: boolean }) {
  return (
    <View style={[estilos.linha, !ultimo && estilos.divisa]}>
      <View style={{ flex: 1 }}>
        <T style={estilos.rotulo}>{rotulo}</T>
        {sub ? <T style={estilos.sub}>{sub}</T> : null}
      </View>
      <T style={estilos.valor}>{valor}</T>
    </View>
  );
}

/** Um conector por dentro (hoje, o Google Agenda): ver e desconectar. */
export function ConectorAgenda({ nome, voltar }: { nome: string; voltar: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [c, setC] = useState<Conector | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(() => {
    api.conector(nome).then(
      (r) => {
        setC(r);
        setErro(null);
      },
      (e) => setErro((e as Error).message),
    );
  }, [api, nome]);

  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);

  const desconectar = () =>
    Alert.alert(
      `Desconectar o ${c?.titulo ?? "conector"}?`,
      "A Alice para de marcar e de ver a sua agenda. O acesso sai do cofre do PC e o Google é avisado. Os eventos que ela já criou continuam na agenda.",
      [
        { text: "Manter", style: "cancel" },
        {
          text: "Desconectar",
          style: "destructive",
          onPress: async () => {
            try {
              await api.desconectar(nome);
              carregar();
            } catch (e) {
              setErro((e as Error).message);
            }
          },
        },
      ],
    );

  const conectado = c?.situacao === "conectado";
  const reconectar = c?.situacao === "reconectar";
  return (
    <Tela>
      <ScrollView contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}>
        <VoltarPara rotulo="Conectores" voltar={voltar} />
        <T accessibilityRole="header" style={[base.titulo, { marginTop: -10, paddingHorizontal: 4 }]}>
          {c?.titulo ?? "Google Agenda"}
        </T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.nota}>{`Não consegui abrir: ${erro}`}</T>}
        {c && (
          <View style={[estilos.cartao, { flexDirection: "row", alignItems: "center", gap: 14 }]}>
            <View
              style={[
                estilos.ponto,
                { backgroundColor: conectado ? "#2FA868" : reconectar ? "#E0A21B" : cor.linhaForte },
              ]}
            />
            <View style={{ flex: 1 }}>
              <T style={estilos.estadoTitulo}>
                {conectado ? "Conectado" : reconectar ? "Precisa conectar de novo" : "Desconectado"}
              </T>
              <T style={estilos.estadoTexto}>
                {conectado
                  ? `${c.conta ? `${c.conta}, desde` : "Desde"} ${ddmm.format(new Date(c.conectado_em))}. Renova sozinho.`
                  : reconectar
                    ? "O Google não aceitou mais o acesso."
                    : "A Alice ainda não marca nem vê a sua agenda."}
              </T>
            </View>
          </View>
        )}
        {c && conectado && (
          <>
            <View style={estilos.grupo}>
              <Linha rotulo="Eventos só seus" sub="A Alice marca direto" valor="Sem perguntar" />
              <Linha rotulo="Convites" sub="Vão para Aprovações" valor="Com o seu sim" />
              <Linha rotulo="Aviso padrão" valor={aviso(c.preferencias.lembrete_minutos)} />
              <Linha
                rotulo="Agenda"
                valor={c.preferencias.calendario === "primary" ? "Principal" : c.preferencias.calendario}
                ultimo
              />
            </View>
            {c.atividade[0] && (
              <View style={[estilos.cartao, { gap: 6 }]}>
                <T style={estilos.rotuloSecao}>Última ação</T>
                <T style={estilos.corpo}>{c.atividade[0].texto}</T>
              </View>
            )}
            <Pressable accessibilityRole="button" onPress={desconectar} style={estilos.perigo}>
              <T style={estilos.perigoTexto}>Desconectar</T>
            </Pressable>
          </>
        )}
        {c && !conectado && (
          <>
            <View style={[estilos.cartao, { gap: 6 }]}>
              <T style={estilos.subtitulo}>Termine no PC</T>
              <T style={estilos.corpo}>
                Na primeira versão, conectar o Google é feito no navegador do PC: abra a Alice no PC, vá em Conectores e
                toque em Conectar Google Agenda. A chave de acesso fica no PC e nunca passa pelo celular.
              </T>
            </View>
            <T style={estilos.nota}>
              Se o Google recusar o acesso depois, esta tela mostra “Precisa conectar de novo”, e o caminho é o mesmo.
            </T>
          </>
        )}
      </ScrollView>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  voltar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -8,
    alignSelf: "flex-start",
  },
  voltarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  grupo: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, overflow: "hidden" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 56,
  },
  divisa: { borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  icone: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: cor.linhaSuave,
    alignItems: "center",
    justifyContent: "center",
  },
  nome: { fontSize: 15, fontFamily: fonte.sansForte },
  sub: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  selo: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 2 },
  seloTexto: { fontSize: 13, fontFamily: fonte.sansForte },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  ponto: { width: 12, height: 12, borderRadius: 6 },
  secaoCon: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingTop: 14,
    paddingBottom: 2,
    paddingHorizontal: 16,
  },
  secaoTitulo: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio, marginBottom: 4 },
  linhaCon: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: cor.linhaSuave,
    minHeight: 60,
  },
  marca: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  marcaLetra: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 22 },
  nomeCon: { fontSize: 16, fontFamily: fonte.sansForte },
  subCon: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  pontoCon: { width: 10, height: 10, borderRadius: 5 },
  trilho: { marginTop: 8, height: 6, borderRadius: 3, backgroundColor: "#E6E7FB", overflow: "hidden" },
  barra: { height: 6, backgroundColor: cor.ultramar },
  botaoCon: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
  },
  botaoConTexto: { fontSize: 13, fontFamily: fonte.sansForte, color: cor.tinta },
  estadoTitulo: { fontSize: 18, fontFamily: fonte.sansForte },
  estadoTexto: { marginTop: 2, fontSize: 14, lineHeight: 20, color: cor.apoio },
  linha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 44,
  },
  rotulo: { fontSize: 15, fontFamily: fonte.sansMedia },
  valor: { fontSize: 15, fontFamily: fonte.sansForte },
  rotuloSecao: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  subtitulo: { fontSize: 16, fontFamily: fonte.sansForte },
  corpo: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  nota: { marginHorizontal: 4, fontSize: 13, lineHeight: 20, color: cor.nevoa },
  perigo: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  perigoTexto: { color: cor.apagar, fontSize: 15, fontFamily: fonte.sansForte },
});
