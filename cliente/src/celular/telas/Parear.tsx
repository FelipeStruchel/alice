import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type Aparelho, parear } from "../../nucleo/relay/canal";
import { type Convite, conviteDoQr, normalizarCodigo, PareamentoInvalido } from "../../nucleo/relay/pareamento";
import { Botao, T } from "../componentes/base";
import { Escudo, Fechar, Logo, Monitor, Qr, Voltar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { cor, fonte } from "../tema";

const NOME_PADRAO = Platform.OS === "ios" ? "iPhone" : "Celular Android";

type Passo =
  { tela: "inicio" } | { tela: "qr" } | { tela: "codigo" } | { tela: "conferir"; sas: string | null; nome: string };

/** Primeira abertura e pareamento: ler o QR do PC ou digitar o código (com os 6 dígitos para conferir). */
export function Parear({ aoParear, aviso }: { aoParear: (a: Aparelho) => Promise<void>; aviso?: string }) {
  const [passo, setPasso] = useState<Passo>({ tela: "inicio" });
  const [erro, setErro] = useState<string | null>(aviso ?? null);
  const indo = useRef(false);

  async function comecar(convite: Convite, nome: string) {
    if (indo.current) return;
    indo.current = true;
    setErro(null);
    setPasso({ tela: "conferir", sas: null, nome });
    try {
      const ap = await parear(convite, nome, { aoConferir: (sas) => setPasso({ tela: "conferir", sas, nome }) });
      await aoParear(ap);
    } catch (e) {
      setErro(e instanceof PareamentoInvalido ? e.message : `Não deu certo: ${(e as Error).message}`);
      setPasso({ tela: "inicio" });
    } finally {
      indo.current = false;
    }
  }

  if (passo.tela === "qr")
    return (
      <LerQr
        voltar={() => setPasso({ tela: "inicio" })}
        digitar={() => setPasso({ tela: "codigo" })}
        lido={(texto) => {
          try {
            comecar(conviteDoQr(texto), NOME_PADRAO);
          } catch (e) {
            setErro((e as Error).message);
            setPasso({ tela: "inicio" });
          }
        }}
      />
    );
  if (passo.tela === "codigo")
    return <DigitarCodigo voltar={() => setPasso({ tela: "inicio" })} continuar={(c, nome) => comecar(c, nome)} />;
  if (passo.tela === "conferir") return <Conferir sas={passo.sas} nome={passo.nome} />;
  return <Inicio erro={erro} lerQr={() => setPasso({ tela: "qr" })} digitar={() => setPasso({ tela: "codigo" })} />;
}

function Inicio({ erro, lerQr, digitar }: { erro: string | null; lerQr: () => void; digitar: () => void }) {
  const ins = useSafeAreaInsets();
  return (
    <Tela topo={false}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: ins.top + 52,
          paddingHorizontal: 28,
          paddingBottom: ins.bottom + 24,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Logo largura={52} />
          <T style={estilos.marca}>alice</T>
        </View>
        <T accessibilityRole="header" style={estilos.h1}>
          Sua Alice mora no seu computador.
        </T>
        <T style={estilos.p}>
          {"Este app conversa com ela de qualquer lugar. Para ligar os dois, abra a Alice no computador, vá em "}
          <T style={{ fontFamily: fonte.sansForte, color: cor.tinta }}>Celulares</T>
          {" e toque em "}
          <T style={{ fontFamily: fonte.sansForte, color: cor.tinta }}>Parear um celular</T>
          {"."}
        </T>
        <View style={{ marginTop: 28, gap: 14 }}>
          <View style={estilos.ponto}>
            <Monitor tamanho={22} cor={cor.ultramar} />
            <T style={estilos.pontoTexto}>Conversas, memória e cofre ficam só no computador.</T>
          </View>
          <View style={estilos.ponto}>
            <Escudo tamanho={22} cor={cor.ultramar} />
            <T style={estilos.pontoTexto}>
              O seu servidor só repassa pacotes fechados. Nem ele lê o que vocês conversam.
            </T>
          </View>
        </View>
        {erro && (
          <T accessibilityRole="alert" style={[estilos.p, { color: cor.apagar }]}>
            {erro}
          </T>
        )}
        <View style={{ marginTop: "auto", paddingTop: 24, gap: 10 }}>
          <Botao rotulo="Ler o QR" icone={<Qr tamanho={20} cor={cor.branco} espessura={2} />} onPress={lerQr} />
          <Botao rotulo="Digitar o código" tipo="secundario" onPress={digitar} />
        </View>
      </ScrollView>
    </Tela>
  );
}

function LerQr({ voltar, digitar, lido }: { voltar: () => void; digitar: () => void; lido: (t: string) => void }) {
  const [permissao, pedir] = useCameraPermissions();
  const ja = useRef(false);
  const ins = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cor.tinta }}>
      {permissao?.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => {
            if (ja.current) return;
            ja.current = true;
            lido(data);
          }}
        />
      ) : null}
      <View style={{ paddingTop: ins.top + 8, paddingHorizontal: 8, flexDirection: "row", alignItems: "center" }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={voltar} style={estilos.icone}>
          <Fechar cor={cor.branco} espessura={2} />
        </Pressable>
        <T style={[estilos.qrTitulo, { flex: 1 }]}>Ler o QR</T>
      </View>
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 28 }}>
        {permissao && !permissao.granted ? (
          <View style={{ gap: 14, alignItems: "stretch", alignSelf: "stretch" }}>
            <T style={estilos.qrTexto}>Para ler o QR, a Alice precisa da câmera só nesta tela.</T>
            <Botao rotulo="Permitir a câmera" onPress={pedir} />
          </View>
        ) : (
          <View style={estilos.mira} />
        )}
        <T style={[estilos.qrTexto, { marginTop: 20 }]}>Aponte para o QR na tela do computador.</T>
      </View>
      <View style={{ padding: 20, paddingBottom: ins.bottom + 20 }}>
        <Pressable
          accessibilityRole="button"
          onPress={digitar}
          style={{ minHeight: 44, justifyContent: "center", alignItems: "center" }}
        >
          <T style={[estilos.qrTexto, { textDecorationLine: "underline" }]}>Não consegue ler? Digite o código</T>
        </Pressable>
      </View>
    </View>
  );
}

function DigitarCodigo({ voltar, continuar }: { voltar: () => void; continuar: (c: Convite, nome: string) => void }) {
  const [relay, setRelay] = useState("https://");
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState(NOME_PADRAO);
  const [erro, setErro] = useState<string | null>(null);
  const ins = useSafeAreaInsets();
  const ir = () => {
    try {
      const r = relay.trim();
      if (!/^https?:\/\/[^/\s]+/.test(r)) throw new PareamentoInvalido("Confira o endereço do servidor.");
      continuar({ relay: r, codigo: normalizarCodigo(codigo) }, nome.trim() || NOME_PADRAO);
    } catch (e) {
      setErro(
        (e as Error).message === "código inválido" ? "Confira o código: são 8 letras e números." : (e as Error).message,
      );
    }
  };
  return (
    <Tela>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: ins.bottom + 20 }}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable accessibilityRole="button" onPress={voltar} style={estilos.voltar}>
          <Voltar tamanho={22} cor={cor.ultramar} espessura={2} />
          <T style={{ color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia }}>Voltar</T>
        </Pressable>
        <T accessibilityRole="header" style={estilos.h2}>
          Digitar o código
        </T>
        <T style={estilos.p2}>O computador mostra o endereço do seu servidor e um código de 8 letras e números.</T>
        <Campo rotulo="Servidor">
          <TextInput
            value={relay}
            onChangeText={setRelay}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={estilos.entrada}
          />
        </Campo>
        <Campo rotulo="Código">
          <TextInput
            value={codigo}
            onChangeText={setCodigo}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="ABCD-EFGH"
            placeholderTextColor={cor.nevoa}
            style={[estilos.entrada, { letterSpacing: 2 }]}
          />
        </Campo>
        <Campo rotulo="Nome deste celular">
          <TextInput value={nome} onChangeText={setNome} maxLength={80} style={estilos.entrada} />
        </Campo>
        <T style={estilos.p2}>É assim que ele aparece na lista de dispositivos.</T>
        {erro && (
          <T accessibilityRole="alert" style={[estilos.p2, { color: cor.apagar }]}>
            {erro}
          </T>
        )}
        <Botao rotulo="Continuar" onPress={ir} />
      </ScrollView>
    </Tela>
  );
}

function Conferir({ sas, nome }: { sas: string | null; nome: string }) {
  return (
    <Tela>
      <View style={{ flex: 1, padding: 24, justifyContent: "center", gap: 16 }}>
        {sas ? (
          <>
            <T accessibilityRole="header" style={estilos.h2}>
              Confira o código de segurança
            </T>
            <T style={estilos.p2}>O PC de casa está mostrando um número agora. Ele tem que ser igual a este.</T>
            <T
              accessibilityLabel={sas.split("").join(" ")}
              style={estilos.sas}
            >{`${sas.slice(0, 3)} ${sas.slice(3)}`}</T>
            <T
              style={estilos.p2}
            >{`Este celular entra como “${nome}”. Se o número bater, confirme no computador. Esperando você lá.`}</T>
          </>
        ) : (
          <>
            <T accessibilityRole="header" style={estilos.h2}>
              Conferindo com o computador
            </T>
            <T style={estilos.p2}>
              Trocando as chaves pelo seu servidor. Só este celular e o PC conseguem abrir o que passa daqui em diante.
            </T>
          </>
        )}
      </View>
    </Tela>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <T style={{ fontSize: 14, fontFamily: fonte.sansMedia }}>{rotulo}</T>
      {children}
    </View>
  );
}

const estilos = StyleSheet.create({
  marca: { fontFamily: fonte.serifItalica, fontSize: 48, lineHeight: 52, letterSpacing: -1 },
  h1: { marginTop: 40, fontFamily: fonte.serif, fontSize: 34, lineHeight: 40, letterSpacing: -0.3 },
  h2: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 36, letterSpacing: -0.3 },
  p: { marginTop: 16, fontSize: 16, lineHeight: 25, color: cor.apoio },
  p2: { fontSize: 15, lineHeight: 23, color: cor.apoio },
  ponto: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  pontoTexto: { flex: 1, fontSize: 15, lineHeight: 22 },
  icone: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  qrTitulo: { color: cor.branco, fontSize: 16, fontFamily: fonte.sansForte },
  qrTexto: { color: cor.ladoClaro, fontSize: 15, lineHeight: 22, textAlign: "center" },
  mira: { width: 240, height: 240, borderRadius: 24, borderWidth: 3, borderColor: cor.marca },
  voltar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -8,
    alignSelf: "flex-start",
  },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 16,
    fontFamily: fonte.sans,
    color: cor.tinta,
    backgroundColor: cor.branco,
  },
  sas: {
    fontFamily: fonte.sansForte,
    fontSize: 44,
    letterSpacing: 4,
    textAlign: "center",
    marginVertical: 8,
    fontVariant: ["tabular-nums"],
  },
});
