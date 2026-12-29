/** Peças de "O que a Alice sabe" no celular: a folha de uma lembrança (abrir, corrigir e esquecer), a de várias e a
 * barra do pé. Quadros 16, 18, 19 e 23 do canvas; a conversa usa as mesmas folhas. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  type StyleProp,
  StyleSheet,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import type { Apagando, BarraSabe as Barra } from "../../comum/useSabe";
import {
  type ApiAlice,
  AS_DUAS_VERSOES,
  caixaDaConversa,
  type DetalheSabe,
  diaSabe,
  type FalaSabe,
  type FrenteSabe,
  fraseDeUso,
  horaCurta,
  type LembrancaSabe,
  lembrancaLimpa,
  NAO_USO_MAIS,
  type NomeDesenho,
  type PedidoEsquecer,
  quandoSabe,
  quemDisse,
  resumir,
  SO_A_MINHA_COPIA,
  textoDeVariasNoCelular,
  textoSabe,
  tituloDeVarias,
} from "../../nucleo";
import { lerAjustes } from "../armazenamento";
import { confirmarComDigital } from "../digital";
import { cor, fonte } from "../tema";
import { Btn, Desenho, Pilula } from "./aprov";
import { T } from "./base";
import { Caixa, Inicial, Marcado } from "./frentes";
import { l as el, Folha } from "./lembretes";

/** Com "Aprovar com a digital" ligado, esquecer pede a digital depois do toque. */
const pedirDigital = async () => !(await lerAjustes()).digital || confirmarComDigital("Confirme para esquecer");

export const corrigidaQuando = (iso: string, agora: Date) => {
  const dia = diaSabe(iso, agora);
  return `Corrigida por você ${/^\d/.test(dia) ? `em ${dia}` : dia}`;
};
export const Corrigida = ({ em, agora }: { em: string; agora: Date }) => (
  <View style={{ flexDirection: "row", marginTop: 3 }}>
    <Pilula rotulo={corrigidaQuando(em, agora)} tom="blue" icone="pen" />
  </View>
);

export function Aviso({
  tom,
  icone,
  children,
}: {
  tom: "bad" | "warn" | "info";
  icone?: NomeDesenho;
  children: React.ReactNode;
}) {
  const [fundo, borda, letra] = {
    bad: ["#FCE8E6", "#F0A39C", "#7A1A14"],
    warn: ["#FDF3DC", "#F2B544", "#5C3A00"],
    info: ["#E6E7FB", "#A9ADFF", cor.tinta],
  }[tom];
  return (
    <View
      accessibilityRole={tom === "bad" ? "alert" : undefined}
      style={[s.aviso, { backgroundColor: fundo, borderColor: borda }]}
    >
      {icone && <Desenho n={icone} t={18} c={letra} e={2} />}
      <View style={{ flex: 1, gap: 8, alignItems: "flex-start" }}>{children}</View>
    </View>
  );
}
export const textoDoAviso = (tom: "bad" | "warn" | "info") => [
  s.avisoTexto,
  { color: { bad: "#7A1A14", warn: "#5C3A00", info: cor.tinta }[tom] },
];

/** Uma parte que não abriu: a frase e "Tentar de novo" soltos na tela, sem caixa (quadro 25). */
export function NaoAbriu({
  texto,
  tentar,
  style,
}: {
  texto: string;
  tentar: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View accessibilityRole="alert" style={[{ alignItems: "flex-start" }, style]}>
      <T style={{ fontSize: 15, lineHeight: 22.5, color: cor.apoio }}>{texto}</T>
      <Btn rotulo="Tentar de novo" tipo="texto" style={{ paddingHorizontal: 0 }} onPress={tentar} />
    </View>
  );
}

/** Um link no meio de uma frase, ou sozinho numa linha (aí com altura de toque). */
export function Ligacao({ rotulo, aoTocar }: { rotulo: string; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={aoTocar} style={s.ligacao}>
      <T style={s.link}>{rotulo}</T>
    </Pressable>
  );
}

export type AbrirConversa = (id: string, titulo: string, mensagem?: number) => void;
export type ModoFolha = "ver" | "corrigir" | "esquecer";

type Acoes = {
  /** levantam o erro da API: a folha continua aberta */
  corrigir: (l: LembrancaSabe, texto: string) => Promise<unknown>;
  voltarAntiga: (l: LembrancaSabe) => Promise<unknown>;
  esquecer: (ids: string[], naConversa: boolean) => Promise<unknown>;
};

/** A folha de uma lembrança. Corrigir e Esquecer trocam o que está dentro, sem fechar e abrir outra. */
export function FolhaDaLembranca({
  api,
  l,
  modo: inicial,
  abrirConversa,
  aoFechar,
  ...acoes
}: Acoes & {
  api: ApiAlice;
  l: LembrancaSabe;
  modo: ModoFolha;
  abrirConversa: AbrirConversa;
  aoFechar: () => void;
}) {
  const [modo, setModo] = useState(inicial);
  const [presa, setPresa] = useState(false);
  const largar = () => (inicial === "ver" ? setModo("ver") : aoFechar());
  const zap = l.de === "whatsapp";
  const titulo =
    modo === "ver"
      ? lembrancaLimpa(l.texto)
      : modo === "corrigir"
        ? "Corrigir"
        : zap
          ? "Esquecer esta mensagem?"
          : "Esquecer isto?";
  return (
    <Folha titulo={titulo} aoFechar={() => !presa && aoFechar()}>
      <T accessibilityRole="header" style={s.titulo}>
        {titulo}
      </T>
      {modo === "ver" ? (
        <Ver
          api={api}
          l={l}
          abrirConversa={(...x) => {
            aoFechar();
            abrirConversa(...x);
          }}
          voltarAntiga={async () => {
            await acoes.voltarAntiga(l);
            aoFechar();
          }}
          irPara={setModo}
        />
      ) : modo === "corrigir" ? (
        <Corrigir
          l={l}
          prender={setPresa}
          aoCancelar={largar}
          aoSalvar={async (t) => {
            await acoes.corrigir(l, t);
            aoFechar();
          }}
        />
      ) : (
        <Esquecer
          api={api}
          l={l}
          prender={setPresa}
          aoManter={largar}
          esquecer={async (ids, c) => {
            await acoes.esquecer(ids, c);
            aoFechar();
          }}
        />
      )}
    </Folha>
  );
}

const Sub = ({ t }: { t: string }) => (
  <T accessibilityRole="header" style={s.sub}>
    {t}
  </T>
);

function Fala({ f, hora }: { f: Pick<FalaSabe, "quem" | "texto"> & Partial<FalaSabe>; hora: string }) {
  const texto = textoSabe(f.texto);
  return (
    <View style={{ gap: 1 }}>
      <T style={s.falaQuem}>
        <T style={[s.falaQuem, { fontFamily: fonte.sansForte }, f.esta && { color: cor.tinta }]}>{quemDisse(f.quem)}</T>
        {`, ${hora}`}
      </T>
      {f.apagada ? (
        <T style={[s.falaTexto, { color: cor.nevoa }]}>Você apagou esta mensagem</T>
      ) : f.esta ? (
        <T style={[s.falaTexto, { color: cor.tinta }]}>
          <T style={[s.falaTexto, s.realce]}>{texto}</T>
        </T>
      ) : f.quem === "alice" ? (
        <Marcado texto={texto} style={[s.falaTexto, { fontFamily: fonte.serif, fontSize: 17, lineHeight: 24.6 }]} />
      ) : (
        <T style={s.falaTexto}>{texto}</T>
      )}
    </View>
  );
}

export function FrentesDa({ frentes }: { frentes: FrenteSabe[] }) {
  if (!frentes.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {frentes.map((f) => (
        <View key={f.id} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Inicial inicial={f.inicial} cor={f.cor} status={f.status} tamanho={20} />
          <T style={{ fontSize: 15 }}>{f.nome}</T>
        </View>
      ))}
    </View>
  );
}

function Ver({
  api,
  l,
  abrirConversa,
  voltarAntiga,
  irPara,
}: {
  api: ApiAlice;
  l: LembrancaSabe;
  abrirConversa: AbrirConversa;
  voltarAntiga: () => Promise<unknown>;
  irPara: (m: ModoFolha) => void;
}) {
  const [d, setD] = useState<DetalheSabe | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [voltando, setVoltando] = useState<"indo" | "falhou" | null>(null);
  const agora = new Date();
  const carregar = useCallback(() => {
    setFalhou(false);
    api.lembrancaSabe(l.id).then(setD, () => setFalhou(true));
  }, [api, l.id]);
  useEffect(carregar, [carregar]);
  const uso = d && fraseDeUso(d, agora);
  const hora = (f: FalaSabe) =>
    diaSabe(f.em, agora) === diaSabe(l.em, agora) && diaSabe(l.em, agora) === "hoje"
      ? horaCurta(f.em)
      : quandoSabe(f.em, agora);
  const conversa = l.conversa;
  return (
    <>
      {l.corrigida_em && <Corrigida em={l.corrigida_em} agora={agora} />}
      <FrentesDa frentes={l.frentes} />
      {falhou && <NaoAbriu texto="Não consegui abrir de onde veio." tentar={carregar} />}
      {d?.antiga ? (
        <>
          <Sub t="Antes da correção" />
          <Fala f={d.antiga} hora={diaSabe(d.antiga.em, agora)} />
        </>
      ) : (
        !!d?.em_volta.length && (
          <>
            <Sub t="De onde veio" />
            <View style={{ gap: 12, marginTop: -6 }}>
              {d.em_volta.map((f) => (
                <Fala key={`${f.em}${f.quem}${f.esta}`} f={f} hora={hora(f)} />
              ))}
            </View>
          </>
        )
      )}
      {d && !d.antiga && !d.em_volta.length && (
        <T style={s.texto}>{`${quemDisse(l.quem)}, ${quandoSabe(l.em, agora)}`}</T>
      )}
      {uso && d?.usos.ultima && (
        <T style={s.texto}>
          {uso.antes}
          <T
            accessibilityRole="link"
            style={[s.texto, s.link]}
            onPress={() => {
              const u = d.usos.ultima;
              if (u) abrirConversa(u.conversa_id, u.titulo, u.mensagem_id);
            }}
          >
            {uso.titulo}
          </T>
          .
        </T>
      )}
      {conversa && (
        <Ligacao
          rotulo={`Abrir a conversa ${conversa.titulo}`}
          aoTocar={() => abrirConversa(conversa.id, conversa.titulo, conversa.mensagem_id)}
        />
      )}
      {voltando === "falhou" && (
        <Aviso tom="bad">
          <T style={textoDoAviso("bad")}>Não consegui voltar à antiga agora. Tente de novo.</T>
        </Aviso>
      )}
      <View style={s.peDaFicha}>
        <Btn
          rotulo="Corrigir"
          icone="pen"
          tipo="texto"
          style={[s.umTerco, l.corrigida_em && s.apertado]}
          onPress={() => irPara("corrigir")}
        />
        {l.corrigida_em && (
          <Btn
            rotulo="Voltar à antiga"
            tipo="texto"
            style={s.apertado}
            disabled={voltando === "indo"}
            onPress={async () => {
              setVoltando("indo");
              try {
                await voltarAntiga();
              } catch {
                setVoltando("falhou");
              }
            }}
          />
        )}
        <Btn
          rotulo="Esquecer"
          icone="trash"
          tipo="texto-perigo"
          style={[s.umTerco, l.corrigida_em && s.apertado]}
          onPress={() => irPara("esquecer")}
        />
      </View>
    </>
  );
}

/** A mensagem de outra pessoa não muda: o campo começa vazio, e o que ele escreve vira o que vale. */
function Corrigir({
  l,
  prender,
  aoCancelar,
  aoSalvar,
}: {
  l: LembrancaSabe;
  prender: (v: boolean) => void;
  aoCancelar: () => void;
  aoSalvar: (t: string) => Promise<unknown>;
}) {
  const deOutra = l.de === "whatsapp" && l.quem !== "felipe" && !l.corrigida_em;
  const antes = textoSabe(l.texto);
  const [texto, setTexto] = useState(deOutra ? "" : antes);
  const [indo, setIndo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const limpo = texto.trim();
  const quem = quemDisse(l.quem);
  async function salvar() {
    setIndo(true);
    prender(true);
    setFalhou(false);
    try {
      await aoSalvar(limpo);
    } catch {
      setFalhou(true);
      setIndo(false);
      prender(false);
    }
  }
  return (
    <>
      {deOutra && (
        <T style={[s.texto, { fontSize: 16, lineHeight: 23 }]}>
          <T style={[s.texto, { fontSize: 16, fontFamily: fonte.sansForte }]}>{`${quem} escreveu:`}</T>
          {` ${antes}`}
        </T>
      )}
      <View>
        <T style={el.rotulo}>O certo é</T>
        <TextInput
          value={texto}
          onChangeText={setTexto}
          accessibilityLabel="O certo é"
          placeholder={deOutra ? `Por exemplo: ${quem} chega às 18h` : undefined}
          placeholderTextColor={cor.nevoa}
          multiline
          autoFocus
          editable={!indo}
          maxLength={4000}
          style={[el.entrada, s.area]}
        />
      </View>
      <T style={[s.texto, { color: cor.nevoa, marginTop: -4 }]}>
        {deOutra
          ? "Quando esse assunto aparecer, uso o que você escrever aqui."
          : "Passo a usar a sua versão. A antiga fica guardada só para você consultar."}
      </T>
      {!deOutra && limpo !== antes && (
        <View style={{ gap: 2 }}>
          <T style={s.sub}>Antes</T>
          <T style={s.texto}>{antes}</T>
        </View>
      )}
      {falhou && (
        <Aviso tom="bad">
          <T style={textoDoAviso("bad")}>Não consegui salvar agora. O seu texto continua aqui.</T>
        </Aviso>
      )}
      <View style={{ gap: 4 }}>
        <Btn
          rotulo={indo ? "Salvando" : falhou ? "Tentar de novo" : "Salvar a correção"}
          style={s.alto}
          disabled={indo || !limpo || (!deOutra && limpo === antes)}
          onPress={salvar}
        />
        <Btn rotulo="Cancelar" tipo="texto" disabled={indo} onPress={aoCancelar} />
      </View>
    </>
  );
}

function Marcar({
  marcada,
  sub,
  presa,
  aoMudar,
  children,
}: {
  marcada: boolean;
  sub?: string;
  presa: boolean;
  aoMudar: () => void;
  children: string;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={sub ? `${children}, ${sub}` : children}
      accessibilityState={{ checked: marcada, disabled: presa }}
      disabled={presa}
      onPress={aoMudar}
      style={s.marcar}
    >
      <Caixa marcada={marcada} />
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontSize: 16, lineHeight: 23 }}>{children}</T>
        {sub && <T style={{ fontSize: 14, color: cor.nevoa }}>{sub}</T>}
      </View>
    </Pressable>
  );
}

/** O fim das perguntas de esquecer: o erro, o sim (com a digital) e Manter. */
function Sim({
  rotulo,
  falha,
  prender,
  aoSim,
  aoManter,
}: {
  rotulo: string;
  falha: string;
  prender: (v: boolean) => void;
  aoSim: () => Promise<unknown>;
  aoManter: () => void;
}) {
  const [indo, setIndo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  async function sim() {
    if (!(await pedirDigital())) return;
    setIndo(true);
    prender(true);
    setFalhou(false);
    try {
      await aoSim();
    } catch {
      setFalhou(true);
      setIndo(false);
      prender(false);
    }
  }
  return (
    <>
      {falhou && (
        <Aviso tom="bad">
          <T style={textoDoAviso("bad")}>{falha}</T>
        </Aviso>
      )}
      <View style={{ gap: 4 }}>
        <Btn
          rotulo={indo ? "Esquecendo" : falhou ? "Tentar de novo" : rotulo}
          style={[s.alto, { backgroundColor: cor.apagar }]}
          disabled={indo}
          onPress={sim}
        />
        <Btn rotulo="Manter" tipo="texto" disabled={indo} onPress={aoManter} />
      </View>
    </>
  );
}

const ondeFoi = (l: LembrancaSabe) =>
  l.whatsapp?.nome ??
  l.conversa?.titulo ??
  l.relatorio?.titulo ??
  l.fonte ??
  (l.de === "whatsapp" ? "WhatsApp" : "Você me contou");

function Esquecer({
  api,
  l,
  prender,
  aoManter,
  esquecer,
}: {
  api: ApiAlice;
  l: LembrancaSabe;
  prender: (v: boolean) => void;
  aoManter: () => void;
  esquecer: (ids: string[], naConversa: boolean) => Promise<unknown>;
}) {
  const [parecidas, setParecidas] = useState<LembrancaSabe[]>([]);
  const [juntas, setJuntas] = useState<ReadonlySet<string>>(new Set());
  const [naConversa, setNaConversa] = useState(false);
  const agora = new Date();
  useEffect(() => {
    let vivo = true;
    api.parecidasSabe(l.id).then(
      (p) => vivo && setParecidas(p),
      () => {}, // sem as parecidas, a pergunta continua valendo para esta
    );
    return () => {
      vivo = false;
    };
  }, [api, l.id]);
  const zap = l.de === "whatsapp";
  const escolhidas = [l, ...parecidas.filter((p) => juntas.has(p.id))];
  const conversas = [...new Map(escolhidas.flatMap((x) => (x.conversa ? [[x.conversa.id, x.conversa]] : []))).values()];
  return (
    <>
      {zap && (
        <T style={{ fontSize: 14, color: cor.nevoa }}>
          <T style={{ fontSize: 14, fontFamily: fonte.sansForte }}>{quemDisse(l.quem)}</T>
          {`, ${quandoSabe(l.em, agora)}`}
        </T>
      )}
      <T style={s.cita}>{lembrancaLimpa(l.texto)}</T>
      <T style={s.texto}>{l.corrigida_em ? AS_DUAS_VERSOES : zap ? SO_A_MINHA_COPIA : NAO_USO_MAIS}</T>
      {parecidas.length > 0 && (
        <View style={s.parte}>
          <T accessibilityRole="header" style={{ fontSize: 15, lineHeight: 21, fontFamily: fonte.sansForte }}>
            {parecidas.length === 1
              ? "Achei outra que fala disso. Esquecer também?"
              : `Achei outras ${parecidas.length} que falam disso. Esquecer também?`}
          </T>
          {parecidas.map((p) => (
            <Marcar
              key={p.id}
              presa={false}
              marcada={juntas.has(p.id)}
              sub={`${ondeFoi(p)}, ${diaSabe(p.em, agora)}`}
              aoMudar={() =>
                setJuntas((x) => {
                  const n = new Set(x);
                  if (!n.delete(p.id)) n.add(p.id);
                  return n;
                })
              }
            >
              {resumir(lembrancaLimpa(p.texto))}
            </Marcar>
          ))}
        </View>
      )}
      {conversas.length > 0 && (
        <View style={s.parte}>
          <Marcar presa={false} marcada={naConversa} aoMudar={() => setNaConversa(!naConversa)}>
            {caixaDaConversa(conversas)}
          </Marcar>
        </View>
      )}
      <Sim
        rotulo={escolhidas.length > 1 ? `Esquecer as ${escolhidas.length}` : "Esquecer"}
        falha="Não consegui esquecer agora. Ela continua guardada."
        prender={prender}
        aoManter={aoManter}
        aoSim={() =>
          esquecer(
            escolhidas.map((x) => x.id),
            naConversa && conversas.length > 0,
          )
        }
      />
    </>
  );
}

/** Esquecer várias de uma vez: a mesma pergunta, com o número no título e no botão. */
export function FolhaDeVarias({
  p,
  esquecer,
  aoFechar,
}: {
  p: PedidoEsquecer;
  esquecer: (naConversa: boolean) => Promise<unknown>;
  aoFechar: () => void;
}) {
  const [naConversa, setNaConversa] = useState(false);
  const [presa, setPresa] = useState(false);
  const { previa } = p;
  const titulo = tituloDeVarias(p);
  return (
    <Folha titulo={titulo} aoFechar={() => !presa && aoFechar()}>
      <T accessibilityRole="header" style={s.titulo}>
        {titulo}
      </T>
      <T style={s.texto}>{textoDeVariasNoCelular(p, new Date())}</T>
      {p.da && (
        <T style={s.texto}>
          {`${p.da.startsWith("do grupo") ? "O grupo continua ligado" : "A conversa continua ligada"}, então guardo as próximas.`}
        </T>
      )}
      {previa.conversas.length > 0 && (
        <Marcar presa={presa} marcada={naConversa} aoMudar={() => setNaConversa(!naConversa)}>
          {caixaDaConversa(previa.conversas)}
        </Marcar>
      )}
      <Sim
        rotulo={previa.total === 1 ? "Esquecer" : `Esquecer as ${previa.total.toLocaleString("pt-BR")}`}
        falha="Não consegui esquecer agora. Elas continuam guardadas."
        prender={setPresa}
        aoManter={aoFechar}
        aoSim={async () => {
          await esquecer(naConversa);
          aoFechar();
        }}
      />
    </Folha>
  );
}

export function FolhaEsquecendo({ a, aoFechar }: { a: Apagando; aoFechar: () => void }) {
  const { feitas, faltaram, total } = a.andamento;
  const n = feitas + faltaram.length;
  const pct = total ? Math.round((n / total) * 100) : 0;
  const titulo = `Esquecendo, ${n.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`;
  return (
    <Folha titulo="Esquecendo" aoFechar={aoFechar}>
      <T style={{ fontSize: 16, fontFamily: fonte.sansForte }}>{titulo}</T>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Esquecendo"
        accessibilityValue={{ min: 0, max: 100, now: pct }}
        style={s.trilho}
      >
        <View style={[s.feito, { width: `${pct}%` }]} />
      </View>
      <T style={s.texto}>Pode sair desta tela. O PC continua sozinho.</T>
    </Folha>
  );
}

/** Logo depois de corrigir: a senha que saiu do texto. */
export function TireiASenha({ abrirCofre }: { abrirCofre: () => void }) {
  return (
    <Aviso tom="info" icone="lock">
      <T style={textoDoAviso("info")}>
        {"Tirei a senha antes de guardar. Se quiser que eu use essa senha, cadastre no "}
        <T accessibilityRole="link" onPress={abrirCofre} style={[textoDoAviso("info"), s.link]}>
          Cofre de segredos
        </T>
        .
      </T>
    </Aviso>
  );
}

/** A barra do pé: "Corrigido." com Desfazer, "Esqueci as 15." com Fechar. */
export function BarraDoSabe({ barra, aoFechar, dizer }: { barra: Barra; aoFechar: () => void; dizer?: boolean }) {
  const dita = useRef<string | null>(null);
  useEffect(() => {
    if (!dizer || dita.current === barra.texto) return;
    dita.current = barra.texto;
    AccessibilityInfo.announceForAccessibility(barra.texto);
  }, [barra, dizer]);
  return (
    <View style={el.barra}>
      <T style={el.barraTexto}>{barra.texto}</T>
      <Pressable accessibilityRole="button" onPress={barra.desfazer ?? aoFechar} style={el.barraBotao}>
        <T style={el.barraDesfazer}>{barra.desfazer ? "Desfazer" : "Fechar"}</T>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  titulo: { fontSize: 20, lineHeight: 27, fontFamily: fonte.sansForte },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: fonte.sansForte, color: cor.nevoa },
  texto: { fontSize: 15, lineHeight: 22.5, color: cor.apoio },
  link: {
    color: cor.ultramar,
    fontFamily: fonte.sansForte,
    fontSize: 15,
    textDecorationLine: "underline",
  },
  ligacao: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  cita: { fontFamily: fonte.serif, fontSize: 19, lineHeight: 27.5 },
  falaQuem: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  falaTexto: { fontSize: 16, lineHeight: 23, color: cor.apoio },
  realce: { backgroundColor: "#FFF1B8", color: cor.tinta },
  peDaFicha: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    paddingTop: 6,
  },
  umTerco: { flexGrow: 1 },
  apertado: { paddingHorizontal: 8 },
  area: {
    minHeight: 98,
    paddingVertical: 10,
    lineHeight: 24,
    borderWidth: 2,
    borderColor: cor.ultramar,
    textAlignVertical: "top",
  },
  alto: { minHeight: 52 },
  parte: { borderTopWidth: 1, borderTopColor: cor.linha, paddingTop: 14, gap: 12 },
  marcar: { flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 44 },
  trilho: { height: 8, borderRadius: 4, backgroundColor: cor.linha, overflow: "hidden" },
  feito: { height: 8, borderRadius: 4, backgroundColor: cor.ultramar },
  aviso: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  avisoTexto: { fontSize: 15, lineHeight: 22.5 },
});
export const linkDoSabe = s.link;
