/** Peças dos lembretes no PC: ícones, campos (com a leitura do "quando" ao vivo) e a barra de Desfazer. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { type ApiAlice, type Frente, type FrenteDoLembrete, fichasDeQuando } from "../../nucleo";
import { Inicial, mensagem, useEstiloFrentes } from "../frentes/comum";
import { Ic } from "../pecas";

/** O CSS destas telas fica à parte e só carrega quando uma delas abre (o app.css aprovado não muda). */
export function useEstiloLembretes(ativo = true) {
  useEstiloFrentes(ativo); // a inicial colorida da frente
  useLayoutEffect(() => {
    if (!ativo || document.querySelector('link[data-estilo="lembretes"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "lembretes.css";
    l.dataset.estilo = "lembretes";
    document.head.append(l);
  }, [ativo]);
}

const EVENTO = "alice-lembretes";
/** Algum lembrete mudou nesta janela: a conta da barra lateral e a visão Avisos conferem de novo. */
export const avisarQueMudou = () => window.dispatchEvent(new Event(EVENTO));
export function useQuandoMudar(f: () => void) {
  useEffect(() => {
    window.addEventListener(EVENTO, f);
    return () => window.removeEventListener(EVENTO, f);
  }, [f]);
}

export const hashDoLembrete = (id?: string) => (id ? `#/avisos/${encodeURIComponent(id)}` : "#/avisos");

export function FrenteOuSem({ frente }: { frente: FrenteDoLembrete | null }) {
  if (!frente) return <span className="lb-sem-frente">Sem frente</span>;
  return (
    <span className="lb-frente">
      <Inicial cor={frente.cor} letra={frente.inicial} tamanho={20} cinza={frente.status !== "ativa"} />
      {frente.nome}
    </span>
  );
}

export function Alerta({ children }: { children: React.ReactNode }) {
  return (
    <p className="lb-alerta" role="alert">
      <Ic n="alert" t={16} e="2" />
      <span>{children}</span>
    </p>
  );
}

/** Espera ele parar de digitar antes de ler o "quando". */
const PAUSA_MS = 350;
export type Leitura = { texto: string | null; erro: string | null };

/** Como a Alice entende o "quando" enquanto ele digita: a linha verde, ou a frase que diz como escrever. */
export function useLeitura(api: ApiAlice, quando: string, ligada = true): Leitura {
  const [r, setR] = useState<Leitura & { de: string }>({ texto: null, erro: null, de: "" });
  const q = quando.trim();
  useEffect(() => {
    if (!ligada || !q) return;
    let vivo = true;
    const t = setTimeout(() => {
      api.entenderQuando(q).then(
        (x) => vivo && setR({ texto: x.texto, erro: null, de: q }),
        (e) => vivo && setR({ texto: null, erro: mensagem(e), de: q }),
      );
    }, PAUSA_MS);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [api, q, ligada]);
  return r.de === q && q ? r : { texto: null, erro: null };
}

export function CampoTexto({
  rotulo,
  valor,
  aoMudar,
  mostraRotulo = true,
  dica,
  leitura,
  focar = false,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  mostraRotulo?: boolean;
  dica?: string;
  leitura?: Leitura;
  focar?: boolean;
}) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focar) campo.current?.focus();
  }, [focar]);
  return (
    <div className="lb-campo">
      {mostraRotulo && (
        <label className="lb-rotulo" htmlFor={id}>
          {rotulo}
        </label>
      )}
      <input
        ref={campo}
        id={id}
        type="text"
        value={valor}
        placeholder={dica}
        aria-label={mostraRotulo ? undefined : rotulo}
        aria-invalid={leitura?.erro ? "true" : undefined}
        aria-describedby={leitura ? `${id}-l` : undefined}
        autoComplete="off"
        maxLength={200}
        onChange={(e) => aoMudar(e.target.value)}
      />
      {leitura && (
        <span id={`${id}-l`} aria-live="polite">
          {leitura.texto && (
            <span className="lb-entendido">
              <Ic n="check" t={16} e="2.2" />
              <span>{leitura.texto}</span>
            </span>
          )}
          {leitura.erro && (
            <span className="lb-nao-entendi">
              <Ic n="alert" t={16} e="2" />
              <span>{leitura.erro}</span>
            </span>
          )}
        </span>
      )}
    </div>
  );
}

export function Fichas({
  itens,
  escolhida,
  aoEscolher,
}: {
  itens?: string[];
  escolhida?: string | null;
  aoEscolher: (t: string) => void;
}) {
  const [prontas] = useState(() => itens ?? fichasDeQuando(new Date()));
  return (
    <div className="lb-fichas">
      {(itens ?? prontas).map((t) => (
        <button key={t} type="button" aria-pressed={t === escolhida} onClick={() => aoEscolher(t)}>
          {t}
        </button>
      ))}
    </div>
  );
}

/** A frente do lembrete. `frentes`: as que recebem lembrete; a atual entra mesmo pausada. */
export function SeletorFrente({
  frentes,
  valor,
  atual,
  aoMudar,
  mostraRotulo = true,
}: {
  frentes: Pick<Frente, "id" | "nome" | "inicial" | "cor" | "status">[];
  valor: string | null;
  atual?: FrenteDoLembrete | null;
  aoMudar: (id: string | null) => void;
  mostraRotulo?: boolean;
}) {
  const id = useId();
  const lista = frentes.filter((f) => f.status === "ativa" || f.id === atual?.id);
  if (atual && !lista.some((f) => f.id === atual.id)) lista.unshift(atual);
  const escolhida = lista.find((f) => f.id === valor);
  return (
    <div className="lb-seletor">
      {mostraRotulo && (
        <label className="lb-rotulo" htmlFor={id}>
          Frente
        </label>
      )}
      <span className={escolhida ? "lb-escolha com-inicial" : "lb-escolha"}>
        <select
          id={id}
          aria-label={mostraRotulo ? undefined : "Frente"}
          value={valor ?? ""}
          onChange={(e) => aoMudar(e.target.value || null)}
        >
          <option value="">Sem frente</option>
          {lista.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome}
            </option>
          ))}
        </select>
        {escolhida && <Inicial cor={escolhida.cor} letra={escolhida.inicial} tamanho={20} />}
        <Ic n="down" t={18} e="2" />
      </span>
    </div>
  );
}

/** As frentes, para os seletores. Sem frentes na alice-api, fica vazia e o seletor só diz "Sem frente". */
export function useFrentes(api: ApiAlice, ligado = true): Frente[] {
  const [frentes, setFrentes] = useState<Frente[]>([]);
  useEffect(() => {
    if (!ligado) return;
    let vivo = true;
    api.frentes().then(
      (l) => vivo && setFrentes(l.frentes),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [api, ligado]);
  return frentes;
}

/** "Hoje às 8:00 já passou." com espaço; vazio não deixa espaço sobrando. */
export const juntar = (...p: (string | undefined | null)[]) => p.filter(Boolean).join(" ");
