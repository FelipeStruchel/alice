/** Um item do cofre no celular: o que está guardado, a validade, quem pode usar e onde já foi usado. */
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ateLongo,
  comAno,
  comoPode,
  ErroDaApi,
  fraseDaTroca,
  type ItemAberto,
  type Liberacao,
  quandoUsou,
  semanaEDia,
  sobreApagar,
  TIPOS_ITEM,
  usoCurto,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { Abrindo, f, NaoAbriu, Nota, Vazio } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { GuardarSegredo, MudarValidade, TrocarSegredo } from "./Escrever";
import {
  type AcaoDaFolha,
  type Aviso,
  Bolas,
  Cab,
  copiarAberto,
  FolhaDeAcoes,
  FolhaDeSim,
  g,
  LinhaCom,
  Link,
  type Pergunta,
  SeloValidade,
  segundos,
  Tarja,
  Tirar,
  TopoCom,
  usePareado,
  useRevelar,
} from "./pecas";

type Aberta = "editar" | "trocar" | "validade" | "menu" | null;
const iconeDeQuem = (l: Liberacao) => (l.quem === "navegador" ? "globe" : l.quem === "whatsapp" ? "chat" : "plug");

export function ItemDoCofre({
  id,
  trocar,
  volta = "Cofre",
  voltar,
  abrirNota,
  abrirDados,
}: {
  id: string;
  /** o aviso de que venceu chega com a tela de trocar aberta */
  trocar?: boolean;
  volta?: string;
  voltar: () => void;
  abrirNota: (id: string) => void;
  abrirDados: () => void;
}) {
  const { api, estado, canal, pcLigado } = usePareado();
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const rev = useRevelar(api, setAviso);
  const [item, setItem] = useState<ItemAberto | null>(null);
  const [sumiu, setSumiu] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<Aberta>(trocar ? "trocar" : null);
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [textoDaNota, setTextoDaNota] = useState("");
  const [trocou, setTrocou] = useState<string | null>(null);

  const carregar = useCallback(
    () =>
      api.itemDoCofre(id).then(
        (i) => {
          setItem(i);
          setErro(null);
        },
        (e) => (e instanceof ErroDaApi && e.codigo === "inexistente" ? setSumiu(true) : setErro(e.message)),
      ),
    [api, id],
  );
  // cada vez que um valor aparece, a lista de aberturas muda
  // biome-ignore lint/correctness/useExhaustiveDependencies: também quando o que está à vista muda
  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar, rev.visto]);

  const desligado = estado.tipo === "pronto" && !estado.pcLigado;
  if (!item || desligado)
    return (
      <Tela>
        <TopoCom volta={volta} titulo={item?.nome ?? ""} aoVoltar={voltar} />
        <View style={[g.corpo, { marginTop: 16 }]}>
          {desligado ? (
            <Nota texto="O cofre fica no seu PC. Ligue o PC de casa para abrir." />
          ) : sumiu ? (
            <Vazio titulo="Isto não está mais no cofre" texto="Foi apagado ou levado para Dados e notas." />
          ) : erro ? (
            <NaoAbriu texto={`**Não consegui abrir.** ${erro}`} tentar={carregar} />
          ) : (
            <Abrindo />
          )}
        </View>
      </Tela>
    );

  const { tipo } = item;
  const comSenha = tipo === "login" || tipo === "chave";
  const fechou = (i: ItemAberto) => {
    setItem(i);
    setAberta(null);
    setTextoDaNota("");
  };
  const tirar = (l: Liberacao) =>
    setPergunta({
      titulo: `Tirar o acesso do ${l.quem_titulo.replace(" da Alice", "")}?`,
      texto: "Vale na hora. Se ele precisar de novo, pergunta para você.",
      sim: "Tirar o acesso",
      fazer: async () => {
        setItem(await api.tirarLiberacao(l.id));
        setPergunta(null);
      },
    });
  const deixarLer = (campo?: string) =>
    setPergunta({
      titulo: `Deixar a Alice ler ${campo || item.nome}?`,
      texto: `${tipo === "nota" ? "Ela" : "Ele"} sai do cofre e vai para Dados e notas. A Alice passa a usar sem perguntar, mas mandar para outra pessoa continua esperando o seu sim.`,
      sim: "Deixar ler",
      fazer: async () => {
        setPergunta(null);
        const r = await rev.comDigital(`Confirme para a Alice ler ${campo || item.nome}`, (c) =>
          api.deixarLer(id, { campo, ...c }),
        );
        if (r) r.tipo === "nota" ? abrirNota(r.id) : abrirDados();
      },
    });
  const apagar = () =>
    setPergunta({
      titulo: `Apagar ${item.nome} do cofre?`,
      texto: sobreApagar(item),
      sim: "Apagar",
      perigo: true,
      fazer: async () => {
        await api.apagarDoCofre(id);
        voltar();
      },
    });
  const editar = async () => {
    if (tipo === "nota") {
      const r = await rev.comDigital(`Confirme para editar ${item.nome}`, (c) =>
        api.mostrarDoCofre(id, { campo: "", ...c }),
      );
      if (!r) return;
      setTextoDaNota(r.valor);
    }
    setAberta("editar");
  };
  const acoes: AcaoDaFolha[] = [
    { icone: "pen", rotulo: "Editar", fazer: editar },
    ...(comSenha
      ? [
          {
            icone: "refresh" as const,
            rotulo: tipo === "login" ? "Trocar a senha" : "Trocar a chave",
            fazer: () => setAberta("trocar"),
          },
        ]
      : []),
    { icone: "clock", rotulo: item.vence_em ? "Mudar a data" : "Pôr uma data", fazer: () => setAberta("validade") },
    ...(tipo === "nota" ? [{ icone: "eye" as const, rotulo: "Deixar a Alice ler", fazer: () => deixarLer() }] : []),
    ...(tipo === "dado"
      ? item.campos.map((c) => ({ icone: "eye" as const, rotulo: `Deixar ler ${c}`, fazer: () => deixarLer(c) }))
      : []),
    { icone: "trash", rotulo: "Apagar do cofre", perigo: true, fazer: apagar },
  ];

  return (
    <Tela>
      <TopoCom
        volta={volta}
        titulo={item.nome}
        sub={`${TIPOS_ITEM[tipo].titulo} · ${item.pasta ? `pasta ${item.pasta.nome}` : "sem pasta"}`}
        aoVoltar={voltar}
        botao={{
          rotulo: `Mais ações: ${item.nome}`,
          aoTocar: () => setAberta("menu"),
          pontos: true,
          desligado: !pcLigado,
        }}
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[g.corpo, !!aviso && { paddingBottom: 88 }]}>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} style={{ marginHorizontal: 0 }} />
        {(erro || rev.erro || trocou) && (
          <View style={{ marginTop: 14 }}>
            {erro || rev.erro ? (
              <Nota tom="bad" texto={erro ?? rev.erro ?? ""} />
            ) : (
              <Nota tom="ok" texto={trocou ?? ""} />
            )}
          </View>
        )}
        {comSenha && (
          <>
            <View style={{ marginTop: 16 }}>
              {tipo === "login" && (
                <>
                  <Par nome="Site" valor={item.site || "Sem site"} />
                  <Par nome="Usuário" valor={item.usuario || "Sem usuário"} />
                </>
              )}
              {tipo === "chave" && !!item.serve && <Par nome="Serve para" valor={item.serve} />}
              <Par nome={tipo === "login" ? "Senha" : "Chave"} ultimo>
                <Bolas n={8} />
              </Par>
            </View>
            <View style={f.botoes}>
              {tipo === "login" && !!item.usuario && (
                <Btn
                  rotulo="Copiar o usuário"
                  tipo="secundario"
                  style={s.cheio}
                  onPress={() => copiarAberto(item.usuario, "Usuário", setAviso)}
                />
              )}
              <Btn
                rotulo={tipo === "login" ? "Trocar a senha" : "Trocar a chave"}
                tipo="secundario"
                style={s.cheio}
                onPress={() => setAberta("trocar")}
              />
            </View>
            <T style={[f.pequeno, { marginTop: 10 }]}>
              {`A ${tipo === "login" ? "senha" : "chave"} não aparece e não dá para copiar.`}
            </T>
          </>
        )}
        {tipo === "dado" && (
          <>
            <Cab titulo="O que está guardado" />
            {item.campos.map((c, n) => {
              const aberto = rev.visto?.campo === c;
              return (
                <LinhaCom
                  key={c}
                  icone="etiqueta"
                  titulo={c}
                  ultima={n === item.campos.length - 1}
                  acao={
                    <Link
                      rotulo={aberto ? "Copiar" : "Mostrar"}
                      dizer={`${aberto ? "Copiar" : "Mostrar"} ${c}`}
                      desligado={rev.esperando || !pcLigado}
                      aoTocar={() => (aberto ? rev.copiar(id, c, c) : rev.mostrar(id, c, c))}
                    />
                  }
                >
                  {aberto ? (
                    <T style={f.linhaSub} selectable={false}>
                      <T style={s.valor}>{rev.visto?.valor}</T>
                      {` · some em ${rev.resta} s`}
                    </T>
                  ) : (
                    <T style={f.linhaSub}>
                      <Bolas />
                    </T>
                  )}
                </LinhaCom>
              );
            })}
            <T style={[f.pequeno, { marginTop: 4 }]}>
              Mostrar e copiar pedem a digital, e só com o PC ligado. A Alice não lê o valor.
            </T>
          </>
        )}
        {tipo === "nota" &&
          (rev.visto ? (
            <View style={{ marginTop: 18, gap: 12 }}>
              <T style={f.resumo}>{rev.visto.valor}</T>
              <T style={f.pequeno}>{`Some em ${segundos(rev.resta)}.`}</T>
              <Btn rotulo="Esconder agora" tipo="secundario" onPress={rev.esconder} />
            </View>
          ) : (
            <View style={{ marginTop: 16, gap: 12 }}>
              <T style={f.texto}>
                O conteúdo está escondido. Abre com a digital e só com o PC ligado. A Alice sabe que a nota existe, mas
                não lê.
              </T>
              <Btn
                rotulo={rev.esperando ? "Esperando você confirmar" : "Mostrar a nota"}
                icone="finger"
                disabled={rev.esperando || !pcLigado}
                onPress={() => rev.mostrar(id, "", item.nome)}
              />
            </View>
          ))}
        {(comSenha || item.vence_em) && (
          <>
            <Cab titulo="Validade">
              <SeloValidade item={item} />
            </Cab>
            <T style={[f.texto, { marginTop: 10 }]}>{validade(item)}</T>
          </>
        )}
        {tipo !== "nota" && (
          <>
            <Cab titulo="Quem pode usar" />
            {item.quem.map((l, n) => (
              <LinhaCom
                key={l.id}
                icone={iconeDeQuem(l)}
                titulo={l.quem_titulo}
                ultima={n === item.quem.length + item.acabaram.length - 1}
                acao={<Tirar de={l.quem_titulo} aoTocar={() => tirar(l)} />}
                sub={comoPodeCurto(item, l)}
              />
            ))}
            {item.acabaram.map((l, n) => (
              <LinhaCom
                key={l.id}
                icone={iconeDeQuem(l)}
                titulo={l.quem_titulo}
                ultima={n === item.acabaram.length - 1}
                sub={`${l.ate ? `Acabou em ${ateLongo(l.ate)}.` : "Acabou."} Se precisar de novo, ele pede.`}
              />
            ))}
            {!item.quem.length && !item.acabaram.length && (
              <T style={[f.pequeno, { marginTop: 10 }]}>
                Ninguém pode usar agora. Quando ela precisar, o pedido aparece em Aprovações.
              </T>
            )}
            <Cab titulo="Onde já foi usado" />
            {item.usos.map((u, n) => (
              <LinhaCom
                key={`${u.em}${u.campo}${u.texto}`}
                icone="historico"
                titulo={usoCurto(item, u)}
                ultima={n === item.usos.length - 1}
                sub={quandoUsou(u.em, undefined, true)}
              />
            ))}
            {!item.usos.length && <T style={[f.pequeno, { marginTop: 10 }]}>Ainda não foi usado.</T>}
          </>
        )}
        {tipo === "nota" && item.abertas.length > 0 && (
          <>
            <Cab titulo="Aberta por você" />
            {item.abertas.slice(0, 6).map((u, n, todas) => (
              <LinhaCom
                key={u.em}
                icone="historico"
                titulo={quandoUsou(u.em)}
                ultima={n === todas.length - 1}
                sub={`No ${u.quem}`}
              />
            ))}
          </>
        )}
      </ScrollView>
      {aviso && <Tarja aviso={aviso} aoSumir={() => setAviso(null)} />}
      {aberta === "menu" && <FolhaDeAcoes de={item.nome} acoes={acoes} aoFechar={() => setAberta(null)} />}
      {aberta === "editar" && (
        <GuardarSegredo
          api={api}
          item={item}
          texto={textoDaNota}
          aoGuardar={fechou}
          aoFechar={() => {
            setAberta(null);
            setTextoDaNota("");
          }}
        />
      )}
      {aberta === "validade" && (
        <MudarValidade api={api} item={item} aoMudar={fechou} aoFechar={() => setAberta(null)} />
      )}
      {aberta === "trocar" && comSenha && (
        <TrocarSegredo
          api={api}
          item={item}
          aoFechar={() => setAberta(null)}
          aoTrocar={(i) => {
            fechou(i);
            setTrocou(fraseDaTroca(i, item.situacao === "venceu"));
          }}
        />
      )}
      {pergunta && <FolhaDeSim {...pergunta} aoFechar={() => setPergunta(null)} />}
    </Tela>
  );
}

/** "Só neste site, até 29 de janeiro": na tela do item o site já está escrito em cima. */
function comoPodeCurto(i: ItemAberto, l: Liberacao): string {
  if (i.tipo === "login")
    return comoPode(i, l).replace(`Só para entrar em ${l.onde}`, "Só neste site").replace(" · ", ", ");
  return comoPode(i, l).replace(" · ", ", ");
}

function validade(item: ItemAberto): string {
  if (!item.vence_em) return "Não vence.";
  const { tipo } = item;
  if (item.situacao === "venceu")
    return `Venceu em ${ateLongo(item.vence_em)}. Ninguém usa até você ${tipo === "login" || tipo === "chave" ? "trocar" : "mudar a data"}.`;
  const dia = item.situacao === "ok" ? `Vence em ${comAno(item.vence_em)}` : semanaEDia(item.vence_em);
  if (!item.ciclo || tipo === "dado" || tipo === "nota") return `${dia}.`;
  return `${dia}. ${tipo === "login" ? "O site pede uma senha nova" : "Você troca"} a cada ${item.ciclo} dias.`;
}

function Par({
  nome,
  valor,
  children,
  ultimo,
}: {
  nome: string;
  valor?: string;
  children?: React.ReactNode;
  ultimo?: boolean;
}) {
  return (
    <View style={[s.par, ultimo && { borderBottomWidth: 0 }]}>
      <T style={s.parNome}>{nome}</T>
      <T style={s.parValor}>{valor ?? children}</T>
    </View>
  );
}

const s = StyleSheet.create({
  cheio: { flexGrow: 1, flexBasis: 0, paddingHorizontal: 12 },
  valor: { fontSize: 17, color: cor.tinta, fontFamily: fonte.sansForte },
  par: {
    flexDirection: "row",
    gap: 16,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: cor.linhaSuave,
  },
  parNome: { width: 74, fontSize: 15, lineHeight: 22.5, color: cor.nevoa },
  parValor: { flex: 1, fontSize: 15, lineHeight: 22.5 },
});
