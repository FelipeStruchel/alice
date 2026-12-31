import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { estadoDoZap } from "../../nucleo/aprovacoes";
import { NOME_SABE, SEM_FILTROS } from "../../nucleo/sabe";
import type { ResumoNavegador, ResumoWhatsApp } from "../../nucleo/tipos";
import { type Ajustes, guardarAjustes, lerAjustes } from "../armazenamento";
import { Desenho } from "../componentes/aprov";
import { estilos as base, T } from "../componentes/base";
import { Cadeado, Digital, Fechar, Monitor, Servidor, Seta, Tomada } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { confirmarComDigital } from "../digital";
import { useLembretes } from "../lembretes";
import { cor, fonte, tom } from "../tema";

function Item({
  icone,
  rotulo,
  valor,
  onPress,
  ultimo,
  direita,
  alerta,
}: {
  icone: React.ReactNode;
  rotulo: string;
  valor?: string;
  onPress?: () => void;
  ultimo?: boolean;
  direita?: React.ReactNode;
  /** o valor em âmbar: pede atenção */
  alerta?: boolean;
}) {
  const conteudo = (
    <>
      <View style={{ width: 22 }}>{icone}</View>
      <T style={{ flex: 1, fontSize: 16 }}>{rotulo}</T>
      {valor ? (
        <T style={[{ fontSize: 14, color: cor.nevoa }, alerta && { color: tom.ambar, fontFamily: fonte.sansForte }]}>
          {valor}
        </T>
      ) : null}
      {direita}
      {onPress ? <Seta tamanho={18} cor={cor.nevoa} /> : null}
    </>
  );
  const estilo = [estilos.item, !ultimo && estilos.divisa];
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={estilo}>
      {conteudo}
    </Pressable>
  ) : (
    <View style={estilo}>{conteudo}</View>
  );
}

export function Mais({
  abrirAvisos,
  abrirSabe,
  abrirCofre,
  abrirConectores,
  abrirWhatsApp,
  abrirNavegador,
}: {
  abrirAvisos: () => void;
  abrirSabe: () => void;
  abrirCofre: () => void;
  abrirConectores: () => void;
  abrirWhatsApp?: () => void;
  abrirNavegador?: () => void;
}) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, aparelho, desparear } = conexao;
  const lembretes = useLembretes();
  const [segredos, setSegredos] = useState<number | null>(null);
  /** quantas lembranças ela tem; "não" quando o PC tem uma Alice de antes desta tela */
  const [sabe, setSabe] = useState<number | null | "não">(null);
  const [zap, setZap] = useState<ResumoWhatsApp | null>(null);
  const [nav, setNav] = useState<ResumoNavegador | null>(null);
  // Conectores aparece com um conector instalado no PC, o WhatsApp ligado, o navegador da Alice ou a peça do
  // navegador no catálogo (para ligar pelo celular), como no PC.
  const [conectores, setConectores] = useState(0);
  const [navNoCatalogo, setNavNoCatalogo] = useState(false);
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  useEffect(() => {
    lerAjustes().then(setAjustes);
  }, []);
  useEffect(() => {
    if (!pcLigado) return;
    api
      .cofre()
      .then((c) => setSegredos(c.itens.length + c.da_casa.length))
      .catch(() => setSegredos(null));
    api
      .sabe(SEM_FILTROS, { limite: 1 })
      .then((l) => setSabe(l.tudo))
      .catch((e) => setSabe((e as { status?: number }).status === 404 ? "não" : null));
    api
      .whatsapp()
      .then(setZap)
      .catch(() => setZap(null));
    api.navegador().then(setNav, () => setNav(null));
    api.pecaNavegador().then(
      (p) => setNavNoCatalogo(!!p && (p.no_catalogo || p.instalada)),
      () => setNavNoCatalogo(false),
    );
    api.conectores().then(
      (l) => setConectores(l.length),
      () => setConectores(0),
    );
  }, [api, pcLigado]);

  const mudarDigital = async (v: boolean) => {
    // Desligar a digital também pede a digital: senão qualquer um com o celular desbloqueado desliga.
    if (!v && !(await confirmarComDigital("Confirme para desligar a digital"))) return;
    const novo = { ...(await lerAjustes()), digital: v };
    setAjustes(novo);
    await guardarAjustes(novo);
  };

  const pedirDesparear = () =>
    Alert.alert(
      "Desparear este celular?",
      "Ele esquece as chaves e para de falar com o PC. Para voltar, precisa parear de novo pelo QR no computador.",
      [
        { text: "Manter", style: "cancel" },
        {
          text: "Desparear",
          style: "destructive",
          onPress: async () => {
            if (ajustes?.digital && !(await confirmarComDigital("Confirme para desparear"))) return;
            await desparear();
          },
        },
      ],
    );

  const comNav = !!abrirNavegador && !!nav?.instalado;
  const comConectores = conectores > 0 || !!zap?.configurado || !!nav?.instalado || navNoCatalogo;

  const host = (() => {
    try {
      return new URL(aparelho.relay).host;
    } catch {
      return aparelho.relay;
    }
  })();

  return (
    <Tela>
      <ScrollView contentContainerStyle={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24 }}>
        <T accessibilityRole="header" style={[base.titulo, { paddingHorizontal: 6 }]}>
          Mais
        </T>
        <T style={estilos.secao}>Na Alice</T>
        <View style={estilos.grupo}>
          {(lembretes.lista || lembretes.naoAbriu) && (
            <Item
              icone={<Desenho n="bell" t={22} c={cor.ultramar} />}
              rotulo="Avisos"
              valor={
                lembretes.atrasados
                  ? `${lembretes.atrasados} ${lembretes.atrasados === 1 ? "atrasado" : "atrasados"}`
                  : undefined
              }
              alerta
              onPress={abrirAvisos}
            />
          )}
          {sabe !== "não" && (
            <Item
              icone={<Desenho n="livro" t={22} c={cor.ultramar} />}
              rotulo={NOME_SABE}
              valor={sabe ? sabe.toLocaleString("pt-BR") : undefined}
              onPress={abrirSabe}
            />
          )}
          <Item
            icone={<Cadeado tamanho={22} cor={cor.ultramar} />}
            rotulo="Cofre de segredos"
            valor={segredos === null ? undefined : String(segredos)}
            onPress={abrirCofre}
            ultimo={!(zap?.configurado && abrirWhatsApp) && !comNav && !comConectores}
          />
          {zap?.configurado && abrirWhatsApp && (
            <Item
              icone={<Desenho n="chat" t={22} c={cor.ultramar} />}
              rotulo="WhatsApp"
              valor={estadoDoZap({ configurado: true, conexao: zap.conexao, pausado: zap.pausado }).linha.replace(
                /^WhatsApp:? ?/,
                "",
              )}
              onPress={abrirWhatsApp}
              ultimo={!comNav && !comConectores}
            />
          )}
          {comNav && nav?.instalado && (
            <Item
              icone={<Desenho n="globe" t={22} c={cor.ultramar} />}
              rotulo="Navegador"
              valor={!nav.online ? "Desligado" : nav.parado ? "Parado" : "Conectado"}
              onPress={abrirNavegador}
              ultimo={!comConectores}
            />
          )}
          {comConectores && (
            <Item
              icone={<Tomada tamanho={22} cor={cor.ultramar} />}
              rotulo="Conectores"
              onPress={abrirConectores}
              ultimo
            />
          )}
        </View>
        <T style={estilos.secao}>Neste celular</T>
        <View style={estilos.grupo}>
          {lembretes.lista && (
            <Item
              icone={<Desenho n="bell" t={22} c={cor.ultramar} />}
              rotulo="Lembretes avisam aqui"
              direita={
                <Switch
                  accessibilityLabel="Lembretes avisam aqui"
                  value={lembretes.avisaAqui ?? false}
                  onValueChange={lembretes.mudarAvisaAqui}
                  trackColor={{ true: cor.ultramar, false: cor.linhaForte }}
                  thumbColor={cor.branco}
                />
              }
            />
          )}
          <Item
            icone={<Digital tamanho={22} cor={cor.ultramar} />}
            rotulo="Aprovar com a digital"
            direita={
              <Switch
                accessibilityLabel="Aprovar com a digital"
                value={ajustes?.digital ?? true}
                onValueChange={mudarDigital}
                trackColor={{ true: cor.ultramar, false: cor.linhaForte }}
                thumbColor={cor.branco}
              />
            }
          />
          <Item
            icone={<Fechar tamanho={22} cor={cor.apagar} />}
            rotulo="Desparear este celular"
            onPress={pedirDesparear}
            ultimo
          />
        </View>
        <T style={estilos.secao}>Conexão</T>
        <View style={estilos.grupo}>
          <Item
            icone={<Monitor tamanho={22} cor={cor.ultramar} />}
            rotulo="PC de casa"
            direita={
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={[estilos.ponto, { backgroundColor: pcLigado ? cor.verde : cor.nevoa }]} />
                <T style={[estilos.estado, { color: pcLigado ? cor.verde : cor.nevoa }]}>
                  {pcLigado ? "Conectado" : estado.tipo === "pronto" ? "Desligado" : "Reconectando"}
                </T>
              </View>
            }
          />
          <Item
            icone={<Servidor tamanho={22} cor={cor.ultramar} />}
            rotulo="Servidor de passagem"
            valor={host}
            ultimo
          />
        </View>
      </ScrollView>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  secao: {
    marginTop: 20,
    marginBottom: 8,
    marginHorizontal: 6,
    fontSize: 13,
    fontFamily: fonte.sansForte,
    color: cor.nevoa,
  },
  grupo: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, overflow: "hidden" },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 54 },
  divisa: { borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  ponto: { width: 8, height: 8, borderRadius: 4 },
  estado: { fontSize: 14, fontFamily: fonte.sansForte },
});
