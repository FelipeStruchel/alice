/** Dados e notas no celular: a segunda aba de "O que a Alice sabe". */
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useDadoNovo } from "../../comum/guardados";
import {
  type ApiAlice,
  type Dado,
  type DadosENotas,
  NOME_SABE,
  nomeDaSugestao,
  quandoMudou,
  resumoDaSugestao,
  type SugestaoGuardar,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Alerta } from "../componentes/lembretes";
import { Tela } from "../componentes/Tela";
import { Abrindo, f, Marcar, NaoAbriu, Nota, Vazio } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import {
  type Aviso,
  Cab,
  Campos,
  CampoTexto,
  copiarAberto,
  FolhaDeAcoes,
  FolhaDeSim,
  g,
  LinhaDoItem,
  Link,
  Marca,
  type Pergunta,
  Procurar,
  Radios,
  Tarja,
  TelaDeEscrever,
  TopoCom,
  usePareado,
} from "./pecas";

export function AbasSabe({ qual, aoMudar }: { qual: "lembrancas" | "dados"; aoMudar: () => void }) {
  return (
    <View accessibilityRole="tablist" style={s.abas}>
      {(
        [
          ["lembrancas", "Lembranças"],
          ["dados", "Dados e notas"],
        ] as const
      ).map(([a, rotulo]) => (
        <Pressable
          key={a}
          accessibilityRole="tab"
          accessibilityState={{ selected: a === qual }}
          onPress={a === qual ? undefined : aoMudar}
          style={[s.aba, a === qual && { borderBottomColor: cor.ultramar }]}
        >
          <T style={[s.abaTexto, a === qual && { color: cor.tinta, fontFamily: fonte.sansForte }]}>{rotulo}</T>
        </Pressable>
      ))}
    </View>
  );
}

type Aberta =
  | { o: "mais" }
  | { o: "novo" }
  | { o: "nota" }
  | { o: "grupo"; sobre: string }
  | { o: "dado"; dado: Dado }
  | { o: "proteger"; dado: Dado }
  | { o: "sugestao"; s: SugestaoGuardar };

export function Dados({
  procurar = "",
  voltar,
  verLembrancas,
  abrirItem,
  abrirNota,
}: {
  procurar?: string;
  voltar: () => void;
  verLembrancas: (busca?: string) => void;
  abrirItem: (id: string) => void;
  abrirNota: (id: string) => void;
}) {
  const { api, estado, canal, pcLigado } = usePareado();
  const [d, setD] = useState<DadosENotas | null>(null);
  const [erro, setErro] = useState(false);
  const [ruim, setRuim] = useState<string | null>(null);
  const [busca, setBusca] = useState(procurar);
  const [aberta, setAberta] = useState<Aberta | null>(null);
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const pedido = useRef(0);
  const q = busca.trim();

  const carregar = useCallback(async () => {
    pedido.current += 1;
    const n = pedido.current;
    try {
      const r = await api.dados(q);
      if (n !== pedido.current) return;
      setD(r);
      setErro(false);
    } catch {
      if (n === pedido.current) setErro(true);
    }
  }, [api, q]);
  const abriu = useRef(false);
  useEffect(() => {
    if (!pcLigado) return;
    const t = setTimeout(carregar, abriu.current ? 250 : 0);
    abriu.current = true;
    return () => clearTimeout(t);
  }, [pcLigado, carregar]);

  const fazer = async (acao: () => Promise<unknown>) => {
    setRuim(null);
    try {
      await acao();
      await carregar();
    } catch (e) {
      setRuim((e as Error).message);
    }
  };
  const dispensar = (x: SugestaoGuardar) =>
    fazer(async () => {
      await api.dispensarSugestao(x.id);
      setAviso({
        texto: `Dispensei ${nomeDaSugestao(x)}.`,
        botao: "Desfazer",
        fazer: () => {
          setAviso(null);
          fazer(() => api.voltarSugestao(x.id));
        },
      });
    });
  const guardarSugestao = (x: SugestaoGuardar, n?: { nome: string; texto: string }) =>
    fazer(async () => {
      const r = await api.guardarSugestao(x.id, n);
      setAviso({
        texto: `${n?.nome ?? nomeDaSugestao(x)} está em Dados e notas.`,
        ...(r.tipo === "nota" && { botao: "Abrir", fazer: () => abrirNota(r.id) }),
      });
    });
  const apagar = (dado: Dado) =>
    setPergunta({
      titulo: `Apagar ${dado.sobre}, ${dado.nome}?`,
      texto: "A Alice deixa de ter o valor exato. O que você contou na conversa continua como lembrança.",
      sim: "Apagar",
      perigo: true,
      fazer: async () => {
        await api.apagarDado(dado.id);
        setPergunta(null);
        await carregar();
      },
    });
  const fechar = () => setAberta(null);

  const desligado = estado.tipo === "pronto" && !estado.pcLigado;
  const nada = d && !d.grupos.length && !d.notas.length;
  const vazio = nada && d.vazio && !d.sugestoes.length;
  return (
    <Tela>
      <TopoCom
        volta="Mais"
        titulo={NOME_SABE}
        aoVoltar={voltar}
        botao={{ rotulo: "Novo dado ou nota", aoTocar: () => setAberta({ o: "mais" }), desligado: !pcLigado }}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[g.corpo, !!aviso && { paddingBottom: 88 }]}
        keyboardShouldPersistTaps="handled"
      >
        <AbasSabe qual="dados" aoMudar={() => verLembrancas()} />
        {desligado ? (
          <View style={{ marginTop: 16 }}>
            <Nota texto="Os seus dados ficam no PC. Ligue o PC de casa para ver e copiar." />
          </View>
        ) : (
          <>
            <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} style={{ marginHorizontal: 0 }} />
            {d && !vazio && <Procurar valor={busca} aoMudar={setBusca} rotulo="Procurar nos dados e nas notas" />}
            {ruim && (
              <View style={{ marginTop: 14 }}>
                <Nota tom="bad" texto={ruim} />
              </View>
            )}
            {!d && !erro && <Abrindo />}
            {!d && erro && (
              <NaoAbriu
                texto="**Não consegui abrir os dados.** Eles continuam guardados no seu PC."
                tentar={carregar}
              />
            )}
            {d && !q && d.sugestoes.length > 0 && (
              <Sugestoes
                lista={d.sugestoes}
                abrir={(x) => setAberta({ o: "sugestao", s: x })}
                guardar={guardarSugestao}
                dispensar={dispensar}
              />
            )}
            {nada &&
              (q ? (
                <>
                  <Vazio
                    titulo={`Nada com "${q}"`}
                    texto="A busca olha os nomes, os valores abertos e o texto das notas."
                  />
                  <Btn
                    rotulo="Procurar nas lembranças"
                    tipo="secundario"
                    style={{ alignSelf: "flex-start", marginTop: 14 }}
                    onPress={() => verLembrancas(q)}
                  />
                </>
              ) : (
                <Vazio
                  titulo="Nada guardado ainda"
                  texto={'Conte na conversa, como "a placa do carro é ABC1D23", ou toque no + para escrever aqui.'}
                />
              ))}
            {d?.grupos.map((x) => (
              <View key={x.sobre}>
                <Cab titulo={x.sobre} />
                {x.itens.map((i, n) => (
                  <LinhaDoDado
                    key={i.id}
                    dado={i}
                    ultima={n === x.itens.length - 1}
                    copiar={() => copiarAberto(i.valor, i.nome, setAviso)}
                    abrirNoCofre={() => i.cofre_id && abrirItem(i.cofre_id)}
                    aoSegurar={() => setAberta({ o: "dado", dado: i })}
                  />
                ))}
              </View>
            ))}
            {!!d?.notas.length && (
              <>
                <Cab titulo="Notas" />
                {d.notas.map((n, i) => (
                  <LinhaDoItem
                    key={n.id}
                    tipo="nota"
                    nome={n.nome}
                    sub={`Mudou ${quandoMudou(n.mudada_em).toLowerCase()}`}
                    ultima={i === d.notas.length - 1}
                    aoTocar={() => abrirNota(n.id)}
                  />
                ))}
              </>
            )}
            {d && !q && (
              <View style={s.ligar}>
                <View style={{ flex: 1 }}>
                  <T style={f.linhaTitulo}>Sugerir o que vale guardar</T>
                  <T style={f.linhaSub}>Desligado, ela para de sugerir. O que já está guardado não muda.</T>
                </View>
                <Switch
                  accessibilityLabel="Sugerir o que vale guardar"
                  value={d.sugerir}
                  onValueChange={(v) => fazer(() => api.ligarSugestoes(v))}
                  trackColor={{ true: cor.ultramar, false: cor.linhaForte }}
                  thumbColor={cor.branco}
                />
              </View>
            )}
          </>
        )}
      </ScrollView>
      {aviso && <Tarja aviso={aviso} aoSumir={() => setAviso(null)} />}
      {aberta?.o === "mais" && (
        <FolhaDeAcoes
          de="Guardar aqui"
          aoFechar={fechar}
          acoes={[
            { icone: "etiqueta", rotulo: "Novo dado", fazer: () => setAberta({ o: "novo" }) },
            { icone: "nota", rotulo: "Nova nota", fazer: () => setAberta({ o: "nota" }) },
          ]}
        />
      )}
      {aberta?.o === "dado" && (
        <FolhaDeAcoes
          de={`${aberta.dado.sobre}, ${aberta.dado.nome}`}
          aoFechar={fechar}
          acoes={[
            { icone: "pen", rotulo: "Mudar", fazer: () => setAberta({ o: "grupo", sobre: aberta.dado.sobre }) },
            {
              icone: "lock",
              rotulo: "Proteger no cofre",
              fazer: () => setAberta({ o: "proteger", dado: aberta.dado }),
            },
            { icone: "trash", rotulo: "Apagar", perigo: true, fazer: () => apagar(aberta.dado) },
          ]}
        />
      )}
      {(aberta?.o === "novo" || aberta?.o === "grupo") && (
        <EscreverDado
          api={api}
          grupo={aberta.o === "grupo" ? d?.grupos.find((x) => x.sobre === aberta.sobre) : undefined}
          aoFechar={fechar}
          aoGuardar={({ sobre, item }) => {
            fechar();
            if (aberta.o === "novo")
              setAviso(
                item
                  ? { texto: `${sobre} está no cofre.`, botao: "Ver", fazer: () => abrirItem(item) }
                  : { texto: `${sobre} está em Dados e notas.` },
              );
            carregar();
          }}
        />
      )}
      {aberta?.o === "nota" && (
        <EscreverNota
          titulo="Nova nota"
          aoFechar={fechar}
          aoGuardar={async (n) => {
            const { id = "", item } = await api.guardarNota(n);
            fechar();
            setAviso(
              item
                ? { texto: `${n.nome} está no cofre.`, botao: "Ver", fazer: () => abrirItem(item) }
                : { texto: `${n.nome} está em Dados e notas.`, botao: "Abrir", fazer: () => abrirNota(id) },
            );
            carregar();
          }}
        />
      )}
      {aberta?.o === "sugestao" && (
        <EscreverNota
          titulo="Antes de guardar"
          sim={aberta.s.tipo === "nota" ? "Guardar a nota" : "Guardar"}
          nome={nomeDaSugestao(aberta.s)}
          texto={aberta.s.linhas.map(([n, v]) => (n ? `${n}: ${v}` : v)).join("\n")}
          semQuem
          aoFechar={fechar}
          aoGuardar={async (n) => {
            const x = aberta.s;
            fechar();
            await guardarSugestao(x, x.tipo === "nota" ? n : undefined);
          }}
        />
      )}
      {aberta?.o === "proteger" && (
        <ProtegerDado
          api={api}
          dado={aberta.dado}
          aoFechar={fechar}
          aoProteger={(r) => {
            fechar();
            setAviso({
              texto: `${aberta.dado.nome} está no cofre.`,
              ...(r && { botao: "Ver", fazer: () => abrirItem(r.item) }),
            });
            carregar();
          }}
        />
      )}
      {pergunta && <FolhaDeSim {...pergunta} aoFechar={() => setPergunta(null)} />}
    </Tela>
  );
}

function Sugestoes({
  lista,
  abrir,
  guardar,
  dispensar,
}: {
  lista: SugestaoGuardar[];
  abrir: (s: SugestaoGuardar) => void;
  guardar: (s: SugestaoGuardar) => void;
  dispensar: (s: SugestaoGuardar) => void;
}) {
  return (
    <>
      <Cab titulo="A Alice sugere guardar" conta={lista.length} />
      {lista.map((x, i) => (
        <View key={x.id} style={[s.sugestao, i < lista.length - 1 && f.divisa]}>
          <Marca tipo={x.tipo} />
          <View style={{ flex: 1 }}>
            <Pressable accessibilityRole="button" onPress={() => abrir(x)}>
              <T style={f.linhaTitulo}>{nomeDaSugestao(x)}</T>
              <T style={[f.linhaSub, { marginTop: 0 }]}>
                {`${resumoDaSugestao(x)}${x.de.quem ? `, de ${x.de.quem}, no WhatsApp` : ""}`}
              </T>
            </Pressable>
            <View style={[f.botoes, { marginTop: 10 }]}>
              <Btn rotulo="Guardar" tipo="secundario" style={s.botao} onPress={() => guardar(x)} />
              <Btn rotulo="Dispensar" tipo="texto" style={s.botao} onPress={() => dispensar(x)} />
            </View>
          </View>
        </View>
      ))}
    </>
  );
}

function LinhaDoDado({
  dado,
  ultima,
  copiar,
  abrirNoCofre,
  aoSegurar,
}: {
  dado: Dado;
  ultima: boolean;
  copiar: () => void;
  abrirNoCofre: () => void;
  aoSegurar: () => void;
}) {
  const noCofre = !!dado.cofre_id;
  return (
    <View style={[s.dado, !ultima && f.divisa]}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={noCofre ? undefined : "Abre mudar, proteger e apagar"}
        onPress={noCofre ? abrirNoCofre : aoSegurar}
        style={{ flex: 1 }}
      >
        <T style={s.dadoNome}>{dado.nome}</T>
        <T style={noCofre ? s.noCofre : s.dadoValor}>{noCofre ? "Protegido, no cofre" : dado.valor}</T>
      </Pressable>
      <Link
        rotulo={noCofre ? "Abrir" : "Copiar"}
        dizer={noCofre ? `Abrir ${dado.nome} no cofre` : `Copiar ${dado.nome}`}
        aoTocar={noCofre ? abrirNoCofre : copiar}
      />
    </View>
  );
}

type Quem = "alice" | "eu";
function QuemPodeLer({ valor, nota, aoMudar }: { valor: Quem; nota?: boolean; aoMudar: (q: Quem) => void }) {
  return (
    <View>
      <T style={[f.rotulo, { marginBottom: 4 }]}>Quem pode ler?</T>
      <Radios
        rotulo="Quem pode ler?"
        forte
        valor={valor}
        aoMudar={aoMudar}
        opcoes={[
          { valor: "alice", texto: "Eu e a Alice", ajuda: "Ela usa quando precisar e repete igual." },
          {
            valor: "eu",
            texto: "Só eu",
            ajuda: nota
              ? "Vai para o cofre. A Alice sabe que a nota existe, mas não lê nem usa."
              : "Vai para o cofre. Ela usa com o seu sim, sem ler.",
          },
        ]}
      />
    </View>
  );
}

export function EscreverDado({
  api,
  grupo,
  aoGuardar,
  aoFechar,
}: {
  api: ApiAlice;
  grupo?: { sobre: string; itens: Dado[] };
  aoGuardar: (r: { sobre: string; item?: string }) => void;
  aoFechar: () => void;
}) {
  const d = useDadoNovo({ api, grupo, aoGuardar });
  return (
    <TelaDeEscrever
      titulo={grupo ? `Editar ${grupo.sobre}` : "Novo dado"}
      sim={grupo ? "Salvar" : "Guardar"}
      ocupado={d.ocupado}
      aoEnviar={() => d.guardar()}
      aoFechar={aoFechar}
      extra={d.erro && <Alerta texto={d.erro} />}
    >
      <CampoTexto rotulo="Sobre o quê?" valor={d.sobre} aoMudar={d.setSobre} />
      <Campos campos={d.campos} erro={d.falta} aoMudar={d.setCampos} />
      {d.jaTem && (
        <View style={{ gap: 10 }}>
          <Alerta texto={d.jaTem.texto} />
          <View style={f.botoes}>
            <Btn
              rotulo="Trocar o valor"
              tipo="secundario"
              disabled={d.ocupado}
              onPress={() => d.guardar({ trocar: true })}
            />
            <Btn
              rotulo={`Guardar como ${d.jaTem.nome} 2`}
              tipo="secundario"
              disabled={d.ocupado}
              onPress={() => d.guardar({ com_numero: true })}
            />
          </View>
        </View>
      )}
      {!grupo && <QuemPodeLer valor={d.quem} aoMudar={d.setQuem} />}
    </TelaDeEscrever>
  );
}

export function EscreverNota({
  titulo,
  sim = "Guardar",
  nome: antes = "",
  texto: textoAntes = "",
  semQuem,
  aoGuardar,
  aoFechar,
}: {
  titulo: string;
  sim?: string;
  nome?: string;
  texto?: string;
  /** editando: quem lê muda na tela da nota, não aqui */
  semQuem?: boolean;
  aoGuardar: (n: { nome: string; texto: string; quem: Quem }) => Promise<void>;
  aoFechar: () => void;
}) {
  const [nome, setNome] = useState(antes);
  const [texto, setTexto] = useState(textoAntes);
  const [quem, setQuem] = useState<Quem>("alice");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <TelaDeEscrever
      titulo={titulo}
      sim={sim}
      ocupado={ocupado}
      aoFechar={aoFechar}
      extra={erro && <Alerta texto={erro} />}
      aoEnviar={() => {
        if (!nome.trim() || !texto.trim()) return setErro(nome.trim() ? "Escreva a nota." : "Dê um nome para a nota.");
        setOcupado(true);
        setErro(null);
        aoGuardar({ nome: nome.trim(), texto, quem }).catch((e: Error) => {
          setErro(e.message);
          setOcupado(false);
        });
      }}
    >
      <CampoTexto rotulo="Nome" valor={nome} aoMudar={setNome} />
      <CampoTexto rotulo="Nota" valor={texto} aoMudar={setTexto} linhas={semQuem ? 12 : 6} />
      {!semQuem && <QuemPodeLer nota valor={quem} aoMudar={setQuem} />}
    </TelaDeEscrever>
  );
}

/** "Proteger Placa no cofre?", com a mensagem em que ele contou, se ela ainda existe. */
export function ProtegerDado({
  api,
  dado,
  proteger,
  aoProteger,
  aoFechar,
}: {
  api: ApiAlice;
  dado: Pick<Dado, "id" | "nome">;
  /** quem protege é o cartão da conversa, que também muda */
  proteger?: (esquecer: boolean) => Promise<void>;
  aoProteger: (r?: { item: string; nome: string }) => void;
  aoFechar: () => void;
}) {
  const [antes, setAntes] = useState<{ mensagens: number; titulo: string } | null>(null);
  const [esquecer, setEsquecer] = useState(true);
  useEffect(() => {
    api.antesDeProteger(dado.id).then(setAntes, () => setAntes({ mensagens: 0, titulo: "" }));
  }, [api, dado.id]);
  const n = antes?.mensagens ?? 0;
  if (!antes) return null;
  return (
    <FolhaDeSim
      titulo={`Proteger ${dado.nome} no cofre?`}
      texto="A Alice deixa de ler o valor e passa a pedir o seu sim para usar."
      sim="Proteger"
      aoFechar={aoFechar}
      fazer={async () => {
        const junto = esquecer && n > 0;
        if (proteger) {
          await proteger(junto);
          aoProteger();
        } else aoProteger(await api.protegerDado(dado.id, junto));
      }}
    >
      {n > 0 && (
        <View>
          <Marcar
            rotulo={
              n === 1
                ? "Esquecer também a mensagem em que você contou"
                : "Esquecer também as mensagens em que você contou"
            }
            ligado={esquecer}
            aoMudar={setEsquecer}
          />
          <T style={[f.pequeno, { marginLeft: 32 }]}>
            {`Sem isso, ela ainda acha o valor ${antes.titulo ? `em ${antes.titulo}` : "na conversa"}${n === 1 ? "." : " e em outras mensagens."}`}
          </T>
        </View>
      )}
    </FolhaDeSim>
  );
}

const s = StyleSheet.create({
  abas: { flexDirection: "row", gap: 4, marginTop: 14, borderBottomWidth: 1, borderBottomColor: cor.linha },
  aba: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  abaTexto: { fontSize: 15, fontFamily: fonte.sansMedia, color: cor.nevoa },
  sugestao: { flexDirection: "row", gap: 12, paddingVertical: 12 },
  botao: { paddingHorizontal: 16 },
  dado: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11 },
  dadoNome: { fontSize: 14, lineHeight: 19.6, color: cor.nevoa },
  dadoValor: { fontSize: 17, lineHeight: 23.8, fontFamily: fonte.sansForte },
  noCofre: { fontSize: 15, lineHeight: 23.8, color: cor.nevoa },
  ligar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 24,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
  },
});
