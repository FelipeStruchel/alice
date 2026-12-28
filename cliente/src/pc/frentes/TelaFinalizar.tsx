/** Finalizar uma frente (#/frentes/<id>/finalizar): revisar o relatório final e decidir o que sobra. */
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { ApiAlice, Finalizacao, Frente } from "../../nucleo";
import { useEstiloLembretes } from "../lembretes/comum";
import { Ic } from "../pecas";
import {
  Caminho,
  IconeArquivar,
  IconeCadeado,
  IconeConversa,
  IconeMemoria,
  IconePausa,
  IconeReabrir,
  IconeRelogio,
  InicialRv,
  Marcado,
  useEstiloRevisar,
} from "./revisar-comum";

type Props = { api: ApiAlice; anunciar: (t: string) => void; id: string };
type Texto = { aconteceu: string; lembrar: string; aberto: string };

const CAMPOS: { chave: keyof Texto; rotulo: string }[] = [
  { chave: "aconteceu", rotulo: "O que aconteceu:" },
  { chave: "lembrar", rotulo: "O que vale lembrar:" },
  { chave: "aberto", rotulo: "O que ficou em aberto:" },
];

const daFrente = (id: string) => `#/frentes/${encodeURIComponent(id)}`;

export function TelaFinalizar({ api, anunciar, id }: Props) {
  useEstiloRevisar();
  useEstiloLembretes();
  const uid = useId();
  const [dados, setDados] = useState<Finalizacao | null>(null);
  const [ativas, setAtivas] = useState<Frente[]>([]);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [texto, setTexto] = useState<Texto>({ aconteceu: "", lembrar: "", aberto: "" });
  const [editando, setEditando] = useState(false);
  const [destinos, setDestinos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const tarefasRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let vivo = true;
    api.finalizacao(id).then(
      (f) => {
        if (!vivo) return;
        setDados(f);
        const c = f.relatorio_final?.conteudo;
        setTexto({ aconteceu: c?.aconteceu ?? "", lembrar: c?.lembrar ?? "", aberto: c?.aberto ?? "" });
        // Sem relatório da Alice: os campos já abrem para escrever.
        setEditando(!f.relatorio_final);
      },
      (e: Error) => vivo && setErroCarga(e.message),
    );
    api.frentes().then(
      (l) => vivo && setAtivas(l.frentes.filter((f) => f.status === "ativa" && f.id !== id)),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [api, id]);

  if (!dados) {
    return (
      <div className="pagina">
        <div className="rv-miolo">
          <Caminho atual="Finalizar" />
          {erroCarga && (
            <p className="msg-form ruim rv-aviso" role="alert">
              {`Não consegui abrir a frente: ${erroCarga}`}
            </p>
          )}
        </div>
      </div>
    );
  }

  const { frente, tarefas, chats, segredos, lembretes = 0 } = dados;
  const faltam = tarefas.filter((t) => !destinos[t.id]);

  async function terminarEdicao() {
    setEditando(false);
    try {
      await api.guardarRelatorioFinal(id, texto);
    } catch {
      /* o finalizar guarda de novo; aqui é só para não perder a edição */
    }
  }

  async function finalizar() {
    if (faltam.length) {
      setErro("Escolha o que fazer com cada tarefa agendada antes de finalizar.");
      tarefasRef.current?.querySelector<HTMLInputElement>(`input[name="${uid}-${faltam[0].id}"]`)?.focus();
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      await api.finalizar(id, texto, destinos);
      anunciar(`Frente ${frente.nome} finalizada.`);
      location.hash = daFrente(id);
    } catch (e) {
      setErro((e as Error).message);
      setOcupado(false);
    }
  }

  async function pausar() {
    setOcupado(true);
    setErro(null);
    try {
      await api.mudarSituacao(id, "pausada");
      anunciar(`Frente ${frente.nome} pausada.`);
      location.hash = daFrente(id);
    } catch (e) {
      setErro((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <div className="pagina">
      <div className="rv-miolo">
        <Caminho atual="Finalizar" meio={{ nome: frente.nome, href: daFrente(id) }} />
        <div className="rv-cab-frente">
          <InicialRv cor={frente.cor} letra={frente.inicial} tamanho={56} />
          <h1 className="rv-titulo">{`Finalizar ${frente.nome}`}</h1>
        </div>
        <p className="rv-lide">
          A Alice escreveu o relatório final a partir dos relatórios e dos chats desta frente. Revise antes de fechar: é
          ele que fica de resumo.
        </p>

        <section className="rv-cartao rv-relatorio" aria-labelledby={`${uid}-rf`}>
          <div className="rv-relatorio-cab">
            <h2 id={`${uid}-rf`}>Relatório final</h2>
            <button
              type="button"
              className="rv-link"
              aria-expanded={editando}
              onClick={() => (editando ? terminarEdicao() : setEditando(true))}
            >
              {editando ? "Pronto" : "Editar"}
            </button>
          </div>
          {editando
            ? CAMPOS.map(({ chave, rotulo }) => (
                <div key={chave} className="rv-relatorio-campo">
                  <label className="rv-rotulo" htmlFor={`${uid}-${chave}`}>
                    {rotulo.replace(/:$/, "")}
                  </label>
                  <textarea
                    id={`${uid}-${chave}`}
                    className="rv-entrada rv-area"
                    rows={3}
                    value={texto[chave]}
                    onChange={(e) => setTexto((t) => ({ ...t, [chave]: e.target.value }))}
                  />
                </div>
              ))
            : CAMPOS.map(({ chave, rotulo }) => (
                <p key={chave} className={chave === "aberto" ? "rv-rf rv-rf-aberto" : "rv-rf"}>
                  <strong>{rotulo}</strong> <Marcado texto={texto[chave]} />
                </p>
              ))}
        </section>

        {tarefas.length > 0 && (
          <section className="rv-secao-tarefas" ref={tarefasRef}>
            {tarefas.map((t, i) => (
              <div key={t.id} role="note" className="rv-nota-tarefa">
                <span className="rv-nota-icone">
                  <IconeRelogio />
                </span>
                <div>
                  <strong>
                    {tarefas.length === 1
                      ? "Uma tarefa agendada ainda está de pé:"
                      : `Tarefa agendada ainda de pé (${i + 1} de ${tarefas.length}):`}
                  </strong>
                  {` “${t.titulo}”, ${t.quando}. O que fazer com ela?`}
                  <div className="rv-opcoes" role="radiogroup" aria-label={`O que fazer com “${t.titulo}”`}>
                    {ativas.map((f) => (
                      <label key={f.id} className="rv-opcao">
                        <input
                          type="radio"
                          name={`${uid}-${t.id}`}
                          checked={destinos[t.id] === f.id}
                          onChange={() => setDestinos((d) => ({ ...d, [t.id]: f.id }))}
                        />
                        {`Mover para a frente ${f.nome}`}
                      </label>
                    ))}
                    <label className="rv-opcao">
                      <input
                        type="radio"
                        name={`${uid}-${t.id}`}
                        checked={destinos[t.id] === "cancelar"}
                        onChange={() => setDestinos((d) => ({ ...d, [t.id]: "cancelar" }))}
                      />
                      Cancelar a tarefa
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}

        {lembretes > 0 && (
          <p className="lb-finalizar" role="note">
            <Ic n="bell" t={20} e="1.9" />
            <span>
              <strong>
                {lembretes === 1
                  ? "O lembrete desta frente continua em Avisos,"
                  : `Os ${lembretes} lembretes desta frente continuam em Avisos,`}
              </strong>
              {" sem frente. As tarefas agendadas param."}
            </span>
          </p>
        )}

        <section className="rv-secao rv-secao-ao">
          <div className="rv-cab-secao">
            <h2>Ao finalizar</h2>
            <span className="rv-empurra" />
          </div>
          <ul className="rv-consequencias">
            <li>
              <span className="rv-nevoa">
                <IconePausa />
              </span>
              <span>Ela não recebe demandas novas, e as tarefas agendadas dela param.</span>
            </li>
            {chats > 0 && (
              <li>
                <span className="rv-nevoa">
                  <IconeConversa />
                </span>
                <span>
                  {chats === 1
                    ? "O chat ligado continua normal. Só deixa de alimentar esta frente."
                    : `Os ${chats} chats ligados continuam normais. Só deixam de alimentar esta frente.`}
                </span>
              </li>
            )}
            {segredos.length > 0 && (
              <li>
                <span className="rv-nevoa">
                  <IconeCadeado />
                </span>
                <span>
                  {segredos.length === 1 ? "A liberação do segredo " : "A liberação dos segredos "}
                  {segredos.map((s, i) => (
                    <Fragment key={s}>
                      {i > 0 && (i === segredos.length - 1 ? " e " : ", ")}
                      <strong>{s}</strong>
                    </Fragment>
                  ))}
                  {segredos.length === 1
                    ? " para esta frente é revogada. O segredo continua no cofre."
                    : " para esta frente é revogada. Os segredos continuam no cofre."}
                </span>
              </li>
            )}
            <li>
              <span className="rv-nevoa">
                <IconeMemoria />
              </span>
              <span>
                {`Nada é apagado nem escondido da memória. Nas buscas, ela pode vir um pouco depois das frentes ativas, num ajuste que medimos antes de ligar; quando você cita ${frente.nome}, ela volta ao peso normal.`}
              </span>
            </li>
            <li>
              <span className="rv-nevoa">
                <IconeReabrir />
              </span>
              <span>Você pode reabrir quando quiser, e tudo volta como estava.</span>
            </li>
          </ul>
        </section>

        <div className="rv-acoes rv-acoes-finalizar">
          <button type="button" className="rv-btn" disabled={ocupado} onClick={finalizar}>
            <IconeArquivar />
            Finalizar com este relatório
          </button>
          {frente.status === "ativa" && (
            <button type="button" className="rv-btn rv-btn-sec" disabled={ocupado} onClick={pausar}>
              <IconePausa espessura="1.8" />
              Pausar em vez disso
            </button>
          )}
          <a className="rv-btn rv-btn-link" href={daFrente(id)}>
            Voltar
          </a>
        </div>
        {erro && (
          <p className="msg-form ruim rv-aviso" role="alert">
            {erro}
          </p>
        )}
      </div>
    </div>
  );
}
