/** Os arquivos na conversa do celular: o que ele mandou (à direita), o que ela fez, o que ela leu no PC e as perguntas. */

import { useEffect, useState, useSyncExternalStore } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import {
  type Anexo,
  type AnexosDaMensagem,
  type Arquivo,
  avisoDaPasta,
  detalheDaPasta,
  detalheDoArquivo,
  ehComando,
  type FilaDeAnexos,
  FRASE_COMANDO_CELULAR,
  fraseApagado,
  fraseMontando,
  fraseMudou,
  type LeituraPasta,
  linhaDaLeitura,
  linhaDoAnexo,
  type PastaNaMensagem,
  type PerguntaAlice,
  type Previa,
  type TipoArquivo,
  tipoPeloNome,
} from "../../nucleo";
import { EtapaViva } from "../componentes/AoVivo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Ligacao } from "../componentes/sabe";
import { DEIXEI_NO_PC, NO_PC, useEsperaNoPc } from "../mexer/noPc";
import { cor, fonte } from "../tema";
import { useAcoesDoArquivo, useArquivos, useRetomar, versaoDo } from "./contexto";
import { ComecoDoTexto } from "./DeTexto";
import { MenuDoArquivo, TresPontos } from "./Menu";
import { Andamento, Folhinha, ImagemDoArquivo, Papel, PastaDesenho, Tabela } from "./pecas";
import { CartaoDaVinda, LinhaDoSalvo } from "./Situacao";

// ------------------------------------------------------------------ o que ele mandou

export function ArquivosDele({ arquivos = [], pastas = [] }: Pick<AnexosDaMensagem, "arquivos" | "pastas">) {
  const fotos = arquivos.filter((a) => a.tipo === "foto" && a.estado !== "apagado" && !a.sumiu);
  const outros = arquivos.filter((a) => !fotos.includes(a));
  return (
    <>
      {fotos.length === 1 && <Foto a={fotos[0]} fotos={fotos} estilo={s.fotoSo} lado={640} />}
      {fotos.length > 1 && (
        <View style={s.fotos}>
          {fotos.slice(0, 3).map((a, i) => (
            <Foto
              key={a.id}
              a={a}
              fotos={fotos}
              estilo={s.fotoPequena}
              lado={280}
              mais={i === 2 ? fotos.length - 3 : 0}
            />
          ))}
        </View>
      )}
      {outros.map((a) => (a.estado === "apagado" ? <Apagado key={a.id} a={a} /> : <CartaoDele key={a.id} a={a} />))}
      {pastas.map((p) => (
        <CartaoDaPasta key={p.id} p={p} />
      ))}
    </>
  );
}

function Foto({
  a,
  fotos,
  lado,
  estilo,
  mais = 0,
}: {
  a: Arquivo;
  fotos: Arquivo[];
  lado: number;
  estilo: typeof s.fotoSo | typeof s.fotoPequena;
  mais?: number;
}) {
  const acoes = useAcoesDoArquivo(a);
  const [menu, setMenu] = useState(false);
  return (
    <View style={{ gap: 8, alignItems: "flex-end" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={mais ? `Mais ${mais} fotos` : fotos.length > 1 ? `Abrir ${a.nome}` : "Abrir a foto"}
        accessibilityHint="Segure para mais ações"
        onPress={() => acoes.abrir({ conhecido: a, fotos })}
        onLongPress={() => setMenu(true)}
      >
        <ImagemDoArquivo a={a} lado={lado} alt={a.nome} style={estilo} />
        {mais > 0 && (
          <View style={[estilo, s.mais]}>
            <T style={s.maisTexto}>{`+${mais}`}</T>
          </View>
        )}
      </Pressable>
      <CartaoDaVinda a={a} acoes={acoes} />
      <LinhaDoSalvo acoes={acoes} abrir={() => acoes.abrir({ conhecido: a })} />
      {menu && <MenuDoArquivo a={a} acoes={acoes} aoFechar={() => setMenu(false)} />}
    </View>
  );
}

function CartaoDele({ a }: { a: Arquivo }) {
  const acoes = useAcoesDoArquivo(a);
  const [menu, setMenu] = useState(false);
  const st = acoes.situacao;
  return (
    <View style={s.dele}>
      {st && st.tipo !== "salvo" && st.tipo !== "sem_espaco" ? (
        <CartaoDaVinda a={a} acoes={acoes} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Abrir ${a.nome}`}
          accessibilityHint="Segure para mais ações"
          onPress={() => acoes.abrir({ conhecido: a })}
          onLongPress={() => setMenu(true)}
          style={({ pressed }) => [s.deleCaixa, s.deleLinha, pressed && { opacity: 0.85 }]}
        >
          <Folhinha tipo={a.tipo} selo={a.selo} t={38} />
          <Nome nome={a.nome} detalhe={detalheDoArquivo(a)} tom={a.sumiu ? cor.apagar : cor.nevoa} />
        </Pressable>
      )}
      <LinhaDoSalvo acoes={acoes} abrir={() => acoes.abrir({ conhecido: a })} />
      {menu && <MenuDoArquivo a={a} acoes={acoes} aoFechar={() => setMenu(false)} />}
    </View>
  );
}

const Nome = ({ nome, detalhe, tom = cor.nevoa }: { nome: string; detalhe: string; tom?: string }) => (
  <View style={{ flex: 1, gap: 2 }}>
    <T style={s.nome}>{nome}</T>
    {!!detalhe && (
      <T accessibilityLiveRegion="polite" style={[s.detalhe, { color: tom }]}>
        {detalhe}
      </T>
    )}
  </View>
);

const CartaoDaPasta = ({ p }: { p: PastaNaMensagem }) => (
  <View style={[s.dele, s.deleCaixa, s.deleLinha]}>
    <PastaDesenho />
    <Nome nome={p.nome} detalhe={detalheDaPasta(p)} />
  </View>
);

const Apagado = ({ a }: { a: Arquivo }) => (
  <View style={s.apagado}>
    <T style={[s.apagadoTexto, { fontFamily: fonte.sansForte, color: cor.apoio }]}>{a.nome}</T>
    <T style={s.apagadoTexto}>{fraseApagado(a)}</T>
  </View>
);

// ------------------------------------------------------------------ a mensagem dele enquanto os arquivos sobem

export function EnviandoDele({ fila }: { fila: FilaDeAnexos }) {
  const q = useSyncExternalStore(fila.ouvir, fila.quadro);
  useRetomar(fila);
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const fotos = q.itens.filter((i) => i.miniatura);
  const simples = fotos.length === q.itens.length && fotos.every((i) => ["enviando", "pronto"].includes(i.estado));
  if (simples && fotos.length) {
    const n = fotos.filter((i) => i.estado === "pronto").length + 1;
    return (
      <>
        <View style={s.fotos}>
          {fotos.slice(0, 3).map((i) => (
            <Image
              key={i.chave}
              source={{ uri: i.miniatura }}
              accessibilityLabel={i.nome}
              style={fotos.length === 1 ? s.fotoSo : s.fotoPequena}
            />
          ))}
        </View>
        <T accessibilityLiveRegion="polite" style={s.detalhe}>
          {fotos.length === 1
            ? linhaDoAnexo(fotos[0], true, agora)
            : `Enviando ${Math.min(n, fotos.length)} de ${fotos.length}`}
        </T>
      </>
    );
  }
  return (
    <>
      {q.itens.map((i) => (
        <Subindo key={i.chave} i={i} fila={fila} agora={agora} />
      ))}
      {q.itens.some((i) => i.estado === "continuando") && (
        <T style={[s.detalhe, { textAlign: "right", marginTop: 4 }]}>Deixe a Alice aberta até terminar.</T>
      )}
    </>
  );
}

function Subindo({ i, fila, agora }: { i: Anexo; fila: FilaDeAnexos; agora: number }) {
  const { tipo, selo } = tipoPeloNome(i.nome);
  const espera = i.estado === "sem_internet" || i.estado === "sem_pc";
  const tom = i.estado === "falhou" ? cor.apagar : espera ? "#8A5200" : cor.nevoa;
  const andando = espera || i.estado === "enviando" || i.estado === "continuando";
  // um arquivo pequeno vai num instante: a barra só aparece se demorar
  const barra = andando && (i.estado !== "enviando" || agora - i.desde >= 2000);
  const acao = (rotulo: string, f: () => void) => (
    <Pressable accessibilityRole="button" onPress={f} style={s.cancelar}>
      <T style={s.cancelarTexto}>{rotulo}</T>
    </Pressable>
  );
  return (
    <View style={[s.dele, s.deleCaixa]}>
      <View style={s.deleLinha}>
        {i.miniatura ? (
          <Image source={{ uri: i.miniatura }} accessibilityLabel={i.nome} style={s.miniatura} />
        ) : (
          <Folhinha tipo={tipo ?? "texto"} selo={selo} t={38} />
        )}
        <Nome nome={i.nome} detalhe={linhaDoAnexo(i, true, agora)} tom={tom} />
      </View>
      {barra && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 6 }}>
          <Andamento quanto={i.enviado / Math.max(1, i.tamanho)} />
          {i.estado === "enviando" && acao("Cancelar", () => fila.tirar(i.chave))}
        </View>
      )}
      {i.estado === "falhou" && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 4 }}>
          {acao("Tentar de novo", () => fila.tentar(i.chave))}
        </View>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ o que ela fez

export function ArquivosDela({
  arquivos,
  montando,
  aoTrocar,
  dizer,
}: {
  arquivos: Arquivo[];
  /** o que ela começou a fazer e ainda não virou arquivo */
  montando?: { nome: string; tipo: TipoArquivo }[];
  aoTrocar: (a: Arquivo) => void;
  /** manda como mensagem dele; sem isto, o botão que pede algo a ela não aparece */
  dizer?: (texto: string) => void;
}) {
  const nomes = new Set(arquivos.map((a) => a.nome));
  const vindo = [
    ...arquivos.filter((a) => a.estado === "montando"),
    ...(montando ?? []).filter((m) => !nomes.has(m.nome)),
  ];
  const prontos = arquivos.filter((a) => a.estado === "pronto");
  return (
    <>
      {prontos.length > 1 ? (
        <View accessibilityLabel={`${prontos.length} arquivos da Alice`} style={s.varios}>
          {prontos.map((a, i) => (
            <LinhaDela key={a.id} a={a} primeira={!i} dizer={dizer} />
          ))}
        </View>
      ) : (
        prontos.map((a) => <CartaoDela key={a.id} a={a} dizer={dizer} />)
      )}
      {arquivos.map((a) =>
        a.estado === "apagado" ? (
          <Apagado key={a.id} a={a} />
        ) : a.estado === "falhou" ? (
          <NaoMontou key={a.id} a={a} aoTrocar={aoTrocar} />
        ) : null,
      )}
      {vindo.map((m) => (
        <EtapaViva key={m.nome} rotulo={fraseMontando(m.tipo)} />
      ))}
    </>
  );
}

function NaoMontou({ a, aoTrocar }: { a: Arquivo; aoTrocar: (a: Arquivo) => void }) {
  const { api, pcLigado } = useArquivos();
  const [ocupado, setOcupado] = useState(false);
  return (
    <Btn
      rotulo="Tentar de novo"
      accessibilityLabel={`Tentar de novo: ${a.nome}`}
      disabled={ocupado || !pcLigado}
      style={s.botao}
      onPress={() => {
        setOcupado(true);
        api
          .montarDeNovo(a.id)
          .then(aoTrocar, () => {})
          .finally(() => setOcupado(false));
      }}
    />
  );
}

function LinhaDela({ a, primeira, dizer }: { a: Arquivo; primeira: boolean; dizer?: (t: string) => void }) {
  const acoes = useAcoesDoArquivo(a);
  return (
    <View style={!primeira && { borderTopWidth: 1, borderTopColor: cor.linhaSuave }}>
      <View style={s.um}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Abrir ${a.nome}`}
          onPress={() => acoes.abrir({ conhecido: a })}
          style={s.umToque}
        >
          <Folhinha tipo={a.tipo} selo={a.selo} t={30} />
          <Nome nome={a.nome} detalhe={detalheDoArquivo(a)} tom={a.sumiu ? cor.apagar : cor.nevoa} />
        </Pressable>
        <TresPontos a={a} acoes={acoes} />
      </View>
      <View style={{ paddingRight: 8, paddingBottom: acoes.situacao || acoes.grande ? 10 : 0 }}>
        <CartaoDaVinda a={a} acoes={acoes} dizer={dizer} />
        <LinhaDoSalvo acoes={acoes} abrir={() => acoes.abrir({ conhecido: a })} />
      </View>
    </View>
  );
}

/** O cartão de um arquivo que ela fez. Também serve a quem mostra um arquivo fora da conversa. */
export function CartaoDela({ a, dizer }: { a: Arquivo; dizer?: (texto: string) => void }) {
  const { previa, abrir, pcLigado } = useArquivos();
  const acoes = useAcoesDoArquivo(a);
  const [p, setP] = useState<Previa | null>(null);
  const versao = versaoDo(a);
  // biome-ignore lint/correctness/useExhaustiveDependencies: pcLigado tenta de novo a que não veio
  useEffect(() => {
    if (a.sumiu || acoes.grande) return;
    let vivo = true;
    previa({ arquivo: a.id }, versao, { resumo: true, lado: 640 }).then(
      (r) => vivo && setP(r),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [previa, a.id, versao, a.sumiu, acoes.grande, pcLigado]);

  const st = acoes.situacao;
  if (acoes.grande || (st && st.tipo !== "salvo" && st.tipo !== "sem_espaco"))
    return <CartaoDaVinda a={a} acoes={acoes} dizer={dizer} />;
  const anterior = a.anterior;
  const comando = a.tipo === "texto" && ehComando(a.nome);
  return (
    <>
      <View accessibilityLabel={`Arquivo da Alice: ${a.nome}`} style={s.dela}>
        {p?.tipo === "planilha" && !!p.abas[0]?.linhas.length && (
          <View style={s.amostra} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Tabela linhas={p.abas[0].linhas.slice(0, 6)} />
          </View>
        )}
        {p?.tipo === "texto" && <ComecoDoTexto nome={a.nome} texto={p.texto} />}
        {p && p.tipo !== "planilha" && p.tipo !== "texto" && (
          <View style={s.lado} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {"imagem" in p ? (
              <Image source={{ uri: p.imagem }} style={{ width: 290, height: (290 * p.altura) / p.largura }} />
            ) : (
              <View style={{ width: 290 }}>
                <Papel p={p} pequeno />
              </View>
            )}
          </View>
        )}
        <View style={s.pe}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Folhinha tipo={a.tipo} selo={a.selo} />
            <View style={{ flex: 1 }}>
              <T accessibilityRole="header" style={s.titulo}>
                {a.nome}
              </T>
              <T style={[s.detalhe, { fontSize: 14, lineHeight: 20 }, a.sumiu && { color: cor.apagar }]}>
                {detalheDoArquivo(a)}
              </T>
            </View>
            <TresPontos a={a} acoes={acoes} />
          </View>
          {comando && <T style={s.mudou}>{FRASE_COMANDO_CELULAR}</T>}
          {anterior && a.tipo === "texto" && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginVertical: -12 }}>
              <T style={s.mudou}>{`Versão ${a.versao}.`}</T>
              <Ligacao rotulo="Ver o que mudou" aoTocar={() => acoes.abrir({ conhecido: a, mudou: true })} />
            </View>
          )}
          {anterior && a.tipo !== "texto" && (
            <Ligacao rotulo={`Ver a versão ${anterior.versao}`} aoTocar={() => abrir({ arquivo: anterior.id })} />
          )}
          {a.mudado_em && !a.sumiu && <T style={s.mudou}>{fraseMudou(a, new Date())}</T>}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Btn
              rotulo={comando ? "Ver o texto" : "Abrir"}
              style={s.botao}
              onPress={() => acoes.abrir({ conhecido: a })}
            />
            <Btn
              rotulo="Compartilhar"
              tipo="secundario"
              icone="compartilhar"
              style={s.botao}
              onPress={acoes.compartilhar}
            />
          </View>
        </View>
      </View>
      <LinhaDoSalvo acoes={acoes} abrir={() => acoes.abrir({ conhecido: a })} />
    </>
  );
}

// ------------------------------------------------------------------ o que ela leu nas pastas do PC

export function LeituraDaPasta({ l }: { l: LeituraPasta }) {
  const linha = linhaDaLeitura(l, true);
  if (linha)
    return (
      <View style={s.leitura}>
        <Desenho n="pasta" t={15} c={cor.nevoa} e={2} />
        <T style={[s.detalhe, { flex: 1 }]}>{linha.frase}</T>
      </View>
    );
  const { forte, resto } = avisoDaPasta(l, true, new Date());
  if (!forte) return <T style={[s.detalhe, { fontSize: 14, lineHeight: 21 }]}>{resto}</T>;
  return (
    <View accessibilityRole="alert" style={s.alerta}>
      <View style={{ marginTop: 1 }}>
        <Desenho n="alert" t={20} c={l.problema === "desligado" ? "#8A5200" : cor.apagar} e={2} />
      </View>
      <T style={s.alertaTexto}>
        <T style={[s.alertaTexto, { fontFamily: fonte.sansForte }]}>{`${forte} `}</T>
        {resto}
      </T>
    </View>
  );
}

// ------------------------------------------------------------------ as perguntas dela

export type AcoesDasPerguntas = {
  /** traz o PDF para a caixa, onde ele digita a senha */
  digitarSenha: (pasta: string, arquivo: string) => Promise<void>;
  /** manda como mensagem dele */
  dizer: (texto: string) => void;
};

/** Liberar uma pasta é só no PC: daqui dá para deixar o aviso esperando lá. */
function PastaNoPc({ p }: { p: Extract<PerguntaAlice, { tipo: "pasta" }> }) {
  const { api, pcLigado } = useArquivos();
  const { resolvida, erro, resolver } = useEsperaNoPc(api, p.id, p.resolvida);
  if (resolvida && resolvida !== NO_PC) return null;
  return (
    <View style={{ gap: 8, alignItems: "flex-start" }}>
      {resolvida ? (
        <T style={s.detalhe}>{DEIXEI_NO_PC}</T>
      ) : (
        <Btn rotulo="Me lembrar no PC" tipo="secundario" disabled={!pcLigado} onPress={() => resolver(NO_PC)} />
      )}
      {erro && (
        <T accessibilityRole="alert" style={s.detalhe}>
          {erro}
        </T>
      )}
    </View>
  );
}

export function PerguntaDela({ p, acoes }: { p: PerguntaAlice; acoes: AcoesDasPerguntas }) {
  const { api, pcLigado } = useArquivos();
  const [resolvida, setResolvida] = useState(p.resolvida);
  const [erro, setErro] = useState<string | null>(null);
  if (p.tipo === "pasta") return <PastaNoPc p={p} />;
  if (resolvida) return null;
  const resolver = (como: string) => {
    setResolvida(como);
    api.responderPergunta(p.id, como).catch(() => {});
  };
  if (p.tipo === "escolha")
    return (
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {p.opcoes.map((o, i) => (
          <Btn
            key={o}
            rotulo={o}
            tipo={i ? "secundario" : "primario"}
            disabled={!pcLigado}
            style={s.botao}
            onPress={() => {
              resolver(o);
              acoes.dizer(o);
            }}
          />
        ))}
      </View>
    );
  return (
    <>
      <Btn
        rotulo="Digitar a senha"
        tipo="secundario"
        disabled={!pcLigado}
        style={s.botao}
        onPress={() =>
          acoes.digitarSenha(p.pasta_id, p.arquivo).then(
            () => resolver("abriu"),
            (e: Error) => setErro(e.message),
          )
        }
      />
      {erro && (
        <T accessibilityRole="alert" style={s.detalhe}>
          {erro}
        </T>
      )}
    </>
  );
}

const s = StyleSheet.create({
  fotoSo: { width: 230, height: 172, borderRadius: 14 },
  fotos: { flexDirection: "row", gap: 4 },
  fotoPequena: { width: 92, height: 92, borderRadius: 10 },
  mais: {
    position: "absolute",
    top: 0,
    left: 0,
    backgroundColor: "rgba(27,31,59,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  maisTexto: { color: cor.branco, fontSize: 20, fontFamily: fonte.sansForte },
  dele: { width: "100%", maxWidth: 290, gap: 8 },
  deleCaixa: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, gap: 0 },
  deleLinha: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  miniatura: { width: 38, height: 46, borderRadius: 6 },
  nome: { fontSize: 15, lineHeight: 20, fontFamily: fonte.sansForte },
  detalhe: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  cancelar: { alignSelf: "flex-end", minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  cancelarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansForte },
  apagado: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#A5A9C6",
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    maxWidth: 290,
  },
  apagadoTexto: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  dela: {
    width: "100%",
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    overflow: "hidden",
  },
  amostra: { maxHeight: 176, overflow: "hidden", borderBottomWidth: 1, borderBottomColor: cor.linha },
  lado: { height: 190, backgroundColor: "#E3E5F3", overflow: "hidden", alignItems: "center", paddingTop: 16 },
  pe: { paddingVertical: 14, paddingHorizontal: 16, gap: 12 },
  titulo: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  mudou: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  botao: { alignSelf: "flex-start", paddingHorizontal: 16 },
  varios: {
    width: "100%",
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    paddingVertical: 4,
    paddingLeft: 16,
    paddingRight: 8,
  },
  um: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64 },
  umToque: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64 },
  leitura: { flexDirection: "row", alignItems: "center", gap: 6 },
  alerta: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 18,
  },
  alertaTexto: { flex: 1, fontSize: 15, lineHeight: 23 },
});
