/** O painel do Mexer no PC no celular: ver, passar uma pasta para só ler, tirar o acesso e desligar o PC inteiro.
 * O que dá poder a ela é só no computador. */
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  ateInteiro,
  capitalizar,
  desdeInteiro,
  deUltimaVez,
  iconeDaUltima,
  linhaDaUltima,
  MODOS_PASTA,
  type PainelMexer,
  type PastaMexer,
  problemaDaPasta,
  tituloDaUltima,
  usadaEm,
} from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { guardarOutro, lerOutro } from "../conversas/guarda";
import { Abrindo, f, NaoAbriu, Nota, Topo } from "../ferramentas/pecas";
import { FolhaDeAcoes, usePareado } from "../guardados/pecas";
import { cor, fonte } from "../tema";
import { useMexerCel } from "./contexto";
import { Dialogo, Link } from "./pecas";

const DE_NOVO_MS = 15000;
type Copia = { em: string; painel: PainelMexer };

export function PainelDoMexer({ voltar, abrirHistorico }: { voltar: () => void; abrirHistorico: () => void }) {
  const { api, pcLigado } = usePareado();
  const { pastasNaEspera, mudarPasta, desligarInteiro, antes } = useMexerCel();
  const [copia, setCopia] = useState<Copia | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [menu, setMenu] = useState<PastaMexer | null>(null);
  const [tirando, setTirando] = useState<PastaMexer | null>(null);
  const [desligando, setDesligando] = useState(false);

  const veio = useCallback((painel: PainelMexer) => {
    const c = { em: new Date().toISOString(), painel };
    setCopia(c);
    setErro(null);
    void guardarOutro("painel", c);
  }, []);
  const carregar = useCallback(
    () =>
      antes()
        .then(() => api.painelMexer())
        .then(veio, (e: Error) => setErro(e.message)),
    [api, antes, veio],
  );
  useEffect(() => {
    if (!pcLigado) {
      void lerOutro<Copia>("painel").then((c) => c && setCopia((x) => x ?? c));
      return;
    }
    void carregar();
    const t = setInterval(carregar, DE_NOVO_MS);
    return () => clearInterval(t);
  }, [pcLigado, carregar]);

  const fazer = (acao: () => Promise<PainelMexer>) => acao().then(veio, (e: Error) => setErro(e.message));
  const soLer = (p: PastaMexer) =>
    pcLigado ? void fazer(() => api.modoDaPasta(p.id, "ler")) : mudarPasta(p.id, "ler");
  const tirar = (p: PastaMexer) => {
    setTirando(null);
    if (pcLigado) void fazer(() => api.tirarPastaMexer(p.id));
    else mudarPasta(p.id, "tirar");
  };
  const desligar = async () => {
    setDesligando(true);
    await desligarInteiro().then(carregar, (e: Error) => setErro(e.message));
    setDesligando(false);
  };

  const p = copia?.painel;
  const espera = new Map(pastasNaEspera.map((x) => [x.id, x.como]));
  const pastas = p?.pastas.filter((x) => espera.get(x.id) !== "tirar") ?? [];
  const sub = (x: PastaMexer) =>
    problemaDaPasta(x) ||
    [
      MODOS_PASTA.find((o) => o.valor === (espera.has(x.id) ? "ler" : x.modo))?.texto,
      pcLigado && usadaEm(x.lida_em, new Date(), false),
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <Tela>
      <Topo volta="Conectores" titulo="Mexer no PC" aoVoltar={voltar} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}>
        {pcLigado && (
          <View style={s.ligado}>
            <View style={s.bolinha} />
            <T style={s.ligadoTexto}>PC de casa ligado</T>
          </View>
        )}
        {!pcLigado && copia && (
          <View style={{ marginTop: 16 }}>
            <Nota texto={`O PC de casa está desligado. Estas são as pastas da última vez, ${deUltimaVez(copia.em)}.`} />
          </View>
        )}
        {!pcLigado && !copia && (
          <View style={{ marginTop: 16 }}>
            <Nota texto="O PC de casa está desligado. As pastas aparecem aqui quando ele ligar." />
          </View>
        )}
        {erro && <NaoAbriu texto={`**Não deu certo.** ${capitalizar(erro)}`} tentar={() => void carregar()} />}
        {!p && pcLigado && !erro && <Abrindo />}
        {p && (
          <>
            <Cab titulo="Pastas liberadas" primeiro />
            {!pastas.length && (
              <T style={[f.texto, { marginTop: 12 }]}>
                Nenhuma pasta liberada ainda. Ela só vê o que você liberar no computador.
              </T>
            )}
            {pastas.map((x) => (
              <View key={x.id} style={[f.linha, f.divisa]}>
                <View style={{ marginTop: 1 }}>
                  <Desenho n="pasta" t={22} c={cor.apoio} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T style={f.linhaTitulo}>{x.nome}</T>
                  <T style={[f.linhaSub, !!x.problema && x.problema !== "parado" && { color: "#8A5200" }]}>{sub(x)}</T>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Mais ações: ${x.nome}`}
                  onPress={() => setMenu(x)}
                  hitSlop={4}
                  style={s.pontos}
                >
                  <Desenho n="mais" t={20} c={cor.apoio} e={2} />
                </Pressable>
              </View>
            ))}
            <T style={[f.pequeno, { marginTop: 12 }]}>
              {pcLigado
                ? "Para liberar mais pastas, use o app do PC. Daqui você muda para só ler ou tira o acesso."
                : "Tirar um acesso vale assim que ele ligar, antes de qualquer pedido."}
            </T>
            <Cab titulo="PC inteiro">
              {p.inteiro.ligado ? (
                <Situacao cor={"#F2B544"} letra="#8A5200" texto={capitalizar(ateInteiro(p.inteiro))} />
              ) : (
                <Situacao cor="#A9ADCF" letra={cor.nevoa} texto="Desligado" />
              )}
            </Cab>
            {p.inteiro.ligado ? (
              <>
                <T style={[f.texto, { marginTop: 12 }]}>{desdeInteiro(p.inteiro, new Date(), false)}</T>
                <Btn
                  rotulo="Desligar agora"
                  style={{ marginTop: 12 }}
                  disabled={!pcLigado || desligando}
                  onPress={() => void desligar()}
                />
              </>
            ) : (
              <T style={[f.texto, { marginTop: 12 }]}>
                Só dá para ligar no computador, para ninguém ligar por você com o seu celular.
              </T>
            )}
            {p.ultimas.length > 0 && (
              <>
                <Cab titulo="Últimas ações">
                  <Link rotulo="Ver tudo" desligado={!pcLigado} aoTocar={abrirHistorico} />
                </Cab>
                {p.ultimas.map((u, i) => (
                  <View key={u.id} style={[f.linha, i < p.ultimas.length - 1 && f.divisa]}>
                    <View style={{ marginTop: 1 }}>
                      <Desenho n={iconeDaUltima(u)} t={22} c={cor.apoio} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T style={f.linhaTitulo}>{tituloDaUltima(u)}</T>
                      <T style={f.linhaSub}>{linhaDaUltima(u)}</T>
                    </View>
                  </View>
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>
      {menu && (
        <FolhaDeAcoes
          de={menu.nome}
          acoes={[
            ...(menu.modo === "escrever" && espera.get(menu.id) !== "ler"
              ? [{ icone: "eye" as const, rotulo: "Mudar para só ler", fazer: () => soLer(menu) }]
              : []),
            { icone: "x", rotulo: "Tirar o acesso", perigo: true, fazer: () => setTirando(menu) },
          ]}
          aoFechar={() => setMenu(null)}
        />
      )}
      {tirando && (
        <Dialogo
          titulo={`Tirar o acesso a ${tirando.nome}?`}
          texto="Os arquivos ficam onde estão, e a Alice deixa de ver esta pasta."
          sim="Tirar"
          aoFechar={() => setTirando(null)}
          aoConfirmar={() => tirar(tirando)}
        />
      )}
    </Tela>
  );
}

function Cab({ titulo, primeiro, children }: { titulo: string; primeiro?: boolean; children?: React.ReactNode }) {
  return (
    <View style={[f.cab, { marginTop: primeiro ? 18 : 26 }]}>
      <T accessibilityRole="header" style={f.cabTitulo}>
        {titulo}
      </T>
      {children}
    </View>
  );
}
const Situacao = ({ cor: fundo, letra, texto }: { cor: string; letra: string; texto: string }) => (
  <View style={s.situacao}>
    <View style={[s.ponto, { backgroundColor: fundo }]} />
    <T style={[s.situacaoTexto, { color: letra }]}>{texto}</T>
  </View>
);

/** Enquanto o PC inteiro está ligado, no alto da conversa. Desligar não pede a digital. */
export function FaixaDoInteiro() {
  const { inteiro, desligarInteiro } = useMexerCel();
  const [ocupado, setOcupado] = useState(false);
  const [falhou, setFalhou] = useState(false);
  if (!inteiro) return null;
  return (
    <View style={s.faixa}>
      <Desenho n="pc" t={18} c={cor.tinta} e={2} />
      <T style={s.faixaTexto}>
        {falhou ? "Não consegui desligar o PC inteiro. Tente de novo." : `PC inteiro ligado ${ateInteiro(inteiro)}`}
      </T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Desligar o PC inteiro"
        disabled={ocupado}
        hitSlop={6}
        onPress={() => {
          setOcupado(true);
          desligarInteiro()
            .then(
              () => setFalhou(false),
              () => setFalhou(true),
            )
            .finally(() => setOcupado(false));
        }}
        style={({ pressed }) => [s.faixaBotao, (pressed || ocupado) && { opacity: 0.7 }]}
      >
        <T style={s.faixaBotaoTexto}>Desligar</T>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  ligado: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  bolinha: { width: 8, height: 8, borderRadius: 4, backgroundColor: cor.verde },
  ligadoTexto: { fontSize: 14, lineHeight: 20, color: cor.nevoa },
  pontos: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  situacao: { flexDirection: "row", alignItems: "center", gap: 8 },
  ponto: { width: 9, height: 9, borderRadius: 5 },
  situacaoTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  faixa: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F2B544",
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  faixaTexto: { flex: 1, fontSize: 14, lineHeight: 19.6, fontFamily: fonte.sansForte },
  faixaBotao: {
    backgroundColor: cor.tinta,
    borderRadius: 9,
    minHeight: 36,
    paddingHorizontal: 12,
    justifyContent: "center",
  },
  faixaBotaoTexto: { color: cor.branco, fontSize: 14, fontFamily: fonte.sansForte },
});
