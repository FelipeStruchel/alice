import { useEffect, useState } from "react";
import type { ApiAlice, CorFrente, Frente, ListaFrentes, SugestaoFrente } from "../../nucleo";
import {
  Brilho,
  CabSecao,
  Documento,
  Inicial,
  Mais,
  Marcado,
  mensagem,
  Pausa,
  Progresso,
  plural,
  quando,
  Relogio,
  SeloStatus,
  Sino,
  useEstiloFrentes,
} from "./comum";

type Props = { api: ApiAlice; anunciar: (t: string) => void };

/** Quantas finalizadas aparecem antes de "Ver todas". */
const FINALIZADAS_VISIVEIS = 5;

/** A lista de frentes (#/frentes): sugestão da Alice, ativas, pausadas e finalizadas. */
export function TelaFrentes({ api, anunciar }: Props) {
  useEstiloFrentes();
  const [lista, setLista] = useState<ListaFrentes | { erro: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);

  useEffect(() => {
    api.frentes().then(setLista, (e) => setLista({ erro: mensagem(e) }));
  }, [api]);

  async function adiar(s: SugestaoFrente) {
    try {
      await api.adiarSugestao(s.id);
      setAviso(null);
      setLista((l) => (l && "frentes" in l ? { ...l, sugestoes: l.sugestoes.filter((x) => x.id !== s.id) } : l));
      anunciar("Sugestão adiada. A Alice pode sugerir de novo mais tarde.");
    } catch (e) {
      setAviso(`Não consegui adiar: ${mensagem(e)}`);
    }
  }

  const frentes = lista && "frentes" in lista ? lista.frentes : [];
  const ativas = frentes.filter((f) => f.status === "ativa");
  const pausadas = frentes.filter((f) => f.status === "pausada");
  const finalizadas = frentes.filter((f) => f.status === "finalizada");

  return (
    <div className="pagina">
      <div className="fr-miolo">
        <div className="fr-cab">
          <div className="fr-cab-texto">
            <h1>Frentes</h1>
            <p className="fr-lide">
              Cada frente junta as conversas, os pedidos e as tarefas de um tema. Deixe uma demanda numa frente e volte
              depois para ler o relatório.
            </p>
          </div>
          <a className="fr-btn sec" href="#/frentes/nova">
            <Mais />
            Nova frente
          </a>
        </div>
        {lista && "erro" in lista && <p className="msg-form ruim fr-msg">{`Não consegui abrir: ${lista.erro}`}</p>}
        {aviso && (
          <p className="msg-form ruim fr-msg" role="status">
            {aviso}
          </p>
        )}
        {lista &&
          "frentes" in lista &&
          lista.sugestoes.map((s) => <Sugestao key={s.id} s={s} cor={corLivre(lista)} aoAdiar={() => adiar(s)} />)}
        {lista && "frentes" in lista && (
          <>
            <section className="fr-secao">
              <CabSecao titulo="Ativas" n={ativas.length} />
              {ativas.length ? (
                <div className="fr-grade">
                  {ativas.map((f) => (
                    <Cartao key={f.id} f={f} />
                  ))}
                </div>
              ) : (
                <p className="fr-vazio">Nenhuma frente ativa. Crie uma em Nova frente.</p>
              )}
            </section>
            {pausadas.length > 0 && (
              <section className="fr-secao">
                <CabSecao titulo="Pausadas" n={pausadas.length} />
                <div className="fr-grade">
                  {pausadas.map((f) => (
                    <Cartao key={f.id} f={f} />
                  ))}
                </div>
              </section>
            )}
            {finalizadas.length > 0 && (
              <section className="fr-secao">
                <CabSecao titulo="Finalizadas" n={finalizadas.length}>
                  {!todas && (
                    <button className="fr-link-texto" type="button" onClick={() => setTodas(true)}>
                      Ver todas
                    </button>
                  )}
                </CabSecao>
                <ul className="fr-finalizadas">
                  {(todas ? finalizadas : finalizadas.slice(0, FINALIZADAS_VISIVEIS)).map((f) => (
                    <Finalizada key={f.id} f={f} />
                  ))}
                </ul>
                <p className="fr-nota-final">
                  Nada de uma frente finalizada é apagado nem escondido. Nas buscas, ela pode vir um pouco depois das
                  ativas, num ajuste que medimos antes de ligar; quando você cita a frente, ela volta ao peso normal.
                  Você pode reabrir quando quiser.
                </p>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** A cor da sugestão: a primeira que nenhuma frente ativa usa (no design, Carro sai azul). */
function corLivre(l: ListaFrentes): CorFrente {
  const usadas = new Set(l.frentes.filter((f) => f.status === "ativa").map((f) => f.cor));
  const todas: CorFrente[] = l.cores?.length ? l.cores : ["laranja", "verde", "indigo", "azul", "rosa"];
  return todas.find((c) => !usadas.has(c)) ?? todas[0];
}

function Sugestao({ s, cor, aoAdiar }: { s: SugestaoFrente; cor: CorFrente; aoAdiar: () => void }) {
  return (
    <div role="note" className="fr-sugestao">
      <Inicial cor={cor} letra={s.nome.charAt(0).toUpperCase()} tamanho={40} />
      <div className="fr-sugestao-texto">
        <div className="fr-sugestao-titulo">
          <strong>{`${s.titulo.replace(/[?.!]+$/, "")}?`}</strong>
          <span className="fr-selo fr-selo-alice">
            <Brilho />
            Sugestão da Alice
          </span>
        </div>
        <p>{s.motivo}</p>
      </div>
      <div className="fr-sugestao-acoes">
        <a className="fr-btn" href={`#/frentes/sugestoes/${encodeURIComponent(s.id)}`}>
          Revisar a sugestão
        </a>
        <button className="fr-btn texto" type="button" onClick={aoAdiar}>
          Agora não
        </button>
      </div>
    </div>
  );
}

function Cartao({ f }: { f: Frente }) {
  const c = f.contagens;
  const href = `#/frentes/${encodeURIComponent(f.id)}`;
  const pausada = f.status === "pausada";
  const chats = c.chats ? plural(c.chats, "chat ligado", "chats ligados") : "nenhum chat ligado";
  const quandoMudou =
    pausada && f.pausada_em ? `Pausada ${quando(f.pausada_em)}` : `Atualizado ${quando(f.atualizada_em)}`;
  return (
    <article className="fr-cartao">
      <div className="fr-cartao-cab">
        <Inicial cor={f.cor} letra={f.inicial} tamanho={40} cinza={f.status !== "ativa"} />
        <h3>
          <a href={href}>{f.nome}</a>
        </h3>
        <span className="fr-selos">
          {!pausada && c.relatorios_novos > 0 && !c.relatorio_pronto && (
            <span className="fr-selo fr-selo-novo">
              {plural(c.relatorios_novos, "relatório novo", "relatórios novos")}
            </span>
          )}
          <SeloStatus status={f.status} />
        </span>
      </div>
      {f.resumo && (
        <p className="fr-cartao-resumo">
          <Marcado texto={f.resumo} />
        </p>
      )}
      <div className="fr-contadores">
        {pausada ? (
          <span>
            <Pausa />
            Não recebe demandas nem roda tarefas
          </span>
        ) : (
          <>
            {c.demandas > 0 ? (
              <span>
                <Progresso />
                {plural(c.demandas, "demanda", "demandas")}
              </span>
            ) : c.relatorio_pronto ? (
              <span>
                <Documento />
                Relatório pronto
              </span>
            ) : (
              <span>
                <Progresso />
                Nenhuma demanda
              </span>
            )}
            {c.esperam_voce > 0 && !c.relatorio_pronto && (
              <span className="forte">
                <Sino />
                {c.esperam_voce === 1 ? "1 espera você" : `${c.esperam_voce} esperam você`}
              </span>
            )}
            {c.tarefas > 0 && (
              <span>
                <Relogio />
                {plural(c.tarefas, "tarefa agendada", "tarefas agendadas")}
              </span>
            )}
          </>
        )}
      </div>
      <div className="fr-cartao-pe">
        <span>{`${quandoMudou} · ${chats}`}</span>
        <a className="fr-link fr-link-pequeno" href={href}>
          Abrir
        </a>
      </div>
    </article>
  );
}

function Finalizada({ f }: { f: Frente }) {
  return (
    <li>
      <Inicial cor={f.cor} letra={f.inicial} tamanho={32} cinza />
      <div className="fr-finalizada-texto">
        <a href={`#/frentes/${encodeURIComponent(f.id)}`}>{f.nome}</a>
        {f.resumo && (
          <p>
            <Marcado texto={f.resumo} />
          </p>
        )}
      </div>
      <span className="fr-quando">{f.finalizada_em ? `Finalizada ${quando(f.finalizada_em)}` : "Finalizada"}</span>
      {f.relatorio_final_id && (
        <a
          className="fr-link fr-link-pequeno"
          href={`#/frentes/relatorios/${encodeURIComponent(f.relatorio_final_id)}`}
        >
          Relatório final
        </a>
      )}
    </li>
  );
}
