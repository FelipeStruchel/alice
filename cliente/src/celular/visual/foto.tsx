/** Salvar na galeria, compartilhar e copiar como foto. É feito no celular, sem custo e sem internet. */
import { useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { nomeDeArquivo } from "../../nucleo";
import { abrirAjustes, comNome, compartilhar, copiarFoto, fotografar, naGaleria } from "../arquivos/aparelho";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { MensagemVisual, useMensagem } from "./contexto";
import type { Item } from "./Menus";

type Recado =
  { t: "ok"; texto: string } | { t: "ruim"; texto: string } | { t: "negado" | "nao_deu" | "pedido" | "preparando" };

export type Foto = {
  recado: Recado | null;
  compartilhar: () => void;
  salvar: () => void;
  copiar: () => void;
  dizer: (texto: string, ruim?: boolean) => void;
  noPc?: () => void;
  /** os três jeitos de levar a foto, para o menu */
  itens: Item[];
  /** fica no fim da peça: é onde a foto é montada, fora da tela */
  palco: React.ReactNode;
};

const LARGURA = 390;
type Quem = React.ComponentRef<typeof View>;

/**
 * `peca`: o que vai na foto, sem botões. `alvo`: quando a foto é do que já está na tela (um desenho). `grande`: não cabe
 * numa foto daqui.
 */
export function useFoto(
  titulo: string,
  o: { peca?: () => React.ReactNode; alvo?: React.RefObject<Quem | null>; grande?: boolean },
): Foto {
  const m = useMensagem();
  const [recado, setRecado] = useState<Recado | null>(null);
  const [montando, setMontando] = useState(false);
  const folha = useRef<Quem>(null);
  const pronta = useRef<(() => void) | null>(null);
  const passageiro = (r: Recado) => {
    setRecado(r);
    if ("texto" in r) AccessibilityInfo.announceForAccessibility(r.texto);
    setTimeout(() => setRecado((x) => (x === r ? null : x)), 3000);
  };
  const tirar = async (): Promise<string> => {
    if (o.grande) throw new Error("grande demais");
    if (o.alvo) return fotografar(o.alvo);
    const t = setTimeout(() => setRecado({ t: "preparando" }), 1000);
    try {
      const montou = new Promise<void>((ok) => {
        pronta.current = ok;
      });
      setMontando(true);
      await montou;
      // as letras e os gráficos entram no quadro seguinte ao da medida
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      return await fotografar(folha);
    } finally {
      clearTimeout(t);
      setMontando(false);
      setRecado((r) => (r?.t === "preparando" ? null : r));
    }
  };
  const comFoto = async (fazer: (uri: string) => Promise<void>) => {
    let uri: string;
    try {
      uri = await tirar();
    } catch {
      setRecado({ t: "nao_deu" });
      return;
    }
    await fazer(uri);
  };
  const nome = `${nomeDeArquivo(titulo)}.png`;
  const mandar = () =>
    void comFoto(async (uri) => {
      setRecado(null);
      await compartilhar(await comNome(uri, nome), "image/png", nome).catch(() => {}); // ele fechou a lista
    });
  const salvar = () =>
    void comFoto(async (uri) => {
      const r = await naGaleria(await comNome(uri, nome)).catch(() => "falhou" as const);
      if (r === "salva") passageiro({ t: "ok", texto: "Salva na galeria" });
      else if (r === "negado") setRecado({ t: "negado" });
      else
        setRecado({
          t: "ruim",
          texto:
            r === "sem_espaco"
              ? "Não coube na galeria: o celular está sem espaço. Libere um pouco e tente de novo."
              : "Não consegui salvar na galeria agora. Tente de novo, ou use Compartilhar.",
        });
    });
  const copiar = () =>
    void comFoto(async (uri) => {
      await copiarFoto(uri).then(
        () => passageiro({ t: "ok", texto: "Imagem copiada" }),
        () => setRecado({ t: "ruim", texto: "Não consegui copiar a imagem agora. Tente de novo." }),
      );
    });
  const { deixarNoPc } = m;
  return {
    recado,
    compartilhar: mandar,
    salvar,
    copiar,
    dizer: (texto, ruim) => passageiro({ t: ruim ? "ruim" : "ok", texto }),
    noPc: deixarNoPc
      ? () =>
          void deixarNoPc(titulo).then(
            () => setRecado({ t: "pedido" }),
            () => setRecado({ t: "ruim", texto: "Não consegui pedir ao PC agora. Tente de novo." }),
          )
      : undefined,
    itens: [
      { icone: "compartilhar", rotulo: "Compartilhar como foto", fazer: mandar },
      { icone: "foto", rotulo: "Salvar na galeria", fazer: salvar },
      { icone: "copiar", rotulo: "Copiar a imagem", fazer: copiar },
    ],
    palco: montando && o.peca && (
      <View
        ref={folha}
        collapsable={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={() => pronta.current?.()}
        style={s.palco}
      >
        <MensagemVisual.Provider value={{ em: m.em, foto: true, largura: LARGURA - 40 }}>
          {o.peca()}
        </MensagemVisual.Provider>
      </View>
    ),
  };
}

const Ok = ({ texto }: { texto: string }) => (
  <View accessibilityLiveRegion="polite" style={s.linha}>
    <Desenho n="check" t={16} c="#1E6B42" e={2.4} />
    <T style={s.ok}>{texto}</T>
  </View>
);
export const Ruim = ({ texto }: { texto: string }) => (
  <View accessibilityRole="alert" style={[s.linha, { alignItems: "flex-start", gap: 8 }]}>
    <Desenho n="alert" t={18} c="#8F1D17" e={2} />
    <T style={s.ruim}>{texto}</T>
  </View>
);

/** Uma linha curta, no pé de quem foi fotografado. */
export function LinhaDaFoto({ f }: { f: Foto }) {
  const r = f.recado;
  if (r?.t === "ok") return <Ok texto={r.texto} />;
  if (r?.t === "ruim") return <Ruim texto={r.texto} />;
  if (r?.t === "preparando") return <T style={s.ruim}>Preparando a foto</T>;
  return null;
}
export const temLinha = (f: Foto) => f.recado?.t === "ok" || f.recado?.t === "ruim";

/** O que pede uma decisão dele, embaixo da peça. */
export function AvisoDaFoto({ f }: { f: Foto }) {
  const t = f.recado?.t;
  if (t === "negado")
    return (
      <View accessibilityRole="alert" style={s.negado}>
        <Desenho n="alert" t={20} c="#5C3A00" e={2} />
        <View style={{ flex: 1, gap: 10 }}>
          <T style={s.negadoTexto}>
            <T style={[s.negadoTexto, { fontFamily: fonte.sansForte }]}>A Alice não pode salvar na galeria. </T>
            Libere nos ajustes do celular, ou use Compartilhar.
          </T>
          <View style={s.botoes}>
            <Btn rotulo="Compartilhar" style={s.botao} onPress={f.compartilhar} />
            <Btn rotulo="Abrir os ajustes" tipo="secundario" style={s.botao} onPress={abrirAjustes} />
          </View>
        </View>
      </View>
    );
  if (t === "nao_deu")
    return (
      <View style={s.cartao}>
        <Ruim texto="Não consegui fazer a foto aqui." />
        {f.noPc && (
          <>
            <T style={s.texto}>No PC ela sai. Quer que eu deixe pronta lá?</T>
            <Btn rotulo="Deixar pronta no PC" style={s.botao} onPress={f.noPc} />
          </>
        )}
      </View>
    );
  if (t === "pedido")
    return (
      <View style={s.cartao}>
        <Ok texto="A foto vai aparecer aqui na conversa" />
      </View>
    );
  return null;
}

const s = StyleSheet.create({
  palco: {
    position: "absolute",
    left: -4000,
    top: 0,
    width: LARGURA,
    padding: 20,
    backgroundColor: cor.branco,
  },
  linha: { flexDirection: "row", alignItems: "center", gap: 7 },
  ok: { fontSize: 14, lineHeight: 20, color: "#1E6B42", fontFamily: fonte.sansForte },
  ruim: { flex: 1, fontSize: 14, lineHeight: 21, color: "#8F1D17" },
  texto: { fontSize: 15, lineHeight: 22 },
  negado: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#FDF3DC",
    borderWidth: 1,
    borderColor: "#F2B544",
    borderRadius: 12,
    padding: 14,
  },
  negadoTexto: { fontSize: 15, lineHeight: 23, color: "#5C3A00" },
  botoes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  botao: { alignSelf: "flex-start", paddingHorizontal: 16 },
  cartao: {
    gap: 12,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
});
