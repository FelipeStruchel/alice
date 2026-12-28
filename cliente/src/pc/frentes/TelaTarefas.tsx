import { useCallback, useEffect, useState } from "react";
import type { ApiAlice, TarefaAgendada, TarefasAgendadas } from "../../nucleo";
import { Inicial, mensagem, Relogio, Sino, useEstiloFrentes } from "./comum";

type Props = { api: ApiAlice; anunciar: (t: string) => void };

/** Enquanto alguma rodada está na fila ou rodando, a página confere sozinha neste intervalo. */
const CONFERIR_MS = 4000;

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const dd = (n: number) => String(n).padStart(2, "0");
const horaCurta = (d: Date) => `${d.getHours()}:${dd(d.getMinutes())}`;

function diasEntre(d: Date, agora: Date): number {
  const a = new Date(agora);
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** O dia como o desenho escreve: "hoje", "ontem", "amanhã", o dia da semana até 6 dias, ou "23/12". */
export function diaDe(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const n = diasEntre(d, agora);
  if (n === 0) return "hoje";
  if (n === -1) return "ontem";
  if (n === 1) return "amanhã";
  if (Math.abs(n) < 7) return DIAS[d.getDay()];
  return `${dd(d.getDate())}/${dd(d.getMonth() + 1)}`;
}

/** "hoje, 19:02", "segunda, 9:01", "23/12, 20:00". */
export const diaHora = (iso: string, agora = new Date()) => `${diaDe(iso, agora)}, ${horaCurta(new Date(iso))}`;

const capitular = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const semPonto = (s: string) => s.trim().replace(/[.\s]+$/, "");

const emAndamento = (t: TarefaAgendada) => t.ultima?.status === "na_fila" || t.ultima?.status === "rodando";

/** A tela "Tarefas agendadas" (#/tarefas): o que a Alice faz sozinha, em todas as frentes. */
export function TelaTarefas({ api, anunciar }: Props) {
  useEstiloFrentes();
  const [dados, setDados] = useState<TarefasAgendadas | { erro: string } | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pedindo, setPedindo] = useState<string | null>(null);

  const carregar = useCallback(
    () =>
      api.tarefasAgendadas().then(setDados, (e) => setDados((d) => (d && "tarefas" in d ? d : { erro: mensagem(e) }))),
    [api],
  );
  useEffect(() => {
    carregar();
  }, [carregar]);

  const algumaRodando = !!dados && "tarefas" in dados && dados.tarefas.some(emAndamento);
  useEffect(() => {
    if (!algumaRodando) return;
    const t = setInterval(carregar, CONFERIR_MS);
    return () => clearInterval(t);
  }, [algumaRodando, carregar]);

  async function rodar(t: TarefaAgendada) {
    setPedindo(t.id);
    try {
      await api.rodarTarefa(t.id);
      setErros(({ [t.id]: _, ...resto }) => resto);
      anunciar(`Rodando agora: ${t.titulo}.`);
      await carregar();
    } catch (e) {
      setErros((x) => ({
        ...x,
        [t.id]: `Não consegui pedir agora: ${semPonto(mensagem(e))}. Tente de novo daqui a pouco.`,
      }));
    } finally {
      setPedindo(null);
    }
  }

  const lide = (
    <p className="fr-lide">
      O que a Alice faz sozinha, na hora que você marcou, em todas as frentes. Na hora, ela só lê: o que precisar
      enviar, marcar ou gastar fica no relatório, para você decidir.
    </p>
  );

  if (dados && "tarefas" in dados && dados.tarefas.length === 0)
    return (
      <div className="pagina">
        <div className="fr-miolo tf-vazia">
          <h1>Tarefas agendadas</h1>
          {lide}
          <section className="tf-cartao-vazio">
            <h2>Nenhuma tarefa agendada</h2>
            <p>
              Abra uma frente e use <strong>Agendar nesta frente</strong>, por exemplo “todo dia às 19h, até 23/12”. Ela
              aparece aqui, com a última vez que rodou e a próxima.
            </p>
            <a className="fr-btn sec" href="#/frentes">
              Ver as frentes
            </a>
          </section>
        </div>
      </div>
    );

  return (
    <div className="pagina">
      <div className="fr-miolo tf-pagina">
        <div className="tf-principal">
          <h1>Tarefas agendadas</h1>
          {lide}
          {dados && "erro" in dados && <p className="msg-form ruim fr-msg">{`Não consegui abrir: ${dados.erro}`}</p>}
          {dados && "tarefas" in dados && (
            <>
              <div className="tf-lista">
                {dados.tarefas.map((t) => (
                  <Linha key={t.id} t={t} erro={erros[t.id]} pedindo={pedindo === t.id} aoRodar={() => rodar(t)} />
                ))}
              </div>
              <p className="tf-dica">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M12 11v5M12 8v.5" />
                </svg>
                <span>
                  Para agendar ou cancelar uma tarefa, abra a frente dela. Rodar agora faz a mesma rodada da hora
                  marcada e não muda a próxima vez. Só quer ser lembrado? Use <a href="#/avisos">Avisos</a>.
                </span>
              </p>
            </>
          )}
        </div>
        {dados && "tarefas" in dados && (
          <aside className="tf-proximas" aria-labelledby="tf-proximas-titulo">
            <h2 id="tf-proximas-titulo">Próximas execuções</h2>
            {dados.proximas.length > 0 && (
              <ol>
                {dados.proximas.map((p, i) => (
                  <li key={`${p.tarefa_id}-${p.em}`} className={i === 0 ? "primeira" : undefined}>
                    <i aria-hidden="true" />
                    <div>
                      <div className="tf-prox-quando">{capitular(diaHora(p.em))}</div>
                      <div className="tf-prox-titulo">{p.titulo}</div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <p>Tarefa de frente pausada não entra aqui até você reativar a frente.</p>
          </aside>
        )}
      </div>
    </div>
  );
}

function Linha({
  t,
  erro,
  pedindo,
  aoRodar,
}: {
  t: TarefaAgendada;
  erro?: string;
  pedindo: boolean;
  aoRodar: () => void;
}) {
  const pausada = t.frente.status !== "ativa";
  const andamento = emAndamento(t);
  const u = t.ultima;
  let linha: React.ReactNode;
  let extra: React.ReactNode = null;
  if (u?.status === "rodando")
    linha = (
      <>
        <span className="tf-st azul">Rodando agora</span>
        {` · começou às ${horaCurta(new Date(u.disparada_em))}. O relatório aparece na frente quando terminar.`}
      </>
    );
  else if (u?.status === "na_fila")
    linha = (
      <>
        <span className="tf-st azul">Na fila</span>
        {" · começa assim que a Alice terminar o que está fazendo agora."}
      </>
    );
  else {
    const vez = u ? `Última vez: ${diaHora(u.concluida_em ?? u.disparada_em)}` : null;
    if (pausada)
      linha = (
        <>
          {vez ?? "Ainda não rodou"}
          {" · "}
          <span className="tf-st cinza">Parada</span>
        </>
      );
    else if (!u) linha = "Ainda não rodou. Na hora, avisa no seu celular.";
    else if (u.status === "falhou")
      linha = (
        <>
          {vez}
          {" · "}
          <span className="tf-st vermelho">Não terminou</span>
        </>
      );
    else
      linha = (
        <>
          {vez}
          {" · "}
          <span className="tf-st verde">Deu certo</span>
          {u.relatorio_id && (
            <>
              {" · "}
              <a href={`#/frentes/relatorios/${encodeURIComponent(u.relatorio_id)}`}>Ver relatório</a>
            </>
          )}
        </>
      );
    if (pausada)
      extra = (
        <p className="tf-nota">
          A frente está pausada, e tarefa de frente pausada não roda.{" "}
          <a href={`#/frentes/${encodeURIComponent(t.frente.id)}`}>Abrir a frente para reativar</a>
        </p>
      );
    else if (u?.status === "falhou") {
      const depois = t.proxima_em
        ? `Ela tenta de novo ${diaDe(t.proxima_em)}, às ${horaCurta(new Date(t.proxima_em))}, ou agora se você pedir.`
        : "Dá para rodar de novo agora.";
      extra = (
        <p className="tf-nota ruim">{`${capitular(semPonto(u.motivo || "a rodada parou no meio"))}. ${depois}`}</p>
      );
    }
  }
  return (
    <article className="tf-tarefa">
      <div className="tf-corpo">
        <span className="tf-icone">{t.repete ? <Relogio tamanho={20} /> : <Sino tamanho={20} />}</span>
        <div>
          <h2>{t.titulo}</h2>
          <div className="tf-quando">
            <span>{capitular(t.quando)}</span>
            <span aria-hidden="true">·</span>
            <a className="tf-frente" href={`#/frentes/${encodeURIComponent(t.frente.id)}`}>
              <Inicial cor={t.frente.cor} letra={t.frente.inicial} tamanho={20} />
              <span>{t.frente.nome}</span>
            </a>
          </div>
          <div className="tf-ultima">{linha}</div>
          {extra}
          {erro && (
            <p className="tf-nota ruim" role="alert">
              {erro}
            </p>
          )}
        </div>
      </div>
      <button type="button" className="fr-btn sec" disabled={pausada || andamento || pedindo} onClick={aoRodar}>
        Rodar agora
      </button>
    </article>
  );
}
