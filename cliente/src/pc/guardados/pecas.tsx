/** Peças do cofre e dos dados e notas no PC (canvas "Alice: ferramentas, cofre e mexer no PC", 30/12/2026). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  type CampoEditado,
  campoVazio,
  comAno,
  copiou,
  daquiA,
  deOndeVeio,
  ErroDaApi,
  type ItemCofre,
  type OrigemDoDado,
  type PastaCofre,
  PRAZOS_DE_VALIDADE,
  seloDaValidade,
  TIPOS_ITEM,
  type TipoItem,
  type Vence,
} from "../../nucleo";
import { useDialogo } from "../arquivos/Apagar";
import { useConfirmar } from "../dialogo";
import { useEstiloFerramentas } from "../ferramentas/pecas";
import { useEstiloLembretes } from "../lembretes/comum";
import { Menu } from "../Menu";
import { Ic } from "../pecas";

/** O CSS destas telas vem depois do de ferramentas, de onde saem os botões, as caixas e as janelas. */
export function useEstiloGuardados() {
  useEstiloLembretes();
  useEstiloFerramentas();
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="guardados"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "guardados.css";
    l.dataset.estilo = "guardados";
    document.head.append(l);
  }, []);
}

export function Marca({ tipo, tamanho = "" }: { tipo: TipoItem; tamanho?: "" | "m" | "g" }) {
  return (
    <span className={`gd-marca gd-${tipo} ${tamanho}`} title={TIPOS_ITEM[tipo].titulo}>
      <Ic n={TIPOS_ITEM[tipo].icone} t={{ "": 20, m: 24, g: 28 }[tamanho]} />
    </span>
  );
}

export function SeloValidade({ item, relogio }: { item: ItemCofre; relogio?: boolean }) {
  const { texto, tom } = seloDaValidade(item);
  if (!tom) return relogio ? null : <span className="selo">{texto}</span>;
  return (
    <span className={`selo ${tom}`}>
      {relogio && <Ic n="clock" t={14} e="2" />}
      {texto}
    </span>
  );
}

export function TresPontos({
  rotulo,
  classe = "gd-tres",
  children,
}: {
  rotulo: string;
  classe?: string;
  children: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <span className={classe}>
      <button
        type="button"
        aria-label={`Mais ações: ${rotulo}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
      >
        <Ic n="mais" t={20} e="2" />
      </button>
      {aberto && (
        <Menu rotulo={rotulo} aoFechar={() => setAberto(false)}>
          {children}
        </Menu>
      )}
    </span>
  );
}

export function Voltar({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="fe-voltar" href={href}>
      <Ic n="back" t={20} e="2" />
      {children}
    </a>
  );
}

/** A janela por cima da tela. O formulário manda com Enter; Esc e Cancelar fecham sem mudar nada. */
export function Janela({
  titulo,
  larga,
  sim,
  perigo,
  ocupado,
  pronto = true,
  aoEnviar,
  aoFechar,
  extra,
  children,
}: {
  titulo: string;
  larga?: 440 | 540 | 600;
  sim: string;
  perigo?: boolean;
  ocupado?: boolean;
  pronto?: boolean;
  aoEnviar: () => void;
  aoFechar: () => void;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  const dlg = useDialogo(aoFechar);
  useEffect(() => dlg.current?.querySelector<HTMLElement>("[data-foco]")?.focus(), [dlg]);
  return (
    <dialog ref={dlg} className={`fe-dlg gd-${larga ?? 540}`} aria-label={titulo}>
      <form
        className="gd-form"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ocupado && pronto) aoEnviar();
        }}
      >
        <div className="corpo">
          <h2>{titulo}</h2>
          {children}
        </div>
        <div className="rodape">
          <button type="button" className="fe-btn sec" onClick={() => dlg.current?.close()}>
            Cancelar
          </button>
          {extra}
          <button type="submit" className={`fe-btn${perigo ? " cheio-perigo" : ""}`} disabled={ocupado || !pronto}>
            {sim}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function CampoTexto({
  rotulo,
  valor,
  aoMudar,
  tipo = "text",
  dica,
  ajuda,
  bom,
  erro,
  linhas,
  foco,
  modo,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: "text" | "password" | "date";
  dica?: string;
  ajuda?: React.ReactNode;
  /** a ajuda em verde, com o visto */
  bom?: boolean;
  erro?: string | null;
  linhas?: number;
  foco?: boolean;
  modo?: "url";
}) {
  const comum = {
    className: "gd-input",
    value: valor,
    placeholder: dica,
    "aria-invalid": !!erro || undefined,
    autoFocus: foco,
    "data-foco": foco || undefined,
  };
  return (
    <div>
      {/* biome-ignore lint/a11y/noLabelWithoutControl: o campo vem dentro */}
      <label className="fe-campo">
        <span>{rotulo}</span>
        {linhas ? (
          <textarea {...comum} rows={linhas} onChange={(e) => aoMudar(e.target.value)} />
        ) : (
          <input
            {...comum}
            type={tipo}
            inputMode={modo}
            autoComplete={tipo === "password" ? "new-password" : "off"}
            spellCheck={false}
            onChange={(e) => aoMudar(e.target.value)}
          />
        )}
      </label>
      {erro ? (
        <span className="gd-ajuda ruim" role="alert">
          <Ic n="alert" t={16} e="2" />
          {erro}
        </span>
      ) : (
        ajuda && (
          <span className={`gd-ajuda${bom ? " bom" : ""}`}>
            {bom && <Ic n="check" t={16} e="2.2" />}
            {ajuda}
          </span>
        )
      )}
    </div>
  );
}

export function EscolhaPasta({
  rotulo = "Pasta",
  pastas,
  valor,
  aoMudar,
}: {
  rotulo?: string;
  pastas: PastaCofre[];
  valor: string | null;
  aoMudar: (v: string | null) => void;
}) {
  return (
    <label className="fe-campo">
      <span>{rotulo}</span>
      <span className="gd-select">
        <select value={valor ?? ""} onChange={(e) => aoMudar(e.target.value || null)}>
          <option value="">Sem pasta</option>
          {pastas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
        <Ic n="down" t={18} e="2" />
      </span>
    </label>
  );
}

/** "Vence quando?": os prazos prontos ou um dia que ele escolhe. */
export function QuandoVence({ valor, aoMudar }: { valor: Vence; aoMudar: (v: Vence) => void }) {
  const [escolhendo, setEscolhendo] = useState(!!valor.vence_em && !valor.ciclo);
  return (
    <div>
      <span className="gd-rot longe" id="vence-rot">
        Vence quando?
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: botões lado a lado, com o rótulo em cima */}
      <div className="gd-prazos" role="group" aria-labelledby="vence-rot">
        {PRAZOS_DE_VALIDADE.map((p) => (
          <button
            key={p.texto}
            type="button"
            aria-pressed={!escolhendo && valor.ciclo === p.dias && (p.dias !== null || !valor.vence_em)}
            onClick={() => {
              setEscolhendo(false);
              aoMudar({ ciclo: p.dias, vence_em: p.dias ? daquiA(p.dias) : null });
            }}
          >
            {p.texto}
          </button>
        ))}
        <button type="button" aria-pressed={escolhendo} onClick={() => setEscolhendo(true)}>
          Escolher o dia
        </button>
        {escolhendo && (
          <input
            type="date"
            aria-label="Dia em que vence"
            min={daquiA(1)}
            value={valor.vence_em ?? ""}
            onChange={(e) => aoMudar({ ciclo: null, vence_em: e.target.value || null })}
          />
        )}
      </div>
      {valor.vence_em && <p className="fe-nota depois">Vence em {comAno(valor.vence_em)}. Eu aviso 7 dias antes.</p>}
    </div>
  );
}

/** "O que é" e "Valor", em linhas. No cofre o valor fica escondido, com o olho; em dados abertos, com o x para tirar. */
export function Campos({
  campos,
  aoMudar,
  secreto,
  erro,
}: {
  campos: CampoEditado[];
  aoMudar: (c: CampoEditado[]) => void;
  secreto?: boolean;
  erro?: { id: number; texto: string } | null;
}) {
  const mudar = (id: number, m: Partial<CampoEditado>) =>
    aoMudar(campos.map((c) => (c.id === id ? { ...c, ...m } : c)));
  return (
    <div className="gd-campos">
      <div className="rotulos" aria-hidden="true">
        <span>O que é</span>
        <span>Valor</span>
      </div>
      <div className="linhas">
        {campos.map((c, i) => (
          <div key={c.id}>
            <div className="linha">
              <input
                className="gd-input"
                aria-label={`O que é, campo ${i + 1}`}
                value={c.nome}
                onChange={(e) => mudar(c.id, { nome: e.target.value })}
              />
              <input
                className="gd-input"
                aria-label={`Valor de ${c.nome || `campo ${i + 1}`}`}
                aria-invalid={erro?.id === c.id || undefined}
                type={secreto && !c.aberto ? "password" : "text"}
                autoComplete={secreto ? "new-password" : "off"}
                spellCheck={false}
                placeholder={c.antes ? "Fica o que já está" : undefined}
                value={c.valor}
                onChange={(e) => mudar(c.id, { valor: e.target.value })}
              />
              {secreto ? (
                <button
                  type="button"
                  className="gd-olho"
                  aria-pressed={!!c.aberto}
                  aria-label={`${c.aberto ? "Esconder" : "Mostrar"} o que você escreveu em ${c.nome || `campo ${i + 1}`}`}
                  onClick={() => mudar(c.id, { aberto: !c.aberto })}
                >
                  <Ic n="eye" t={20} />
                </button>
              ) : c.antes ? (
                <span className="gd-olho" />
              ) : (
                <button
                  type="button"
                  className="gd-olho"
                  aria-label={`Tirar ${c.nome || `campo ${i + 1}`}`}
                  onClick={() => aoMudar(campos.length > 1 ? campos.filter((o) => o.id !== c.id) : [campoVazio()])}
                >
                  <Ic n="x" t={18} e="2" />
                </button>
              )}
            </div>
            {erro?.id === c.id && (
              <span className="gd-ajuda ruim" role="alert">
                <Ic n="alert" t={16} e="2" />
                {erro.texto}
              </span>
            )}
          </div>
        ))}
      </div>
      <button type="button" className="gd-mais" onClick={() => aoMudar([...campos, campoVazio()])}>
        <Ic n="plus" t={18} e="2" />
        Adicionar outro campo
      </button>
    </div>
  );
}

/** A tarja escura com um botão: "Conta de água está no cofre. Ver". Some sozinha. */
export function Tarja({
  texto,
  botao,
  dura = 12_000,
  aoClicar,
  aoSumir,
}: {
  texto: string;
  botao?: string;
  dura?: number;
  aoClicar?: () => void;
  aoSumir: () => void;
}) {
  const sumir = useRef(aoSumir);
  sumir.current = aoSumir;
  // biome-ignore lint/correctness/useExhaustiveDependencies: outro texto começa a contar de novo
  useEffect(() => {
    const t = setTimeout(() => sumir.current(), dura);
    return () => clearTimeout(t);
  }, [texto, dura]);
  return (
    <div className="fe-desfazer" role="status">
      <span>{texto}</span>
      {botao && (
        <button type="button" onClick={aoClicar}>
          {botao}
        </button>
      )}
    </div>
  );
}

const MINUTO = 60_000;
let copiado = "";
/** Tira da área de transferência o que foi copiado do cofre, se ainda for aquilo que está lá. */
async function limparCopia() {
  if (!copiado) return;
  const era = copiado;
  copiado = "";
  const agora = await navigator.clipboard.readText().catch(() => era);
  if (agora === era) await navigator.clipboard.writeText("").catch(() => {});
}

/**
 * Mostrar e copiar o que está no cofre: o computador pede a digital ou a senha antes. O valor fica só nesta tela, por
 * um minuto, e some se ele sair dela.
 */
export function useRevelar(api: ApiAlice, anunciar: (t: string) => void) {
  const confirmar = useConfirmar();
  const [visto, setVisto] = useState<{ campo: string; valor: string; ate: number } | null>(null);
  const [resta, setResta] = useState(0);
  const [esperando, setEsperando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!visto) return;
    const contar = () => {
      const s = Math.ceil((visto.ate - Date.now()) / 1000);
      setResta(s);
      if (s <= 0) setVisto(null);
    };
    contar();
    const t = setInterval(contar, 500);
    return () => clearInterval(t);
  }, [visto]);

  /** Faz `f` depois que o computador confirma que é ele. Sem digital nem senha para pedir, pergunta aqui mesmo. */
  const comDigital = useCallback(
    async <T,>(f: (mesmoAssim: boolean) => Promise<T>): Promise<T | null> => {
      setErro(null);
      setEsperando(true);
      try {
        try {
          return await f(false);
        } catch (e) {
          if (!(e instanceof ErroDaApi) || e.codigo !== "sem_digital") throw e;
          const sim = await confirmar({
            titulo: "Mostrar mesmo assim?",
            texto:
              "Este computador não tem digital nem senha para eu pedir. Quem estiver na sua frente também vai ver.",
            rotuloSim: "Mostrar",
            rotuloNao: "Cancelar",
            perigo: false,
          });
          return sim ? await f(true) : null;
        }
      } catch (e) {
        setErro((e as Error).message);
        return null;
      } finally {
        setEsperando(false);
      }
    },
    [confirmar],
  );

  const mostrar = async (id: string, campo: string) => {
    const r = await comDigital((mesmo_assim) => api.mostrarDoCofre(id, { campo, mesmo_assim }));
    if (r) setVisto({ campo, valor: r.valor, ate: Date.now() + MINUTO });
  };
  const copiar = async (id: string, campo: string) => {
    const r = await comDigital((mesmo_assim) => api.mostrarDoCofre(id, { campo, copiar: true, mesmo_assim }));
    if (!r) return;
    try {
      await navigator.clipboard.writeText(r.valor);
    } catch {
      setErro("Não consegui copiar. Clique em Mostrar e copie à mão.");
      return;
    }
    copiado = r.valor;
    setTimeout(limparCopia, MINUTO);
    setAviso(`${copiou(campo)}. Some em 1 minuto.`);
    anunciar(`${copiou(campo)}.`);
  };
  const tarja = aviso && (
    <Tarja
      texto={aviso}
      botao="Limpar já"
      dura={MINUTO}
      aoClicar={() => {
        limparCopia();
        setAviso(null);
      }}
      aoSumir={() => setAviso(null)}
    />
  );
  return { visto, resta, esperando, erro, mostrar, copiar, esconder: () => setVisto(null), comDigital, tarja };
}

/** O nome de algo do cofre no lugar do valor. */
export const ChipDoCofre = ({ texto }: { texto: string }) => (
  <span className="gd-chip">
    <Ic n="etiqueta" t={14} e="2" />
    {texto}
  </span>
);

export const Bolas = ({ n }: { n: number }) => (
  <span role="img" className="bolas" aria-label="Escondido">
    {"•".repeat(n)}
  </span>
);

/** Copiar o que não é segredo, com a tarja simples. */
export async function copiarAberto(valor: string, anunciar: (t: string) => void, nome: string) {
  await navigator.clipboard
    .writeText(valor)
    .then(() => anunciar(`${copiou(nome)}.`))
    .catch(() => anunciar("Não consegui copiar."));
}

export function DeOnde({ de, longo }: { de: OrigemDoDado; longo?: boolean }) {
  const o = deOndeVeio(de, longo);
  return (
    <>
      {o.antes}
      {o.titulo && " "}
      {o.titulo && (o.conversa ? <a href={`#/c/${encodeURIComponent(o.conversa)}`}>{o.titulo}</a> : o.titulo)}
      {o.depois}
    </>
  );
}
