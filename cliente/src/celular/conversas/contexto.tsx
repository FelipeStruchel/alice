/** Buscar, renomear e fixar no celular: a lista (do PC ou a guardada aqui), a folha de uma conversa e a barra do pé. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import { type ListaDeConversas, useConversas } from "../../comum/useConversas";
import { type Mudancas, useMudancas } from "../../comum/useMudancas";
import { type ApiAlice, type Conversa, sabeDeNomes } from "../../nucleo";
import type { EstadoCanal } from "../../nucleo/relay/canal";
import { T } from "../componentes/base";
import { l } from "../componentes/lembretes";
import { Folha } from "./Folha";
import { guardarLista, type ListaGuardada, lembrarQueAbriu, lerLista, quandoAbriu } from "./guarda";

export type FolhaAberta = {
  id: string;
  modo: "acoes" | "renomear";
  /** dentro da conversa: a folha tem também "Procurar nesta conversa" */
  procurarNela?: () => void;
};
export type Conversas = ListaDeConversas &
  Mudancas & {
    api: ApiAlice;
    /** `lista` é a que está guardada aqui, de quando o PC esteve ligado */
    guardadaEm: string | null;
    pcLigado: boolean;
    /** um PC com a Alice antiga não sabe procurar, renomear nem fixar */
    sabe: boolean;
    /** quando ele abriu cada conversa neste celular */
    abertas: Record<string, string>;
    /** ele entrou nesta conversa; null: saiu */
    estaEm: (id: string | null) => void;
    abrirFolha: (f: FolhaAberta) => void;
  };

const Contexto = createContext<Conversas | null>(null);
export function useDasConversas(): Conversas {
  const c = useContext(Contexto);
  if (!c) throw new Error("useDasConversas fora do ProvedorDeConversas");
  return c;
}

const anunciar = (t: string) => AccessibilityInfo.announceForAccessibility(t);

export function ProvedorDeConversas({
  api,
  estado,
  children,
}: {
  api: ApiAlice;
  estado: EstadoCanal;
  children: React.ReactNode;
}) {
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  const [veioEm, setVeioEm] = useState<string | null>(null);
  const [guardada, setGuardada] = useState<ListaGuardada | null>(null);
  const [abertas, setAbertas] = useState<Record<string, string>>({});
  const [folha, abrirFolha] = useState<FolhaAberta | null>(null);
  const aoCarregar = useCallback((conversas: Conversa[]) => {
    const em = new Date().toISOString();
    setVeioEm(em);
    void guardarLista({ em, conversas });
  }, []);
  const [aberta, setAberta] = useState<string | null>(null);
  const viva = useConversas(api, aberta, aoCarregar);
  const mudancas = useMudancas(viva, anunciar, () => "Nome trocado.");
  const { recarregar } = viva;

  useEffect(() => {
    void lerLista().then(setGuardada);
    void quandoAbriu().then(setAbertas);
  }, []);
  useEffect(() => {
    if (pcLigado) void recarregar();
  }, [pcLigado, recarregar]);

  const estaEm = useCallback((id: string | null) => {
    setAberta(id);
    if (!id) return;
    setAbertas((a) => ({ ...a, [id]: new Date().toISOString() }));
    void lembrarQueAbriu(id);
  }, []);
  const lista = viva.lista ?? guardada?.conversas ?? null;
  const guardadaEm = pcLigado && viva.lista ? null : viva.lista ? veioEm : (guardada?.em ?? null);
  const valor = useMemo<Conversas>(
    () => ({
      ...viva,
      ...mudancas,
      api,
      lista,
      guardadaEm,
      pcLigado,
      sabe: sabeDeNomes(lista),
      abertas,
      estaEm,
      abrirFolha,
    }),
    [viva, mudancas, api, lista, guardadaEm, pcLigado, abertas, estaEm],
  );
  const c = folha && lista?.find((x) => x.id === folha.id);
  return (
    <Contexto.Provider value={valor}>
      {children}
      {folha && c && (
        <Folha
          key={folha.id}
          c={c}
          modo={folha.modo}
          procurarNela={folha.procurarNela}
          aoFechar={() => abrirFolha(null)}
        />
      )}
    </Contexto.Provider>
  );
}

/** "Fixei Vazamento na pia. Desfazer", acima das abas ou da caixa de escrever. */
export function BarraDasConversas() {
  const { barra } = useDasConversas();
  if (!barra) return null;
  return (
    <View style={l.barra} accessibilityRole={barra.acao === "Desfazer" ? undefined : "alert"}>
      <T style={l.barraTexto}>{barra.texto}</T>
      <Pressable accessibilityRole="button" onPress={barra.fazer} style={l.barraBotao}>
        <T style={l.barraDesfazer}>{barra.acao}</T>
      </Pressable>
    </View>
  );
}
