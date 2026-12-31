/** Uma nota aberta no celular: o texto, quem lê, onde ela usou e as versões. */
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { ErroDaApi, type NotaAberta, partesDaNota, quandoUsou } from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { Abrindo, f, NaoAbriu, Nota, Vazio } from "../ferramentas/pecas";
import { fonte } from "../tema";
import { EscreverNota } from "./Dados";
import {
  type Aviso,
  Cab,
  copiarAberto,
  FolhaDeAcoes,
  FolhaDeSim,
  g,
  LinhaCom,
  Link,
  type Pergunta,
  Tarja,
  TopoCom,
  usePareado,
} from "./pecas";

const O_QUE = { criou: "Você criou", mudou: "Você mudou", completou: "Ela completou" };

export function NotaDeDados({
  id,
  voltar,
  abrirItem,
  abrirConversa,
}: {
  id: string;
  voltar: () => void;
  abrirItem: (id: string) => void;
  abrirConversa: (id: string, titulo: string) => void;
}) {
  const { api, estado, canal, pcLigado } = usePareado();
  const [nota, setNota] = useState<NotaAberta | null>(null);
  const [sumiu, setSumiu] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<"menu" | "editar" | null>(null);
  const [antiga, setAntiga] = useState<{ id: number; nome: string; texto: string; em: string } | null>(null);
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const falhou = (e: unknown) => setErro((e as Error).message);
  const carregar = useCallback(
    () =>
      api.nota(id).then(
        (n) => {
          setNota(n);
          setErro(null);
        },
        (e) => (e instanceof ErroDaApi && e.codigo === "inexistente" ? setSumiu(true) : setErro(e.message)),
      ),
    [api, id],
  );
  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);

  if (!nota)
    return (
      <Tela>
        <TopoCom volta="Dados e notas" titulo="" aoVoltar={voltar} />
        <View style={[g.corpo, { marginTop: 16 }]}>
          {estado.tipo === "pronto" && !estado.pcLigado ? (
            <Nota texto="Os seus dados ficam no PC. Ligue o PC de casa para ver e copiar." />
          ) : sumiu ? (
            <Vazio titulo="Esta nota não existe mais" texto="Foi apagada ou levada para o cofre." />
          ) : erro ? (
            <NaoAbriu texto={`**Não consegui abrir a nota.** ${erro}`} tentar={carregar} />
          ) : (
            <Abrindo />
          )}
        </View>
      </Tela>
    );

  const proteger = () =>
    setPergunta({
      titulo: `Passar ${nota.nome} para o cofre?`,
      texto: "A Alice deixa de ler a nota e as versões antigas são apagadas. Ela continua sabendo que a nota existe.",
      sim: "Passar para o cofre",
      fazer: async () => abrirItem((await api.protegerNota(id)).item),
    });
  const apagar = () =>
    setPergunta({
      titulo: `Apagar ${nota.nome}?`,
      texto: "A nota e as versões dela saem do seu PC e não dá para desfazer.",
      sim: "Apagar",
      perigo: true,
      fazer: async () => {
        await api.apagarNota(id);
        voltar();
      },
    });
  const atual = nota.versoes[0]?.id;
  return (
    <Tela>
      <TopoCom
        volta="Dados e notas"
        titulo={nota.nome}
        sub="Nota aberta, você e a Alice leem"
        aoVoltar={voltar}
        botao={{
          rotulo: `Mais ações: ${nota.nome}`,
          aoTocar: () => setAberta("menu"),
          pontos: true,
          desligado: !pcLigado,
        }}
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[g.corpo, !!aviso && { paddingBottom: 88 }]}>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} style={{ marginHorizontal: 0 }} />
        {erro && (
          <View style={{ marginTop: 14 }}>
            <Nota tom="bad" texto={erro} />
          </View>
        )}
        {antiga && (
          <View style={{ marginTop: 14 }}>
            <Nota
              texto={`Você está vendo a nota como era: ${quandoUsou(antiga.em).toLowerCase().replace(/\.$/, "")}. A Alice usa a atual.`}
            >
              <View style={f.botoes}>
                <Btn
                  rotulo="Usar esta versão"
                  tipo="secundario"
                  onPress={() =>
                    api.editarNota(id, { nome: antiga.nome, texto: antiga.texto }).then((n) => {
                      setNota(n);
                      setAntiga(null);
                    }, falhou)
                  }
                />
                <Btn rotulo="Voltar à atual" tipo="texto" onPress={() => setAntiga(null)} />
              </View>
            </Nota>
          </View>
        )}
        <View style={{ marginTop: 16, gap: 14 }}>
          {partesDaNota((antiga ?? nota).texto).map((bloco, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
            <T key={i} selectable style={{ fontSize: 16, lineHeight: 25.6 }}>
              {bloco.map((x, j) => (
                <T
                  // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do texto
                  key={j}
                  style={{ fontSize: 16, lineHeight: 25.6, fontFamily: x.titulo ? fonte.sansForte : fonte.sans }}
                >
                  {`${j ? "\n" : ""}${x.texto}`}
                </T>
              ))}
            </T>
          ))}
        </View>
        {nota.usos.length > 0 && (
          <>
            <Cab titulo="Onde ela usou" />
            {nota.usos.map((u, n) => (
              <Pressable
                key={`${u.conversa}${u.em}`}
                accessibilityRole="button"
                onPress={() => abrirConversa(u.conversa, u.titulo)}
              >
                <LinhaCom
                  icone="chat"
                  titulo={u.titulo}
                  ultima={n === nota.usos.length - 1}
                  sub={quandoUsou(u.em, undefined, true)}
                />
              </Pressable>
            ))}
          </>
        )}
        <Cab titulo="Versões" />
        {nota.versoes.map((v, n) => (
          <LinhaCom
            key={v.id}
            icone="historico"
            titulo={O_QUE[v.o_que]}
            ultima={n === nota.versoes.length - 1}
            acao={
              <Link
                rotulo="Ver"
                dizer={`Ver a versão: ${O_QUE[v.o_que]}, ${quandoUsou(v.em)}`}
                desligado={!pcLigado}
                aoTocar={() =>
                  v.id === atual
                    ? setAntiga(null)
                    : api.versaoDaNota(id, v.id).then((a) => setAntiga({ ...a, id: v.id }), falhou)
                }
              />
            }
            sub={quandoUsou(v.em, undefined, true)}
          />
        ))}
      </ScrollView>
      {aviso && <Tarja aviso={aviso} aoSumir={() => setAviso(null)} />}
      {aberta === "menu" && (
        <FolhaDeAcoes
          de={nota.nome}
          aoFechar={() => setAberta(null)}
          acoes={[
            { icone: "pen", rotulo: "Editar", fazer: () => setAberta("editar") },
            { icone: "copiar", rotulo: "Copiar o texto", fazer: () => copiarAberto(nota.texto, nota.nome, setAviso) },
            { icone: "lock", rotulo: "Passar para o cofre", fazer: proteger },
            { icone: "trash", rotulo: "Apagar a nota", perigo: true, fazer: apagar },
          ]}
        />
      )}
      {aberta === "editar" && (
        <EscreverNota
          titulo={`Editar ${nota.nome}`}
          sim="Salvar"
          nome={nota.nome}
          texto={nota.texto}
          semQuem
          aoFechar={() => setAberta(null)}
          aoGuardar={async (n) => {
            setNota(await api.editarNota(id, { nome: n.nome, texto: n.texto }));
            setAntiga(null);
            setAberta(null);
          }}
        />
      )}
      {pergunta && <FolhaDeSim {...pergunta} aoFechar={() => setPergunta(null)} />}
    </Tela>
  );
}
