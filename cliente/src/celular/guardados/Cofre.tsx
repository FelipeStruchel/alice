/** O cofre no celular, dentro de Mais. Os segredos ficam no PC: sem ele, a tela diz isso e espera. */
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { type CofreInteiro, casaCom, type ItemCofre, listaComE, type PastaCofre, quemCurto } from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { Abrindo, f, NaoAbriu, Nota, Vazio } from "../ferramentas/pecas";
import { GuardarSegredo } from "./Escrever";
import { type Aviso, Cab, Ficha, g, LinhaDoItem, Procurar, SeloValidade, Tarja, TopoCom, usePareado } from "./pecas";

const DAS_CHAVES = "Chaves de programas";
const curto = (nome: string) => (nome === DAS_CHAVES ? "Chaves" : nome);

/** Embaixo do nome: quem usa. Na lista do que precisa dele, o login mostra o usuário, que diz de qual conta se trata. */
function sub(i: ItemCofre): string {
  if (i.tipo === "nota") return "Só você abre";
  if (i.situacao !== "ok" && i.tipo === "login" && i.usuario) return i.usuario;
  return i.quem.length ? listaComE(i.quem.map(quemCurto)) : "Ninguém pode usar";
}

export function Cofre({ voltar, abrir }: { voltar: () => void; abrir: (id: string) => void }) {
  const { api, estado, canal, pcLigado } = usePareado();
  const [cofre, setCofre] = useState<CofreInteiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [pasta, setPasta] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const carregar = useCallback(
    () =>
      api.cofre().then(
        (c) => {
          setCofre(c);
          setErro(null);
        },
        (e: Error) => setErro(e.message),
      ),
    [api],
  );
  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);

  const desligado = estado.tipo === "pronto" && !estado.pcLigado;
  const vazio = cofre && !cofre.itens.length && !cofre.da_casa.length;
  const guardar = () => setGuardando(true);
  return (
    <Tela>
      <TopoCom
        volta="Mais"
        titulo="Cofre de segredos"
        aoVoltar={voltar}
        botao={vazio ? undefined : { rotulo: "Guardar um segredo", aoTocar: guardar, desligado: !pcLigado }}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[g.corpo, !!aviso && { paddingBottom: 88 }]}
        keyboardShouldPersistTaps="handled"
      >
        {desligado ? (
          <View style={{ marginTop: 16 }}>
            <Nota texto="O cofre fica no seu PC. Ligue o PC de casa para abrir." />
          </View>
        ) : (
          <>
            <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} style={{ marginHorizontal: 0 }} />
            {!cofre &&
              (erro ? <NaoAbriu texto={`**Não consegui abrir o cofre.** ${erro}`} tentar={carregar} /> : <Abrindo />)}
            {vazio && (
              <>
                <Vazio
                  titulo="Nada guardado ainda"
                  texto="Guarde logins, chaves e notas. A Alice só usa com o seu sim."
                />
                <Btn rotulo="Guardar um segredo" style={{ alignSelf: "flex-start", marginTop: 14 }} onPress={guardar} />
              </>
            )}
            {cofre && !vazio && (
              <Lista cofre={cofre} busca={busca} setBusca={setBusca} pasta={pasta} setPasta={setPasta} abrir={abrir} />
            )}
          </>
        )}
      </ScrollView>
      {aviso && <Tarja aviso={aviso} aoSumir={() => setAviso(null)} />}
      {guardando && (
        <GuardarSegredo
          api={api}
          pasta={pasta === SEM ? null : pasta}
          aoFechar={() => setGuardando(false)}
          aoGuardar={(i) => {
            setGuardando(false);
            setAviso({ texto: `${i.nome} está no cofre.`, botao: "Ver", fazer: () => abrir(i.id) });
            carregar();
          }}
        />
      )}
    </Tela>
  );
}

const SEM = "sem";
function Lista({
  cofre,
  busca,
  setBusca,
  pasta,
  setPasta,
  abrir,
}: {
  cofre: CofreInteiro;
  busca: string;
  setBusca: (v: string) => void;
  pasta: string | null;
  setPasta: (p: string | null) => void;
  abrir: (id: string) => void;
}) {
  const { itens, pastas } = cofre;
  const chaves = pastas.find((p) => p.nome === DAS_CHAVES);
  const semPasta = itens.filter((i) => !i.pasta).length + (chaves ? 0 : cofre.da_casa.length);
  const fichas: PastaCofre[] = [
    ...pastas.map((p) => (p === chaves ? { ...p, n: p.n + cofre.da_casa.length } : p)).filter((p) => p.n > 0),
    ...(semPasta && pastas.length ? [{ id: SEM, nome: "Sem pasta", n: semPasta }] : []),
  ];
  const q = busca.trim();
  const acha = (i: ItemCofre) =>
    !q || casaCom(q, [i.nome, i.site, i.usuario, i.serve, i.pasta?.nome ?? "", ...i.campos, ...i.quem.map(quemCurto)]);
  const visiveis = itens.filter((i) => acha(i) && (!pasta || (i.pasta?.id ?? SEM) === pasta));
  const precisam = visiveis.filter((i) => i.situacao !== "ok");
  const resto = visiveis.filter((i) => i.situacao === "ok");
  const daCasa = cofre.da_casa.filter(
    (d) => (!pasta || pasta === (chaves?.id ?? SEM)) && (!q || casaCom(q, [d.nome, d.serve, d.quem])),
  );
  const grupos = [
    { id: "precisa", nome: "Precisam de você", itens: precisam, casa: [] as typeof daCasa },
    ...[...pastas, { id: SEM, nome: pastas.length ? "Sem pasta" : "No cofre", n: 0 }].map((p) => ({
      id: p.id,
      nome: p.nome,
      itens: resto.filter((i) => (i.pasta?.id ?? SEM) === p.id),
      casa: p.id === (chaves?.id ?? SEM) ? daCasa : [],
    })),
  ].filter((x) => x.itens.length || x.casa.length);
  return (
    <>
      <Procurar valor={busca} aoMudar={setBusca} rotulo="Procurar no cofre" />
      {fichas.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={{ marginTop: 12, marginRight: -20 }}
          contentContainerStyle={{ gap: 8, paddingRight: 20 }}
        >
          <Ficha rotulo="Todos" ativa={!pasta} aoTocar={() => setPasta(null)} />
          {fichas.map((p) => (
            <Ficha
              key={p.id}
              rotulo={`${curto(p.nome)} ${p.n}`}
              ativa={pasta === p.id}
              aoTocar={() => setPasta(p.id)}
            />
          ))}
        </ScrollView>
      )}
      {!grupos.length && (
        <T style={[f.texto, { marginTop: 20 }]}>{q ? `Nada no cofre com "${q}".` : "Nada guardado nesta pasta."}</T>
      )}
      {grupos.map((x) => (
        <View key={x.id}>
          <Cab titulo={x.nome} />
          {x.itens.map((i, n) => (
            <LinhaDoItem
              key={i.id}
              tipo={i.tipo}
              nome={i.nome}
              sub={sub(i)}
              selo={<SeloValidade item={i} curto />}
              ultima={n === x.itens.length + x.casa.length - 1}
              aoTocar={() => abrir(i.id)}
            />
          ))}
          {x.casa.map((d, n) => (
            <LinhaDoItem
              key={d.nome}
              tipo="chave"
              nome={d.nome}
              sub={d.quem || d.serve}
              ultima={n === x.casa.length - 1}
            />
          ))}
        </View>
      ))}
    </>
  );
}
