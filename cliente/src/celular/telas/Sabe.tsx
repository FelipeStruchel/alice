/** O que a Alice sabe no celular (dentro de Mais): quadros 13 a 23 do canvas "Alice: o que a Alice sabe". A lista mora
 * no PC: sem ele, a tela diz isso e espera. */
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { chaveDoBloco, type Sabe, useSabe } from "../../comum/useSabe";
import {
  agruparSabe,
  type BlocoZap,
  type CampoFiltro,
  daConversa,
  desdeQuando,
  diaSabe,
  doDia,
  type EscolhaSabe,
  escolhaDoFiltro,
  FORA_DA_LISTA,
  horaCurta,
  horaNoGrupo,
  ICONE_DA_ORIGEM,
  type LembrancaSabe,
  type LinhaSabe,
  lembrancaLimpa,
  lerDia,
  NOME_SABE,
  type NomeDesenho,
  nadaNoFiltro,
  naoAchei,
  ofertaDeTodas,
  opcoesDoFiltro,
  type PedidoEsquecer,
  periodoDoBloco,
  quandoSabe,
  quemDisse,
  RESULTADOS_NO_FIM,
  ROTULO_FILTRO,
  realcar,
  SEM_FILTROS,
  SO_PALAVRAS_NO_CELULAR,
  soDeUmaConversa,
  valorDoQuando,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Desenho } from "../componentes/aprov";
import { estilos as base, T } from "../componentes/base";
import { Caixa, VoltarPara } from "../componentes/frentes";
import { Alerta, Campo, Folha } from "../componentes/lembretes";
import {
  type AbrirConversa,
  Aviso,
  BarraDoSabe,
  Corrigida,
  FolhaDaLembranca,
  FolhaDeVarias,
  FolhaEsquecendo,
  linkDoSabe,
  type ModoFolha,
  NaoAbriu,
  TireiASenha,
  textoDoAviso,
} from "../componentes/sabe";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { AbasSabe } from "../guardados/Dados";
import { cor, fonte } from "../tema";

type Props = {
  /** quem veio da busca de conversas traz a palavra */
  busca?: string;
  voltar: () => void;
  abrirConversa: AbrirConversa;
  novaConversa: () => void;
  escolherConversas: () => void;
  abrirCofre: () => void;
  verDados: (busca?: string) => void;
  /** escolhendo várias, a barra de baixo toma o lugar das abas */
  aoEscolher: (escolhendo: boolean) => void;
};

export function TelaSabe({
  busca,
  voltar,
  abrirConversa,
  novaConversa,
  escolherConversas,
  abrirCofre,
  verDados,
  aoEscolher,
}: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const s = useSabe(api, { filtros: SEM_FILTROS, busca }, (t) => AccessibilityInfo.announceForAccessibility(t));
  const [folha, setFolha] = useState<{ l: LembrancaSabe; modo: ModoFolha } | null>(null);
  const [varias, setVarias] = useState<PedidoEsquecer | null>(null);
  const [filtro, setFiltro] = useState<CampoFiltro | null>(null);
  const [grupo, setGrupo] = useState<BlocoZap | null>(null);
  const [andamentoFechado, setAndamentoFechado] = useState<string | null>(null);
  const pcDesligado = estado.tipo === "pronto" && !estado.pcLigado;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  const agora = new Date();
  const { lista, selecionando, recarregar, sairDaSelecao } = s;

  // O PC voltou: lê de novo. Na primeira vez a lista já está sendo lida.
  const antes = useRef(pcLigado);
  useEffect(() => {
    if (pcLigado && !antes.current) recarregar();
    antes.current = pcLigado;
  }, [pcLigado, recarregar]);

  useEffect(() => {
    aoEscolher(selecionando);
    return () => aoEscolher(false);
  }, [selecionando, aoEscolher]);

  // O voltar do aparelho fecha primeiro o que está por cima da lista.
  const dentro = !!grupo || selecionando;
  useEffect(() => {
    if (!dentro) return;
    const b = BackHandler.addEventListener("hardwareBackPress", () => {
      if (selecionando) sairDaSelecao();
      else setGrupo(null);
      return true;
    });
    return () => b.remove();
  }, [dentro, selecionando, sairDaSelecao]);

  async function perguntar(escolha: EscolhaSabe, da?: string) {
    try {
      setVarias({ escolha, da, previa: await api.previaSabe(escolha) });
    } catch {
      s.mostrarBarra({ texto: "Não consegui abrir a pergunta agora. Tente de novo." });
    }
  }
  const abrir = (l: LembrancaSabe) => setFolha({ l, modo: "ver" });

  if (pcDesligado)
    return (
      <Tela>
        <Topo voltar={voltar} />
        <Abas verDados={verDados} />
        <View style={e.corpo}>
          <View style={e.desligado} accessibilityRole="alert">
            <T style={{ color: cor.branco, fontFamily: fonte.sansForte }}>O PC de casa está desligado</T>
            <T style={{ color: "#D6D8F0", fontSize: 15, lineHeight: 22.5 }}>
              O que eu sei fica guardado nele, e não no celular. Ligue o PC para ver, corrigir ou esquecer.
            </T>
          </View>
          <Btn
            rotulo="Tentar de novo"
            tipo="secundario"
            style={{ alignSelf: "flex-start" }}
            onPress={() => canal.tentarAgora()}
          />
        </View>
      </Tela>
    );

  const vazio = !!lista && !lista.tudo && !s.comFiltro;
  return (
    <Tela>
      {grupo && (
        <Grupo
          key={chaveDoBloco(grupo)}
          b={grupo}
          s={s}
          voltar={() => setGrupo(null)}
          abrir={abrir}
          abrirCofre={abrirCofre}
          pegar={() => api.diaSabe(grupo.conversa.id, grupo.dia, s.filtros)}
          aoEsquecer={() => perguntar({ blocos: [{ conversa: grupo.conversa.id, dia: grupo.dia }], filtro: s.filtros })}
        />
      )}
      <ScrollView
        style={grupo ? { display: "none" } : { flex: 1 }}
        contentContainerStyle={{ paddingBottom: s.barra || selecionando ? 96 : 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <Topo
          voltar={selecionando ? undefined : voltar}
          acao={
            selecionando
              ? { rotulo: "Cancelar", aoTocar: sairDaSelecao }
              : s.linhas.length
                ? { rotulo: "Selecionar", aoTocar: s.selecionar }
                : undefined
          }
        />
        {!selecionando && <Abas verDados={verDados} />}
        {!vazio && (
          <View style={{ paddingHorizontal: 16, marginTop: 14 }}>
            <Procurar valor={s.busca} aoMudar={s.procurar} />
            <Filtros s={s} agora={agora} abrir={setFiltro} />
          </View>
        )}
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        <View style={e.corpo}>
          {s.falta && (
            <Aviso tom="bad">
              <T style={textoDoAviso("bad")}>
                <T style={[textoDoAviso("bad"), { fontFamily: fonte.sansForte }]}>
                  {`Esqueci ${s.falta.feitas}. ${s.falta.ids.length === 1 ? "Faltou 1." : `Faltaram ${s.falta.ids.length}.`}`}
                </T>
                {" Elas continuam guardadas."}
              </T>
              <Btn
                rotulo={s.falta.ids.length === 1 ? "Tentar com ela" : `Tentar com as ${s.falta.ids.length}`}
                tipo="secundario"
                onPress={() =>
                  s.falta && s.esquecer({ escolha: { ids: s.falta.ids }, da: s.falta.da }, false).catch(() => {})
                }
              />
            </Aviso>
          )}
          {s.resultado?.so_palavras && (
            <Aviso tom="warn" icone="search">
              <T style={textoDoAviso("warn")}>{SO_PALAVRAS_NO_CELULAR}</T>
            </Aviso>
          )}
          {selecionando && <TodasAsDoFiltro s={s} agora={agora} />}
          {vazio ? (
            <Vazio novaConversa={novaConversa} escolherConversas={escolherConversas} />
          ) : (
            <Miolo s={s} agora={agora} abrir={abrir} abrirGrupo={setGrupo} abrirCofre={abrirCofre} />
          )}
          {lista && !s.busca.trim() && lista.vazias > 0 && !lista.proxima && !selecionando && (
            <Vazias
              s={s}
              n={lista.vazias}
              agora={agora}
              abrir={(l) => setFolha({ l, modo: "esquecer" })}
              aoEsquecerTodas={() => perguntar({ vazias: true, filtro: s.filtros })}
            />
          )}
        </View>
      </ScrollView>

      {selecionando && (
        <View accessibilityLabel="Selecionadas" style={e.selecionadas}>
          <T accessibilityLiveRegion="polite" style={e.selecionadasTexto}>
            {s.marcadas === 0
              ? "Marque o que eu devo esquecer"
              : s.marcadas === 1
                ? "1 selecionada"
                : `${s.marcadas.toLocaleString("pt-BR")} selecionadas`}
          </T>
          <Btn
            rotulo="Esquecer"
            style={{ backgroundColor: cor.apagar }}
            disabled={!s.marcadas}
            onPress={() =>
              perguntar(
                s.escolha,
                s.selecao.tudo && soDeUmaConversa(s.filtros)
                  ? daConversa(escolhaDoFiltro("de", s.filtros, s.opcoes, agora))
                  : undefined,
              )
            }
          />
        </View>
      )}
      {s.barra && !selecionando && <BarraDoSabe barra={s.barra} aoFechar={s.fecharBarra} />}
      {filtro && <FolhaDoFiltro s={s} campo={filtro} aoFechar={() => setFiltro(null)} />}
      {folha && (
        <FolhaDaLembranca
          key={folha.l.id}
          api={api}
          l={folha.l}
          modo={folha.modo}
          abrirConversa={abrirConversa}
          corrigir={(l, t) => s.corrigir(l.id, t, "Corrigido.")}
          voltarAntiga={(l) => s.voltar(l.id)}
          esquecer={(ids, c) => s.esquecer({ escolha: { ids } }, c)}
          aoFechar={() => setFolha(null)}
        />
      )}
      {varias && (
        <FolhaDeVarias
          p={varias}
          aoFechar={() => setVarias(null)}
          esquecer={async (c) => {
            await s.esquecer(varias, c);
            setGrupo(null);
          }}
        />
      )}
      {s.apagando && !varias && andamentoFechado !== s.apagando.andamento.id && (
        <FolhaEsquecendo a={s.apagando} aoFechar={() => setAndamentoFechado(s.apagando?.andamento.id ?? null)} />
      )}
    </Tela>
  );
}

function Topo({ voltar, acao }: { voltar?: () => void; acao?: { rotulo: string; aoTocar: () => void } }) {
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>
        {voltar && <VoltarPara rotulo="Mais" voltar={voltar} />}
        {acao && (
          <Pressable accessibilityRole="button" onPress={acao.aoTocar} style={e.acao}>
            <T style={e.acaoTexto}>{acao.rotulo}</T>
          </Pressable>
        )}
      </View>
      <T accessibilityRole="header" style={[base.titulo, { paddingHorizontal: 4 }]}>
        {NOME_SABE}
      </T>
    </View>
  );
}

const Abas = ({ verDados }: { verDados: () => void }) => (
  <View style={{ paddingHorizontal: 20 }}>
    <AbasSabe qual="lembrancas" aoMudar={() => verDados()} />
  </View>
);

function Procurar({
  valor,
  aoMudar,
  rotulo = "Procurar no que eu sei",
}: {
  valor: string;
  aoMudar: (v: string) => void;
  rotulo?: string;
}) {
  const [focado, setFocado] = useState(false);
  return (
    <View style={[e.procura, focado && { borderColor: cor.ultramar }]}>
      <Desenho n="search" t={20} c={cor.nevoa} e={2} />
      <TextInput
        value={valor}
        onChangeText={aoMudar}
        accessibilityLabel={rotulo}
        placeholder={rotulo}
        placeholderTextColor={cor.nevoa}
        returnKeyType="search"
        autoCorrect={false}
        maxLength={300}
        onFocus={() => setFocado(true)}
        onBlur={() => setFocado(false)}
        style={e.procuraCampo}
      />
      {!!valor && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Limpar a busca"
          onPress={() => aoMudar("")}
          style={e.procuraLimpar}
        >
          <Desenho n="x" t={18} c={cor.nevoa} e={2} />
        </Pressable>
      )}
    </View>
  );
}

const CAMPOS: CampoFiltro[] = ["de", "quem", "frente", "quando"];

/** Os filtros numa fila que rola de lado. O que está ligado vem primeiro, com Limpar logo depois. */
function Filtros({ s, agora, abrir }: { s: Sabe; agora: Date; abrir: (c: CampoFiltro) => void }) {
  const itens = CAMPOS.map((c) => ({ c, escolha: escolhaDoFiltro(c, s.filtros, s.opcoes, agora) }));
  const botao = ({ c, escolha }: (typeof itens)[number]) => (
    <Pressable
      key={c}
      accessibilityRole="button"
      accessibilityLabel={escolha ? `${ROTULO_FILTRO[c]}: ${escolha}` : ROTULO_FILTRO[c]}
      onPress={() => abrir(c)}
      style={[e.filtro, !!escolha && { backgroundColor: "#E6E7FB", borderColor: "#A9ADFF" }]}
    >
      <T style={[e.filtroTexto, !!escolha && { color: "#2A2EB0" }]}>{escolha || ROTULO_FILTRO[c]}</T>
      <Desenho n="down" t={16} c={escolha ? "#2A2EB0" : cor.tinta} e={2.2} />
    </Pressable>
  );
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginTop: 10, marginHorizontal: -16 }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
    >
      {itens.filter((x) => x.escolha).map(botao)}
      {s.comFiltro && (
        <Btn rotulo="Limpar" tipo="texto" style={{ paddingHorizontal: 8 }} onPress={() => s.filtrar(SEM_FILTROS)} />
      )}
      {itens.filter((x) => !x.escolha).map(botao)}
    </ScrollView>
  );
}

function FolhaDoFiltro({ s, campo, aoFechar }: { s: Sabe; campo: CampoFiltro; aoFechar: () => void }) {
  const agora = new Date();
  const { filtros, opcoes } = s;
  const valor = campo === "quando" ? valorDoQuando(filtros, agora) : filtros[campo];
  const [nome, setNome] = useState("");
  const [datas, setDatas] = useState(valor === "datas");
  const todas = opcoesDoFiltro(campo, opcoes);
  const q = nome.trim().toLowerCase();
  const itens = q ? todas.filter((x) => x.nome.toLowerCase().includes(q)) : todas;
  const semNumeros = !!s.busca.trim();
  function escolher(v: string) {
    if (v === "datas") return setDatas(true);
    s.filtrar(
      campo === "quando" ? { ...filtros, desde: desdeQuando(v, new Date()), ate: "" } : { ...filtros, [campo]: v },
    );
    aoFechar();
  }
  return (
    <Folha titulo={ROTULO_FILTRO[campo]} aoFechar={aoFechar}>
      <T accessibilityRole="header" style={{ fontSize: 20, fontFamily: fonte.sansForte }}>
        {ROTULO_FILTRO[campo]}
      </T>
      {campo === "quem" && todas.length > 7 && <Procurar rotulo="Procurar um nome" valor={nome} aoMudar={setNome} />}
      <View style={e.cartao} accessibilityRole="radiogroup">
        {itens.map((x, i) => {
          const on = datas ? x.valor === "datas" : x.valor === valor;
          return (
            <Pressable
              key={x.valor}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => escolher(x.valor)}
              style={[e.opcao, i > 0 && e.divisa, x.recuo && { paddingLeft: 34 }]}
            >
              <T style={[{ flex: 1 }, on && { fontFamily: fonte.sansForte }]}>{x.nome}</T>
              {x.n !== undefined && !semNumeros && (
                <T style={{ fontSize: 14, color: cor.nevoa }}>{x.n.toLocaleString("pt-BR")}</T>
              )}
              {on && <Desenho n="check" t={18} c={cor.ultramar} e={2.4} />}
            </Pressable>
          );
        })}
      </View>
      {datas && (
        <Datas
          s={s}
          aoUsar={(desde, ate) => {
            s.filtrar({ ...filtros, desde, ate });
            aoFechar();
          }}
        />
      )}
    </Folha>
  );
}

const emCampo = (iso: string) => {
  const d = new Date(doDia(iso));
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
};

function Datas({ s, aoUsar }: { s: Sabe; aoUsar: (desde: string, ate: string) => void }) {
  const [desde, setDesde] = useState(s.filtros.desde && emCampo(s.filtros.desde));
  const [ate, setAte] = useState(s.filtros.ate && emCampo(s.filtros.ate));
  const agora = new Date();
  const [d, a] = [lerDia(desde, agora), lerDia(ate, agora)];
  const erro = (texto: string, lido: string | null) =>
    texto.trim() && lido === null ? { texto: null, erro: "Não entendi essa data. Escreva como 22/12." } : undefined;
  const trocadas = !!d && !!a && d > a;
  return (
    <View style={{ gap: 14 }}>
      <Campo rotulo="De" valor={desde} aoMudar={setDesde} leitura={erro(desde, d)} focar />
      <Campo rotulo="Até" valor={ate} aoMudar={setAte} leitura={erro(ate, a)} />
      {trocadas && <Alerta texto="A primeira data precisa vir antes da segunda." />}
      <Btn
        rotulo="Usar estas datas"
        disabled={d === null || a === null || trocadas || (!d && !a)}
        onPress={() => aoUsar(d ?? "", a ?? "")}
      />
    </View>
  );
}

// ------------------------------------------------------------------ a lista

function Meta({ n, t }: { n: NomeDesenho; t: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
      <View style={{ marginTop: 2 }}>
        <Desenho n={n} t={16} c={cor.nevoa} e={1.9} />
      </View>
      <T style={{ flex: 1, fontSize: 14, lineHeight: 19.6, color: cor.nevoa }}>{t}</T>
    </View>
  );
}

function Linha({
  acao = "Abrir",
  rotulo,
  primeira,
  acesa,
  marcada,
  aoTocar,
  children,
}: {
  /** o que o toque faz, para quem ouve a tela */
  acao?: string;
  rotulo: string;
  primeira: boolean;
  acesa?: boolean;
  /** undefined: não está escolhendo várias */
  marcada?: boolean;
  aoTocar: () => void;
  children: React.ReactNode;
}) {
  const escolhendo = marcada !== undefined;
  return (
    <Pressable
      accessibilityRole={escolhendo ? "checkbox" : "button"}
      accessibilityLabel={`${escolhendo ? "Selecionar" : acao}: ${rotulo}`}
      accessibilityState={escolhendo ? { checked: marcada } : undefined}
      onPress={aoTocar}
      style={[e.linha, !primeira && e.divisa, acesa && { backgroundColor: "#FFFBEA" }]}
    >
      {escolhendo && <Caixa marcada={marcada} />}
      <View style={{ flex: 1, gap: 4 }}>{children}</View>
      {!escolhendo && (
        <View style={{ alignSelf: "center" }}>
          <Desenho n="chev" t={17} c="#8E92B8" e={2} />
        </View>
      )}
    </Pressable>
  );
}

function Uma({
  s,
  l,
  primeira,
  solta,
  vazia,
  termo,
  agora,
  abrir,
}: {
  s: Sabe;
  l: LembrancaSabe;
  primeira: boolean;
  /** fora de Hoje e Ontem a data vai inteira */
  solta?: boolean;
  /** as que não contam nada: em cinza, e o toque só pergunta se é para esquecer */
  vazia?: boolean;
  termo?: string;
  agora: Date;
  abrir: (l: LembrancaSabe) => void;
}) {
  const texto = lembrancaLimpa(l.texto);
  const quando = solta ? quandoSabe(l.em, agora) : horaNoGrupo(l.em, agora);
  return (
    <Linha
      acao={vazia ? "Esquecer" : undefined}
      rotulo={texto.slice(0, 60)}
      primeira={primeira}
      acesa={s.acesa === l.id}
      marcada={s.selecionando ? s.selecao.tudo || s.selecao.ids.has(l.id) : undefined}
      aoTocar={() => (s.selecionando ? s.marcarUma(l.id) : abrir(l))}
    >
      <T numberOfLines={3} style={[e.texto, vazia && { color: cor.nevoa }]}>
        {termo
          ? realcar(texto, termo).map((p, i) =>
              p.marcado ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: pedaços de um texto fixo, na ordem
                <T key={i} style={[e.texto, { backgroundColor: "#FFF1B8" }]}>
                  {p.texto}
                </T>
              ) : (
                p.texto
              ),
            )
          : texto}
      </T>
      <Meta
        n={ICONE_DA_ORIGEM[l.de]}
        t={[`${quemDisse(l.quem)}, ${quando}`, ...l.frentes.map((f) => f.nome)].join(" · ")}
      />
      {l.corrigida_em && <Corrigida em={l.corrigida_em} agora={agora} />}
    </Linha>
  );
}

type PropsMiolo = {
  s: Sabe;
  agora: Date;
  abrir: (l: LembrancaSabe) => void;
  abrirGrupo: (b: BlocoZap) => void;
  abrirCofre: () => void;
};

function Miolo({ s, agora, abrir, abrirGrupo, abrirCofre }: PropsMiolo) {
  const { lista, resultado } = s;
  const q = s.busca.trim();
  if (q && s.buscaFalhou)
    return (
      <View accessibilityRole="alert" style={{ gap: 10, paddingHorizontal: 4 }}>
        <T style={e.nada}>Não consegui procurar agora</T>
        <T style={e.apoio}>Nada se perdeu: tudo continua guardado no PC.</T>
        <Btn rotulo="Tentar de novo" tipo="secundario" style={{ alignSelf: "flex-start" }} onPress={s.recarregar} />
      </View>
    );
  if (s.naoAbriu && !lista)
    return (
      <Aviso tom="bad">
        <T style={textoDoAviso("bad")}>
          <T style={[textoDoAviso("bad"), { fontFamily: fonte.sansForte }]}>Não consegui abrir a lista.</T>
          {" Nada se perdeu: tudo continua guardado no PC."}
        </T>
        <Btn rotulo="Tentar de novo" tipo="secundario" onPress={s.recarregar} />
      </Aviso>
    );
  if (!lista || (q && !resultado)) return <Ossos />;
  if (q && resultado) {
    const n = resultado.itens.length;
    if (!n)
      return (
        <View style={{ gap: 10, paddingHorizontal: 4 }}>
          <T accessibilityRole="header" style={e.nada}>
            {naoAchei(resultado.de, s.filtros, s.opcoes, agora)}
          </T>
          <T style={e.apoio}>Pode ser que você ainda não tenha me contado, ou que esteja em outro lugar.</T>
          <View style={{ flexDirection: "row", gap: 4 }}>
            {s.comFiltro && <Btn rotulo="Procurar em tudo" onPress={() => s.filtrar(SEM_FILTROS)} />}
            <Btn
              rotulo="Limpar a busca"
              tipo="texto"
              style={{ paddingHorizontal: 10 }}
              onPress={() => s.procurar("")}
            />
          </View>
        </View>
      );
    return (
      <>
        <Secao titulo={n === 1 ? "1 resultado" : `${n} resultados`}>
          {resultado.itens.map((l, i) => (
            <Uma key={l.id} s={s} l={l} primeira={!i} solta termo={resultado.de} agora={agora} abrir={abrir} />
          ))}
        </Secao>
        <DepoisDeCorrigir s={s} ids={resultado.itens.map((x) => x.id)} {...{ agora, abrir, abrirCofre }} />
        {resultado.cortou && <T style={e.pe}>{RESULTADOS_NO_FIM}</T>}
      </>
    );
  }
  if (!lista.linhas.length)
    return (
      <View style={{ gap: 10, alignItems: "flex-start", paddingHorizontal: 4 }}>
        <T accessibilityRole="header" style={e.nada}>
          {nadaNoFiltro(s.filtros, s.opcoes, agora)}
        </T>
        <Btn rotulo="Limpar filtros" tipo="secundario" onPress={() => s.filtrar(SEM_FILTROS)} />
      </View>
    );
  return (
    <>
      {agruparSabe<LinhaSabe>(lista.linhas, agora).map((g) => (
        <View key={g.nome} style={{ gap: 12 }}>
          <Secao titulo={g.nome}>
            {g.linhas.map((x, i) =>
              x.tipo === "whatsapp" ? (
                <Linha
                  key={chaveDoBloco(x)}
                  rotulo={x.conversa.nome}
                  primeira={!i}
                  marcada={s.selecionando ? s.selecao.tudo || s.selecao.blocos.has(chaveDoBloco(x)) : undefined}
                  aoTocar={() => (s.selecionando ? s.marcarBloco(x) : abrirGrupo(x))}
                >
                  <T style={[e.texto, { fontFamily: fonte.sansForte }]}>{x.conversa.nome}</T>
                  <Meta n="zap" t={`${x.n} mensagens, ${periodoDoBloco(x, agora)}`} />
                </Linha>
              ) : (
                <Uma key={x.id} s={s} l={x} primeira={!i} agora={agora} abrir={abrir} />
              ),
            )}
          </Secao>
          <DepoisDeCorrigir
            s={s}
            ids={g.linhas.flatMap((x) => (x.tipo === "lembranca" ? [x.id] : []))}
            {...{ agora, abrir, abrirCofre }}
          />
        </View>
      ))}
      {lista.proxima && (
        <View style={{ gap: 8 }}>
          <Btn rotulo="Mostrar mais antigas" tipo="secundario" disabled={s.mais === "indo"} onPress={s.maisAntigas} />
          {s.mais === "falhou" && <Alerta texto="Não consegui buscar as mais antigas agora. Tente de novo." />}
        </View>
      )}
    </>
  );
}

function Secao({ titulo, children }: { titulo?: string; children: React.ReactNode }) {
  return (
    <View>
      {titulo && (
        <T accessibilityRole="header" style={e.secao}>
          {titulo}
        </T>
      )}
      <View style={e.cartao}>{children}</View>
    </View>
  );
}

/** Embaixo do cartão onde está a corrigida: a senha que saiu do texto e as que ainda dizem o antigo. */
function DepoisDeCorrigir({ s, ids, agora, abrir, abrirCofre }: Omit<PropsMiolo, "abrirGrupo"> & { ids: string[] }) {
  const d = s.depois;
  if (!d || !ids.includes(d.id)) return null;
  return (
    <>
      {d.tirou && <TireiASenha abrirCofre={abrirCofre} />}
      {d.parecidas.length > 0 && (
        <View style={{ gap: 8 }}>
          <T accessibilityRole="header" style={{ fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte }}>
            {d.parecidas.length === 1 ? "Esta também fala disso. Quer mudar?" : "Estas também falam disso. Quer mudar?"}
          </T>
          <Secao>
            {d.parecidas.map((x, i) => (
              <Uma key={x.id} s={s} l={x} primeira={!i} solta agora={agora} abrir={abrir} />
            ))}
          </Secao>
          <Btn
            rotulo="Deixar como está"
            tipo="texto"
            style={{ alignSelf: "flex-start", paddingHorizontal: 4 }}
            onPress={s.deixarComoEsta}
          />
        </View>
      )}
    </>
  );
}

function Ossos() {
  return (
    <View style={e.cartao} accessibilityLabel="Abrindo" accessibilityState={{ busy: true }} accessible>
      {(
        [
          ["86%", "44%"],
          ["70%", "38%"],
        ] as const
      ).map(([a, b], i) => (
        <View key={a} style={[{ paddingVertical: 16, paddingHorizontal: 14, gap: 10 }, i > 0 && e.divisa]}>
          <View style={[e.osso, { width: a }]} />
          <View style={[e.osso, { width: b }]} />
        </View>
      ))}
    </View>
  );
}

/** As que não contam nada: fora da lista, com "Mostrar essas N" para conferir e esquecer. */
function Vazias({
  s,
  n,
  agora,
  abrir,
  aoEsquecerTodas,
}: {
  s: Sabe;
  n: number;
  agora: Date;
  abrir: (l: LembrancaSabe) => void;
  aoEsquecerTodas: () => void;
}) {
  const [falhou, setFalhou] = useState(false);
  const total = n.toLocaleString("pt-BR");
  return (
    <View style={{ gap: 12 }}>
      <T style={e.apoio}>
        {`${FORA_DA_LISTA(true)} `}
        {!s.vazias && (
          <T
            accessibilityRole="link"
            style={linkDoSabe}
            onPress={() => {
              setFalhou(false);
              s.mostrarVazias().catch(() => setFalhou(true));
            }}
          >
            {n === 1 ? "Mostrar essa" : `Mostrar essas ${total}`}
          </T>
        )}
      </T>
      {falhou && <Alerta texto="Não consegui mostrar agora. Tente de novo." />}
      {s.vazias && (
        <>
          <Secao>
            {s.vazias.map((l, i) => (
              <Uma key={l.id} s={s} l={l} primeira={!i} solta vazia agora={agora} abrir={abrir} />
            ))}
          </Secao>
          <View style={{ flexDirection: "row", gap: 4 }}>
            {n > 1 && <Btn rotulo={`Esquecer as ${total}`} tipo="texto-perigo" onPress={aoEsquecerTodas} />}
            <Btn rotulo="Esconder" tipo="texto" onPress={s.esconderVazias} />
          </View>
        </>
      )}
    </View>
  );
}

/** "Selecionar as 164 do grupo Festa da Bia", quando a lista é só uma parte do que o filtro mostra. */
function TodasAsDoFiltro({ s, agora }: { s: Sabe; agora: Date }) {
  const total = s.resultado ? s.resultado.itens.length : (s.lista?.total ?? 0);
  if (s.selecao.tudo || !s.marcadas || s.marcadas >= total || !(s.comFiltro || s.resultado)) return null;
  return (
    <Btn
      rotulo={ofertaDeTodas(s.resultado ? SEM_FILTROS : s.filtros, s.opcoes, total, agora)}
      tipo="texto"
      style={{ alignSelf: "flex-start", paddingHorizontal: 4 }}
      onPress={s.marcarTudo}
    />
  );
}

function Vazio({ novaConversa, escolherConversas }: { novaConversa: () => void; escolherConversas: () => void }) {
  const caminhos = [
    {
      n: "chat" as const,
      t: "Conversar comigo",
      d: "Conte uma coisa do seu dia. Guardo e uso quando for útil.",
      acao: "Nova conversa",
      ir: novaConversa,
    },
    {
      n: "zap" as const,
      t: "Ligar conversas do WhatsApp",
      d: "Você escolhe quais eu posso ler. As outras ficam de fora.",
      acao: "Escolher conversas",
      ir: escolherConversas,
    },
  ];
  return (
    <View style={{ paddingHorizontal: 4 }}>
      <T accessibilityRole="header" style={{ fontSize: 18, lineHeight: 24, fontFamily: fonte.sansForte }}>
        Ainda não sei nada sobre você
      </T>
      <T style={{ marginTop: 6, marginBottom: 16, lineHeight: 24, color: cor.apoio }}>
        Tudo o que eu guardar aparece aqui, com de onde veio. Você pode corrigir ou me pedir para esquecer.
      </T>
      {caminhos.map((c) => (
        <View key={c.t} style={e.caminho}>
          <Desenho n={c.n} t={24} c={cor.ultramar} />
          <View style={{ flex: 1, gap: 3 }}>
            <T style={{ fontFamily: fonte.sansForte }}>{c.t}</T>
            <T style={{ fontSize: 15, lineHeight: 21.75, color: cor.apoio }}>{c.d}</T>
            <Btn rotulo={c.acao} tipo="secundario" style={{ alignSelf: "flex-start", marginTop: 8 }} onPress={c.ir} />
          </View>
        </View>
      ))}
      <View style={{ borderTopWidth: 1, borderTopColor: cor.linha }} />
      <T style={[e.pe, { marginTop: 16 }]}>Para trazer o que outro assistente sabe, abra a Alice no computador.</T>
    </View>
  );
}

// ------------------------------------------------------------------ as mensagens de uma conversa

const PRIMEIRAS = 5;

function Grupo({
  b,
  s,
  voltar,
  abrir,
  abrirCofre,
  pegar,
  aoEsquecer,
}: {
  b: BlocoZap;
  s: Sabe;
  voltar: () => void;
  abrir: (l: LembrancaSabe) => void;
  abrirCofre: () => void;
  pegar: () => Promise<LembrancaSabe[]>;
  aoEsquecer: () => void;
}) {
  const [msgs, setMsgs] = useState<LembrancaSabe[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [todas, setTodas] = useState(false);
  const pegarRef = useRef(pegar);
  pegarRef.current = pegar;
  const sair = useRef(voltar);
  sair.current = voltar;
  const carregar = useCallback(() => {
    setFalhou(false);
    pegarRef.current().then(
      (ms) => (ms.length ? setMsgs(ms) : sair.current()), // esqueceu a última: não há mais o que mostrar aqui
      () => setFalhou(true),
    );
  }, []);
  const { versao } = s;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `versao` lê de novo depois de corrigir ou esquecer
  useEffect(carregar, [carregar, versao]);
  const agora = new Date();
  const dia = diaSabe(doDia(b.dia), agora);
  const n = msgs?.length ?? b.n;
  const aVista = todas ? (msgs ?? []) : (msgs ?? []).slice(0, PRIMEIRAS);
  const faltam = (msgs?.length ?? 0) - aVista.length;
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: s.barra ? 96 : 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
        <VoltarPara rotulo={NOME_SABE} voltar={voltar} />
        <T accessibilityRole="header" style={[base.titulo, { paddingHorizontal: 4 }]}>
          {b.conversa.nome}
        </T>
        <T style={{ marginTop: 6, marginHorizontal: 4, fontSize: 15, color: cor.nevoa }}>
          {`${n === 1 ? "1 mensagem" : `${n} mensagens`} do WhatsApp, ${dia}`}
        </T>
      </View>
      <View style={[e.corpo, { gap: 14 }]}>
        {falhou && (
          <NaoAbriu texto="Não consegui abrir as mensagens." tentar={carregar} style={{ marginHorizontal: 4 }} />
        )}
        {!msgs && !falhou && <Ossos />}
        {msgs && (
          <>
            <Secao>
              {aVista.map((m, i) => (
                <Linha
                  key={m.id}
                  rotulo={lembrancaLimpa(m.texto).slice(0, 50)}
                  primeira={!i}
                  acesa={s.acesa === m.id}
                  aoTocar={() => abrir(m)}
                >
                  <View style={{ gap: 1 }}>
                    <T style={{ fontSize: 13, color: cor.nevoa }}>
                      <T style={{ fontSize: 13, color: cor.nevoa, fontFamily: fonte.sansForte }}>{quemDisse(m.quem)}</T>
                      {`, ${horaCurta(m.em)}`}
                    </T>
                    <T style={e.texto}>{lembrancaLimpa(m.texto)}</T>
                  </View>
                  {m.corrigida_em && <Corrigida em={m.corrigida_em} agora={agora} />}
                </Linha>
              ))}
            </Secao>
            <DepoisDeCorrigir s={s} ids={msgs.map((m) => m.id)} {...{ agora, abrir, abrirCofre }} />
            {faltam > 0 && (
              <Btn
                rotulo={faltam === 1 ? "Mostrar a outra" : `Mostrar as outras ${faltam}`}
                tipo="secundario"
                onPress={() => setTodas(true)}
              />
            )}
            <Btn
              rotulo={n === 1 ? "Esquecer" : `Esquecer as ${n} de ${dia}`}
              tipo="texto-perigo"
              style={{ marginTop: -6 }}
              onPress={aoEsquecer}
            />
          </>
        )}
      </View>
    </ScrollView>
  );
}

const e = StyleSheet.create({
  corpo: { paddingHorizontal: 16, paddingTop: 18, gap: 18 },
  acao: { marginLeft: "auto", minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  acaoTexto: { color: cor.ultramar, fontFamily: fonte.sansForte },
  procura: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingLeft: 14,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 12,
    backgroundColor: cor.branco,
  },
  procuraCampo: { flex: 1, minHeight: 42, paddingVertical: 0, fontFamily: fonte.sans, fontSize: 16, color: cor.tinta },
  procuraLimpar: { width: 44, height: 42, alignItems: "center", justifyContent: "center" },
  filtro: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    backgroundColor: cor.branco,
    paddingLeft: 14,
    paddingRight: 10,
  },
  filtroTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  secao: { marginHorizontal: 4, marginBottom: 6, fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  cartao: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, overflow: "hidden" },
  divisa: { borderTopWidth: 1, borderTopColor: cor.linhaSuave },
  linha: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 11,
    paddingLeft: 14,
    paddingRight: 10,
  },
  texto: { fontSize: 16, lineHeight: 22.4 },
  opcao: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 14 },
  apoio: { fontSize: 15, lineHeight: 22.5, color: cor.apoio },
  pe: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  nada: { fontSize: 17, lineHeight: 23, fontFamily: fonte.sansForte },
  osso: { height: 14, borderRadius: 7, backgroundColor: cor.linha },
  desligado: { backgroundColor: cor.tinta, borderRadius: 14, padding: 16, gap: 4 },
  caminho: { flexDirection: "row", gap: 14, paddingVertical: 16, borderTopWidth: 1, borderTopColor: cor.linha },
  selecionadas: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: cor.tinta,
    borderRadius: 16,
    paddingVertical: 10,
    paddingLeft: 18,
    paddingRight: 10,
  },
  selecionadasTexto: { flex: 1, color: cor.branco, fontFamily: fonte.sansForte },
});
