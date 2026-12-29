/** Os arquivos na caixa de escrever do celular: o clipe, a folha de escolher, o que ele pôs, o que ficou de fora e a senha. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Image, Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  type Anexo,
  ErroDaApi,
  type Escolhido,
  type FilaDeAnexos,
  linhaDoAnexo,
  type NomeDesenho,
  type ResumoArquivos,
  tipoPeloNome,
} from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Folha, l as folha } from "../componentes/lembretes";
import { cor, fonte } from "../tema";
import { escolherArquivos, escolherFotos, tirarFoto } from "./aparelho";
import { useArquivos, useRetomar } from "./contexto";
import { depoisDaFolha } from "./Menu";
import { Folhinha, Fora } from "./pecas";

export type CaixaDeArquivos = ReturnType<typeof useCaixaDeArquivos>;

const POR_VEZ = 10;

/** `conversa`: o id da conversa, criada na hora se ainda não existe (o arquivo sobe antes da mensagem). */
export function useCaixaDeArquivos(conversa: () => Promise<string>) {
  const { api, pcLigado, novaFila } = useArquivos();
  const [resumo, setResumo] = useState<ResumoArquivos | null>(null);
  const [semArquivos, setSemArquivos] = useState(false);
  const garantir = useRef(conversa);
  garantir.current = conversa;
  const [fila, setFila] = useState(() => novaFila(() => garantir.current()));
  const atual = useRef(fila);
  atual.current = fila;
  const quadro = useSyncExternalStore(fila.ouvir, fila.quadro);
  useRetomar(fila);
  useEffect(() => () => atual.current.fechar(), []);

  // Uma Alice antiga responde 404: a caixa fica como sempre foi. Com o PC desligado o clipe aparece desligado.
  useEffect(() => {
    if (!pcLigado) return;
    let vivo = true;
    api.resumoArquivos().then(
      (r) => vivo && setResumo(r),
      (e) => vivo && e instanceof ErroDaApi && e.status === 404 && setSemArquivos(true),
    );
    return () => {
      vivo = false;
    };
  }, [api, pcLigado]);

  return useMemo(
    () => ({
      tem: !semArquivos && (!!resumo || !pcLigado),
      primeiro: !!resumo?.primeiro,
      fila,
      quadro,
      /** falta a senha, ou um não abriu: a mensagem espera ele resolver */
      presa: quadro.itens.some((i) => i.estado === "senha" || i.estado === "ruim"),
      cabem: (resumo?.por_vez ?? POR_VEZ) - quadro.itens.length,
      /** A mensagem vai: a fila segue com ela e a caixa começa outra. */
      levar(): FilaDeAnexos {
        const outra = novaFila(() => garantir.current());
        atual.current = outra; // a tela pode fechar agora mesmo: a que foi continua subindo
        setFila(outra);
        setResumo((r) => r && { ...r, primeiro: false });
        return fila;
      },
      /** O envio não deu ou ele cancelou: os arquivos voltam para a caixa. */
      devolver: (f: FilaDeAnexos) => setFila(f),
    }),
    [semArquivos, resumo, pcLigado, fila, quadro, novaFila],
  );
}

export function BotaoClipe({ caixa, desligado }: { caixa: CaixaDeArquivos; desligado?: boolean }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mandar um arquivo"
        disabled={desligado}
        onPress={() => setAberta(true)}
        style={({ pressed }) => [s.clipe, desligado && { opacity: 0.45 }, pressed && { opacity: 0.6 }]}
      >
        <Desenho n="clipe" t={22} c={cor.apoio} e={1.9} />
      </Pressable>
      {aberta && <Escolher caixa={caixa} aoFechar={() => setAberta(false)} />}
    </>
  );
}

function Escolher({ caixa, aoFechar }: { caixa: CaixaDeArquivos; aoFechar: () => void }) {
  const [semCamera, setSemCamera] = useState(false);
  const por = (escolher: () => Promise<Escolhido[]>) => {
    aoFechar();
    depoisDaFolha(async () => {
      try {
        const xs = await escolher();
        if (xs.length) await caixa.fila.adicionar(xs);
      } catch {
        caixa.fila.avisar("Não consegui abrir o que você escolheu. Tente de novo.");
      }
    });
  };
  async function foto() {
    const xs = await tirarFoto().catch(() => []);
    if (!xs) return setSemCamera(true);
    por(async () => xs);
  }
  const linha = (n: NomeDesenho, titulo: string, texto: string, aoTocar: () => void, ultima = false) => (
    <Pressable
      accessibilityRole="button"
      onPress={aoTocar}
      style={({ pressed }) => [s.opcao, ultima && { borderBottomWidth: 0 }, pressed && { opacity: 0.6 }]}
    >
      <Desenho n={n} t={26} c={cor.ultramar} e={1.7} />
      <View style={{ flex: 1, gap: 2 }}>
        <T style={s.opcaoTitulo}>{titulo}</T>
        <T style={s.opcaoTexto}>{texto}</T>
      </View>
    </Pressable>
  );
  return (
    <Folha titulo="Mandar para a Alice" aoFechar={aoFechar}>
      <T accessibilityRole="header" style={folha.folhaTitulo}>
        Mandar para a Alice
      </T>
      {semCamera && (
        <View style={s.semCamera}>
          <View style={{ marginTop: 1 }}>
            <Desenho n="alert" t={20} c="#5C3A00" e={2} />
          </View>
          <View style={{ flex: 1, gap: 10 }}>
            <T style={s.semCameraTexto}>
              <T style={[s.semCameraTexto, { fontFamily: fonte.sansForte }]}>{"A Alice não pode usar a câmera. "}</T>
              Libere nos ajustes do celular, ou escolha uma foto que você já tirou.
            </T>
            <Btn
              rotulo="Abrir os ajustes"
              tipo="secundario"
              style={{ alignSelf: "flex-start", paddingHorizontal: 16 }}
              onPress={() => Linking.openSettings()}
            />
          </View>
        </View>
      )}
      <View>
        {linha("camera", "Tirar uma foto", "Boleto, recibo, receita, bilhete", foto)}
        {linha("foto", "Escolher das fotos", "Até 10 de uma vez", () =>
          por(() => escolherFotos(Math.max(1, caixa.cabem))),
        )}
        {linha("folha", "Escolher um arquivo", FRASE_ESCOLHER, () => por(escolherArquivos), true)}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ marginTop: 1 }}>
          <Desenho n="lock" t={18} c={cor.nevoa} e={1.9} />
        </View>
        <T style={s.protegido}>Vai direto para o seu PC, protegido. Nem o servidor no caminho consegue abrir.</T>
      </View>
    </Folha>
  );
}
const FRASE_ESCOLHER = "PDF, planilha, documento do Word e texto";

/** O que ele pôs, em cima do campo de escrever. */
export function AnexosNaCaixa({ caixa }: { caixa: CaixaDeArquivos }) {
  const { fila, quadro } = caixa;
  const [agora, setAgora] = useState(Date.now());
  const andando = quadro.itens.some((i) => i.estado === "enviando");
  useEffect(() => {
    if (!andando) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [andando]);
  const comSenha = quadro.itens.find((i) => i.estado === "senha");
  return (
    <>
      {quadro.itens.length > 0 && (
        <View style={s.itens}>
          {quadro.itens.map((i) =>
            i.miniatura && (i.estado === "pronto" || i.estado === "enviando") ? (
              <Miniatura key={i.chave} i={i} tirar={() => fila.tirar(i.chave)} />
            ) : (
              <Item key={i.chave} i={i} agora={agora} fila={fila} />
            ),
          )}
        </View>
      )}
      {comSenha && <Senha key={comSenha.chave} i={comSenha} abrir={(x) => fila.senha(comSenha.chave, x)} />}
      {quadro.avisos.length > 0 && (
        <View style={s.avisos}>
          {quadro.avisos.map((a) => (
            <Fora key={`${a.nome}${a.texto}`} {...a} />
          ))}
        </View>
      )}
    </>
  );
}

function Miniatura({ i, tirar }: { i: Anexo; tirar: () => void }) {
  return (
    <View style={{ width: 64, height: 64 }}>
      <Image
        source={{ uri: i.miniatura }}
        accessibilityLabel={i.nome}
        style={{ width: 64, height: 64, borderRadius: 10, opacity: i.estado === "pronto" ? 1 : 0.6 }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tirar ${i.nome}`}
        onPress={tirar}
        hitSlop={8}
        style={s.tirarFoto}
      >
        <Desenho n="x" t={13} c={cor.branco} e={2.8} />
      </Pressable>
    </View>
  );
}

function Item({ i, agora, fila }: { i: Anexo; agora: number; fila: FilaDeAnexos }) {
  const { tipo, selo } = tipoPeloNome(i.nome);
  const senha = i.estado === "senha";
  const mal = i.estado === "ruim" || i.estado === "falhou";
  const espera = i.estado === "sem_internet" || i.estado === "sem_pc";
  const tom = senha ? "#6B4200" : mal ? cor.apagar : espera ? "#8A5200" : cor.nevoa;
  return (
    <View style={[s.item, senha && { backgroundColor: "#FDF3DC" }]}>
      <Folhinha tipo={tipo ?? "texto"} selo={selo} t={30} />
      <View style={{ flexShrink: 1, gap: 1 }}>
        <T style={s.itemNome}>{i.nome}</T>
        <T accessibilityLiveRegion="polite" style={[s.itemTexto, { color: tom }]}>
          {linhaDoAnexo(i, true, agora)}
        </T>
        {i.estado === "falhou" && (
          <Pressable accessibilityRole="button" onPress={() => fila.tentar(i.chave)} hitSlop={10}>
            <T style={s.tentar}>Tentar de novo</T>
          </Pressable>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tirar ${i.nome}`}
        onPress={() => fila.tirar(i.chave)}
        hitSlop={6}
        style={s.tirar}
      >
        <Desenho n="x" t={16} c={cor.apoio} e={2.2} />
      </Pressable>
    </View>
  );
}

function Senha({ i, abrir }: { i: Anexo; abrir: (senha: string) => void }) {
  const [v, setV] = useState("");
  return (
    <View style={s.avisos}>
      <T nativeID="rotulo-senha-pdf" style={folha.rotulo}>
        Senha do PDF
      </T>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput
          accessibilityLabelledBy="rotulo-senha-pdf"
          accessibilityLabel="Senha do PDF"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          value={v}
          onChangeText={setV}
          onSubmitEditing={() => v && abrir(v)}
          selectTextOnFocus
          style={[folha.entrada, { flex: 1, paddingHorizontal: 12, borderColor: i.erroSenha ? cor.apagar : "#8E92B8" }]}
        />
        <Btn
          rotulo="Abrir"
          tipo="secundario"
          disabled={i.abrindo || !v}
          style={{ paddingHorizontal: 16 }}
          onPress={() => abrir(v)}
        />
      </View>
      {i.erroSenha ? (
        <T accessibilityRole="alert" style={[s.explica, { color: "#8F1D17" }]}>
          {i.erroSenha}
        </T>
      ) : (
        <T style={s.explica}>Uso só para abrir este arquivo e não guardo.</T>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  clipe: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  opcao: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 2,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  opcaoTitulo: { fontSize: 17, lineHeight: 23, fontFamily: fonte.sansForte },
  opcaoTexto: { fontSize: 14, lineHeight: 19.6, color: cor.nevoa },
  protegido: { flex: 1, fontSize: 14, lineHeight: 21, color: cor.nevoa },
  semCamera: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#FDF3DC",
    borderWidth: 1,
    borderColor: "#F2B544",
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  semCameraTexto: { fontSize: 15, lineHeight: 22.5, color: "#5C3A00" },
  itens: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingTop: 10, paddingHorizontal: 8, paddingBottom: 6 },
  tirarFoto: {
    position: "absolute",
    top: -8,
    right: -8,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: cor.branco,
    backgroundColor: cor.tinta,
    alignItems: "center",
    justifyContent: "center",
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: "100%",
    backgroundColor: "#F1F2F9",
    borderRadius: 10,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 6,
  },
  itemNome: { fontSize: 14, lineHeight: 19, fontFamily: fonte.sansForte },
  itemTexto: { fontSize: 13, lineHeight: 18 },
  tentar: { fontSize: 14, lineHeight: 22, fontFamily: fonte.sansForte, color: cor.ultramar },
  tirar: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  avisos: { paddingHorizontal: 6, paddingTop: 4, paddingBottom: 10, gap: 6 },
  explica: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
});
