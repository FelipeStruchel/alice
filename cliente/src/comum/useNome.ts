/** O campo do nome de uma conversa: escrever, pedir um para a Alice, salvar e o que dizer quando não dá. */
import { useRef, useState } from "react";
import { type ApiAlice, type Conversa, FRASES_CONVERSAS, LETRAS_DO_NOME } from "../nucleo";

export type CampoDoNome = {
  valor: string;
  mudar: (v: string) => void;
  /** null: ela não está fazendo nada */
  dela: "pensando" | "deu" | null;
  /** a linha embaixo do campo */
  aviso: { texto: string; erro?: boolean } | null;
  podeSalvar: boolean;
  salvando: boolean;
  naoSalvou: boolean;
  pedir: () => void;
  voltar: () => void;
  /** true: pode fechar o campo (salvou, ou não havia o que mudar) */
  salvar: () => Promise<boolean>;
};

export function useNome(api: ApiAlice, c: Conversa, gravar: (titulo: string) => Promise<void>): CampoDoNome {
  const [valor, setValor] = useState(c.titulo);
  const [dela, setDela] = useState<CampoDoNome["dela"]>(null);
  const [semIdeia, setSemIdeia] = useState(false);
  const [naoSalvou, setNaoSalvou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const atual = useRef(valor);
  /** o que estava no campo antes de ela dar um nome, e os que ela já deu */
  const antes = useRef(valor);
  const dados = useRef<string[]>([]);
  const por = (v: string) => {
    atual.current = v;
    setValor(v);
  };
  const vazio = !valor.trim();
  return {
    valor,
    dela,
    salvando,
    naoSalvou,
    podeSalvar: !vazio && !salvando,
    aviso: naoSalvou
      ? { texto: FRASES_CONVERSAS.naoSalvou, erro: true }
      : semIdeia
        ? { texto: FRASES_CONVERSAS.semIdeia }
        : vazio
          ? { texto: FRASES_CONVERSAS.semNome }
          : valor.length >= LETRAS_DO_NOME
            ? { texto: FRASES_CONVERSAS.comprido }
            : null,
    mudar: (v) => {
      por(v.replace(/[\r\n]+/g, " ").slice(0, LETRAS_DO_NOME));
      setNaoSalvou(false);
      setSemIdeia(false);
      if (dela === "deu") setDela(null);
    },
    pedir: () => {
      if (dela === "pensando") return;
      const no_campo = atual.current;
      if (dela !== "deu") antes.current = no_campo;
      setDela("pensando");
      setSemIdeia(false);
      setNaoSalvou(false);
      api.pedirNome(c.id, [c.titulo, ...dados.current].filter(Boolean).slice(-10)).then(
        ({ nome }) => {
          dados.current.push(nome);
          // ele continuou escrevendo o dele: o dele fica
          if (atual.current !== no_campo) return setDela(null);
          por(nome);
          setDela("deu");
        },
        () => {
          setDela(null);
          setSemIdeia(true);
        },
      );
    },
    voltar: () => {
      por(antes.current);
      setDela(null);
    },
    salvar: async () => {
      const nome = atual.current.trim().replace(/\s+/g, " ");
      if (!nome || salvando) return false;
      if (nome === c.titulo) return true;
      setSalvando(true);
      setNaoSalvou(false);
      try {
        await gravar(nome);
        return true;
      } catch {
        setNaoSalvou(true);
        return false;
      } finally {
        setSalvando(false);
      }
    },
  };
}
