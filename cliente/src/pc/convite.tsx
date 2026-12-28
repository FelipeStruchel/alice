/** O convite do Google Agenda na fila do PC: pendente (com choque e quando não sai), aprovado e recusado. */
import { useState } from "react";
import {
  type ApiAlice,
  ateQuando,
  choqueDoConvite,
  type DadosConvite,
  dadosConvite,
  folhinha,
  horarioDoEvento,
  jaEstavam,
  ondeAprovou,
  type Pedido,
  porQueNaoSaiu,
  quandoEvento,
  quemConvida,
} from "../nucleo";
import { Caixa, Ic, Origem, Selo } from "./pecas";
import { deixarRascunho } from "./TelaConversa";

type Fazer = (p: Pedido, acao: () => Promise<unknown>, feito: string) => Promise<void>;

/** O evento com a folhinha do calendário, o horário e o local. */
export function EventoConvite({ d, nota }: { d: DadosConvite; nota?: string }) {
  const f = folhinha(d);
  return (
    <div className="conv-evento">
      <div className="conv-folha" aria-hidden="true">
        <span className="sem">{f.semana}</span>
        <span className="dia">{f.dia}</span>
        <span className="mes">{f.mes}</span>
      </div>
      <div className="conv-info">
        <p className="conv-titulo">{d.titulo}</p>
        <p className="conv-quando">
          <span>
            <Ic n="clock" t={16} e="2" />
            {horarioDoEvento(d)}
          </span>
          {d.local && (
            <span>
              <Ic n="pin" t={16} e="2" />
              {d.local}
            </span>
          )}
        </p>
        {nota && <p className="conv-nota">{nota}</p>}
      </div>
    </div>
  );
}

function Convidados({ d }: { d: DadosConvite }) {
  return (
    <div>
      <p className="conv-rotulo">Vai convidar</p>
      <ul className="conv-pessoas">
        {d.pessoas.map((p) => (
          <li key={p.email}>
            <span className="conv-inicial" aria-hidden="true">
              {(p.nome || p.email).charAt(0).toUpperCase()}
            </span>
            <span>
              {p.nome && <strong>{p.nome} </strong>}
              <span className="conv-email">{p.email}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VerNaAgenda({ d }: { d: DadosConvite }) {
  // Só o link da própria agenda do Google, com segurança na conexão (o link vem do Google, mas é dado de fora).
  let ok = false;
  try {
    const u = new URL(d.link);
    ok = u.protocol === "https:" && (u.hostname === "google.com" || u.hostname.endsWith(".google.com"));
  } catch {}
  if (!ok) return null;
  return (
    <a className="link-forte fim" href={d.link} target="_blank" rel="noreferrer noopener">
      Ver na agenda <Ic n="externo" t={15} e="2" />
    </a>
  );
}

/** "Convite de **Revisão do Corsa** (sáb, 27/12, 09:00) para **Rogério**" */
function Linha({ d, quem, apagado }: { d: DadosConvite; quem: string; apagado?: boolean }) {
  return (
    <p className={`conv-linha${apagado ? " apagado" : ""}`}>
      Convite de <strong>{d.titulo}</strong> ({quandoEvento(d)}) para <strong>{quem}</strong>
    </p>
  );
}

const ate = (iso: string | null) => ateQuando(iso);

/** O cartão pendente: novo, com choque de horário ou quando o envio não saiu. */
export function PendenteConvite({
  p,
  api,
  fazer,
  recusar,
}: {
  p: Pedido;
  api: ApiAlice;
  fazer: Fazer;
  recusar: (p: Pedido) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const d = dadosConvite(p);
  if (!d) return null;
  const quem = quemConvida(d.pessoas);
  const motivo = porQueNaoSaiu(p);
  const choque = choqueDoConvite(d);
  const aprovar = async () => {
    setEnviando(true);
    await fazer(p, () => api.aprovar(p.id), `Convite para ${quem} enviado.`);
    setEnviando(false);
  };

  const botaoAprovar = (rotulo: string, sec = false) =>
    enviando ? (
      <button type="button" className="btn" disabled aria-busy="true">
        <span className="conv-girando" aria-hidden="true" />
        Enviando pelo Google…
      </button>
    ) : (
      <button type="button" className={sec ? "btn sec" : "btn"} onClick={aprovar}>
        {!sec && <Ic n="send" t={18} e="2" />}
        {rotulo}
      </button>
    );
  const botaoRecusar = (
    <button type="button" className="btn texto-perigo" onClick={() => recusar(p)} disabled={enviando}>
      Recusar
    </button>
  );

  if (motivo) {
    return (
      <>
        <Linha d={d} quem={quem} />
        {motivo === "evento_sumiu" ? (
          <>
            <Caixa tom="bad">
              <strong>O evento não está mais na sua agenda.</strong> Ele foi apagado depois do pedido, então não há o
              que enviar. Se ainda quiser marcar, peça de novo na conversa.
            </Caixa>
            <div className="acoes-pedido">
              <button
                type="button"
                className="btn"
                onClick={() => fazer(p, () => api.tirarDaFila(p.id), "Tirado da fila. Nada foi enviado.")}
              >
                Tirar da fila
              </button>
              {p.conversa_origem && (
                <a className="link-forte" href={`#/c/${encodeURIComponent(p.conversa_origem)}`}>
                  Abrir a conversa{p.conversa_origem_titulo ? ` “${p.conversa_origem_titulo}”` : ""}
                </a>
              )}
            </div>
          </>
        ) : motivo === "precisa_conectar_de_novo" ? (
          <>
            <Caixa tom="warn">
              <strong>O Google não aceita mais o acesso da Alice à sua agenda.</strong> Isso acontece quando você tira a
              permissão na sua conta Google ou troca a senha. Conecte de novo e volte aqui: o convite continua
              esperando, nada foi enviado.
            </Caixa>
            <div className="acoes-pedido">
              <a className="btn" href={`#/conectores/${encodeURIComponent(d.conector)}`}>
                Conectar a agenda de novo
              </a>
              {botaoRecusar}
            </div>
          </>
        ) : (
          <>
            <Caixa tom="bad" icone="semrede">
              <strong>Não saiu.</strong>{" "}
              {motivo === "sem_conexao"
                ? "O PC não conseguiu falar com o Google (parece sem internet). "
                : `${p.falha} `}
              Nada foi enviado. O pedido continua valendo até {ate(p.vence_em)}: tente de novo quando a conexão voltar.
            </Caixa>
            <div className="acoes-pedido">
              {botaoAprovar("Tentar de novo")}
              {botaoRecusar}
            </div>
          </>
        )}
      </>
    );
  }

  const pedirOutroHorario = () => {
    const c = d.choque[0];
    deixarRascunho(
      `Procura outro horário para “${d.titulo}”${c ? `, sem chocar com “${c.titulo}”` : ""}, e me manda o convite de novo.`,
    );
    window.location.hash = p.conversa_origem ? `#/c/${encodeURIComponent(p.conversa_origem)}` : "#/";
  };

  return (
    <>
      <Origem icone="chat">
        {p.conversa_origem_titulo
          ? `Você pediu na conversa “${p.conversa_origem_titulo}”.`
          : "Você pediu numa conversa com a Alice."}
      </Origem>
      <EventoConvite d={d} nota="Já está na sua agenda, só para você." />
      {choque && (
        <Caixa tom="warn">
          <strong>No mesmo horário você tem {choque}.</strong> Os convidados não veem a sua agenda: só você sabe do
          choque. Dá para enviar assim mesmo, ou pedir à Alice outro horário na conversa.
        </Caixa>
      )}
      <Convidados d={d} />
      <p className="conv-oque">
        <Ic n="send" t={18} e="2" />
        <span>
          {d.pessoas.length === 1
            ? `Ao aprovar, o Google manda o convite por e-mail para ${quem}, em seu nome, e o horário entra na agenda.`
            : `Ao aprovar, o Google manda o convite por e-mail para as ${d.pessoas.length} pessoas, em seu nome.`}
        </span>
      </p>
      <p className="conv-prazo">
        <Ic n="clock" t={16} e="2" />
        {`Espera o seu sim até ${ate(p.vence_em)}. Depois disso vence e nada é enviado.`}
      </p>
      <div className="acoes-pedido">
        {botaoAprovar("Aprovar e enviar convite")}
        {choque && (
          <button type="button" className="btn sec" onClick={pedirOutroHorario} disabled={enviando}>
            Pedir outro horário
          </button>
        )}
        {botaoRecusar}
        <VerNaAgenda d={d} />
      </div>
    </>
  );
}

/** Aprovadas e Recusadas: o que saiu, para quem, e o que não saiu. */
export function HistoricoConvite({ p }: { p: Pedido }) {
  const d = dadosConvite(p);
  if (!d) return null;
  if (p.estado === "feita") {
    const para = d.enviados?.length ? quemConvida(d.pessoas, d.enviados) : quemConvida(d.pessoas);
    const ja = jaEstavam(d);
    return (
      <>
        <Linha d={d} quem={quemConvida(d.pessoas)} />
        {ja && (
          <p className="nota-pedido">
            {d.enviados?.length
              ? `${ja}, então o Google mandou o e-mail só para ${para}.`
              : `${ja}: ninguém recebeu outro e-mail.`}
          </p>
        )}
        <div className="meta-linha">
          <Selo tom="ok" icone="send">
            Convite enviado
          </Selo>
          <span>{p.aprovado_onde ? ondeAprovou(p).replace("Aprovada", "Aprovado") : (p.nota ?? "")}</span>
          <VerNaAgenda d={d} />
        </div>
      </>
    );
  }
  return (
    <>
      <Linha d={d} quem={quemConvida(d.pessoas)} apagado />
      {p.motivo && (
        <p className="nota-pedido tinta">
          <span className="rotulo">Seu motivo:</span> {p.motivo}
        </p>
      )}
      <p className="nota-pedido">
        {p.estado === "vencida"
          ? "Ficou 24 horas sem resposta e venceu. Ninguém recebeu nada e o evento continua só seu. Para convidar, peça de novo na conversa."
          : p.estado === "cancelada"
            ? (p.nota ?? "O evento foi apagado da sua agenda antes do seu sim, então não havia o que enviar.")
            : "Ninguém recebeu nada. O evento continua só na sua agenda."}
      </p>
      {p.estado === "vencida" && p.conversa_origem && (
        <div className="acoes-pedido">
          <a className="link-forte" href={`#/c/${encodeURIComponent(p.conversa_origem)}`}>
            Abrir a conversa{p.conversa_origem_titulo ? ` “${p.conversa_origem_titulo}”` : ""}
          </a>
        </div>
      )}
    </>
  );
}
