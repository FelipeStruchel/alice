/**
 * Uma ação de ferramenta em Aprovações: o que ela quer mudar, "Não perguntar mais", editar antes de aprovar, e o que
 * aconteceu depois (andamento, desfazer, tentar de novo). O sim vai com a marca do que a tela mostrou: se o evento
 * mudar nesse meio tempo, o núcleo recusa e o pedido volta com o que mudou.
 */
import { useEffect, useMemo, useState } from "react";
import { camposDoSim } from "../../comum/useMexer";
import {
  type ApiAlice,
  camposVisiveis,
  capitalizar,
  dadosFerramenta,
  horaSemZero,
  impedimento,
  lerCampo,
  mostrarCampo,
  type Pedido,
  propostaDela,
  quemAprovou,
  type TelaDoPedido,
  telaDoPedido,
} from "../../nucleo";
import { PedidoDoMexer } from "../mexer/Pedido";
import { useEstiloMexer } from "../mexer/pecas";
import { Ic, Selo } from "../pecas";
import type { Acoes } from "../TelaAprovacoes";
import { ligarDeNovo } from "./DeFora";
import { erroDe, Nota, Resumo } from "./pecas";

type Props = {
  p: Pedido;
  api: ApiAlice;
  acoes: Acoes;
  aoEditar: (editando: boolean) => void;
  aoNascer?: (p: Pedido) => void;
  aoDesfazerRegra?: () => void;
};

export function PedidoFerramenta(props: Props) {
  const { p } = props;
  if (p.estado === "pendente") return <Pendente {...props} />;
  if (p.dados?.regra && props.aoDesfazerRegra && p.aba !== "aprovadas") return <Nasceu {...props} />;
  return <Resolvida {...props} />;
}

function DeOnde({ p }: { p: Pedido }) {
  const d = dadosFerramenta(p);
  if (d?.tarefa)
    return (
      <p className="fe-origem">
        <Ic n="clock" t={16} e="2" />
        <span>
          Quem pediu foi a tarefa agendada <strong>{d.tarefa}</strong>.
        </span>
      </p>
    );
  if (!p.conversa_origem || !p.conversa_origem_titulo) return null;
  const pediu = p.pediu ? `: “${p.pediu}”` : "";
  return (
    <p className="fe-origem">
      <Ic n="chat" t={16} e="2" />
      <span>
        Você pediu na conversa <a href={`#/c/${encodeURIComponent(p.conversa_origem)}`}>{p.conversa_origem_titulo}</a>
        {`${pediu}${d?.celular ? ", pelo celular" : ""}.`}
      </span>
    </p>
  );
}

function Pendente(props: Props) {
  const { p, api, acoes, aoEditar } = props;
  const d = dadosFerramenta(p) ?? {};
  const [editando, setEditando] = useState(false);
  const [livre, setLivre] = useState(false);
  const [mandando, setMandando] = useState(false);
  const preso = impedimento(p);

  const editar = (e: boolean) => {
    setEditando(e);
    aoEditar(e);
  };
  const aprovar = async (campos?: Record<string, string>, naoPerguntar = livre) => {
    setMandando(true);
    editar(false);
    await acoes.fazer(
      p,
      async () => {
        const r = await api.aprovar(p.id, { campos, nao_perguntar: naoPerguntar, visto: d.marca ?? "" });
        if (r.dados?.regra) props.aoNascer?.({ ...r, aba: "pendentes" });
        return r;
      },
      (r) =>
        r.estado === "falhou"
          ? `Não deu certo: ${r.falha ?? ""}. Está em Aprovadas, com o motivo.`
          : r.estado === "aprovada"
            ? "Aprovado. Fazendo agora."
            : "Feito.",
    );
    setMandando(false);
  };
  const recusar = (
    <button type="button" className="fe-btn perigo" onClick={() => acoes.recusar(p)}>
      Recusar
    </button>
  );

  const tela = telaDoPedido(p);
  if (tela && !preso)
    return (
      <>
        {d.mudou && (
          <Nota>
            <Resumo texto={d.mudou} />
          </Nota>
        )}
        <DeOnde p={p} />
        <NoPc
          key={d.marca}
          p={p}
          t={tela}
          ocupado={mandando}
          recusar={() => acoes.recusar(p)}
          aprovar={(campos, nao) => aprovar(campos, nao)}
        />
      </>
    );
  if (editando)
    return (
      <>
        <DeOnde p={p} />
        <Edicao p={p} api={api} aoAprovar={aprovar} aoDescartar={() => editar(false)} />
      </>
    );
  if (d.mudou && !preso)
    return (
      <>
        <Nota>
          <Resumo texto={d.mudou} />
        </Nota>
        <p className="fe-resumo">
          <Resumo texto={d.resumo ?? p.texto} />
        </p>
        <div className="fe-acoes">
          <button type="button" className="fe-btn" onClick={() => acoes.recusar(p)}>
            Recusar
          </button>
          <button type="button" className="fe-btn sec" disabled={mandando} onClick={() => aprovar()}>
            {d.sim ?? "Aprovar"}
          </button>
        </div>
      </>
    );
  return (
    <>
      <DeOnde p={p} />
      <p className="fe-resumo">
        <Resumo texto={d.resumo ?? p.texto} />
      </p>
      {preso && (
        <Nota
          acoes={
            preso.href ? (
              <a className="fe-btn" href={preso.href}>
                {preso.botao}
              </a>
            ) : (
              preso.botao && (
                <button
                  type="button"
                  className="fe-btn"
                  onClick={async () => {
                    await ligarDeNovo(api, d.conector ?? "", acoes.anunciar);
                    await acoes.recarregar();
                  }}
                >
                  {preso.botao}
                </button>
              )
            )
          }
        >
          <strong>{preso.titulo}</strong> {preso.texto}
        </Nota>
      )}
      {d.aviso && !preso && <Nota>{d.aviso}</Nota>}
      {d.liberar && !preso && (
        <label className="fe-marcar">
          <input type="checkbox" checked={livre} onChange={(e) => setLivre(e.target.checked)} />
          <span>
            {`Não perguntar mais para ${d.liberar}`}
            <small>Você muda de ideia em Conectores, em O que ela faz sem perguntar.</small>
          </span>
        </label>
      )}
      <div className="fe-acoes">
        <button type="button" className="fe-btn" disabled={!!preso || mandando} onClick={() => aprovar()}>
          {d.sim ?? "Aprovar"}
        </button>
        {!preso && camposVisiveis(d.campos).length > 0 && (
          <button type="button" className="fe-btn sec" onClick={() => editar(true)}>
            Editar
          </button>
        )}
        {recusar}
      </div>
    </>
  );
}

/** O mesmo miolo do cartão da conversa, com o plano, a mudança ou o comando. */
function NoPc({
  p,
  t,
  ocupado,
  recusar,
  aprovar,
}: {
  p: Pedido;
  t: TelaDoPedido;
  ocupado: boolean;
  recusar: () => void;
  aprovar: (campos: Record<string, string> | undefined, naoPerguntar: boolean) => void;
}) {
  useEstiloMexer();
  return (
    <PedidoDoMexer
      p={p}
      t={t}
      solto
      acoes={{ ocupado, recusar, aprovar: (o) => aprovar(camposDoSim(o), !!o?.nao_perguntar) }}
    />
  );
}

/** Editar antes de aprovar, no próprio cartão. Só vai o que ele mudou; quem confere é o núcleo. */
function Edicao({
  p,
  api,
  aoAprovar,
  aoDescartar,
}: {
  p: Pedido;
  api: ApiAlice;
  aoAprovar: (campos: Record<string, string>) => void;
  aoDescartar: () => void;
}) {
  const campos = useMemo(() => camposVisiveis(dadosFerramenta(p)?.campos), [p]);
  const [digitado, setDigitado] = useState<Record<string, string>>(() =>
    Object.fromEntries(campos.map((c) => [c.chave, mostrarCampo(c, true)])),
  );
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");
  const lidos = Object.fromEntries(
    campos.map((c) => {
      const t = digitado[c.chave] ?? "";
      return [c.chave, t === mostrarCampo(c, true) ? c.valor : lerCampo(c, t)];
    }),
  );
  const ruins = campos.filter((c) => lidos[c.chave] === null).map((c) => c.chave);
  const mudados = campos.filter((c) => lidos[c.chave] !== null && lidos[c.chave] !== c.valor).map((c) => c.chave);
  const novos = Object.fromEntries(mudados.map((k) => [k, lidos[k] as string]));
  const chave = JSON.stringify(novos);

  // como fica com o que ele está digitando: o núcleo diz se bate com outra coisa ou se não serve
  useEffect(() => {
    const m = JSON.parse(chave) as Record<string, string>;
    setErro("");
    setAviso("");
    if (!Object.keys(m).length) return;
    let vivo = true;
    const t = setTimeout(
      () =>
        api.previaDaAcao(p.id, m).then(
          (r) => vivo && setAviso(r.aviso),
          (e) => vivo && setErro(erroDe(e)),
        ),
      350,
    );
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [api, p.id, chave]);

  const dela = propostaDela(campos, mudados);
  return (
    <>
      <p className="fe-editando">
        <Ic n="pen" t={16} e="2" />
        Você está editando
      </p>
      <div className="fe-grade">
        {campos.map((c) => (
          <label key={c.chave} className="fe-campo">
            <span>{c.rotulo}</span>
            <input
              value={digitado[c.chave] ?? ""}
              className={mudados.includes(c.chave) ? "mudou" : undefined}
              aria-invalid={ruins.includes(c.chave) || undefined}
              autoComplete="off"
              onChange={(e) => setDigitado({ ...digitado, [c.chave]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {dela && (
        <p className="fe-nota">
          {`A Alice tinha proposto ${dela.texto}`}
          <strong>{dela.valor}</strong>.
        </p>
      )}
      {ruins.length > 0 && (
        <p className="fe-nota">
          {`Não entendi ${ruins.length === 1 ? "este campo" : "estes campos"}: ${campos
            .filter((c) => ruins.includes(c.chave))
            .map((c) => c.rotulo)
            .join(" e ")}. Escreva como 5/1 ou 10:30.`}
        </p>
      )}
      {(erro || aviso) && <Nota>{erro ? `${capitalizar(erro)}.` : aviso}</Nota>}
      <div className="fe-acoes">
        <button type="button" className="fe-btn" disabled={ruins.length > 0 || !!erro} onClick={() => aoAprovar(novos)}>
          Aprovar a sua versão
        </button>
        <button type="button" className="fe-btn sec" onClick={aoDescartar}>
          Descartar a edição
        </button>
      </div>
    </>
  );
}

/** Logo depois de aprovar com "Não perguntar mais" marcado. */
function Nasceu({ p, api, acoes, aoDesfazerRegra }: Props) {
  const d = dadosFerramenta(p) ?? {};
  return (
    <>
      <p className="fe-resumo">
        <Resumo texto={d.feito ?? d.resumo ?? p.texto} />
      </p>
      <Nota
        tom="ok"
        acoes={
          <button
            type="button"
            className="fe-link"
            onClick={async () => {
              try {
                await api.tirarRegra(d.regra?.id ?? "");
                acoes.anunciar("Permissão desfeita. Da próxima vez, ela pergunta.");
                aoDesfazerRegra?.();
              } catch (e) {
                acoes.anunciar(`Não consegui desfazer: ${erroDe(e)}`);
              }
            }}
          >
            Desfazer esta permissão
          </button>
        }
      >
        {d.regra?.agora}
      </Nota>
    </>
  );
}

function Resolvida({ p, api, acoes }: Props) {
  const d = dadosFerramenta(p) ?? {};
  const a = p.acao;
  const desfazer = a?.pode_desfazer && (
    <button type="button" className="fe-link" onClick={() => acoes.fazer(p, () => api.desfazerAcao(a.id), "Desfeito.")}>
      Desfazer
    </button>
  );

  if (p.estado === "aprovada") {
    const g = a?.progresso;
    const parte = g?.de ? Math.round(((g.feitos ?? 0) / g.de) * 100) : null;
    return (
      <>
        <p className="fe-resumo">
          <Resumo texto={g?.texto ?? (g?.de ? `Fazendo ${g.feitos ?? 0} de ${g.de}.` : (d.curto ?? p.texto))} />
        </p>
        {parte !== null && (
          <span
            className="fe-barra"
            role="progressbar"
            aria-valuenow={parte}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Andamento"
          >
            <span style={{ width: `${parte}%` }} />
          </span>
        )}
        <div className="fe-acoes">
          {a && parte !== null ? (
            <>
              <button
                type="button"
                className="fe-btn sec"
                onClick={() => acoes.fazer(p, () => api.pararAcao(a.id), "Parando.")}
              >
                Parar
              </button>
              <p className="fe-nota">Parar deixa no lugar o que já foi feito.</p>
            </>
          ) : (
            <>
              <Selo tom="blue">Fazendo</Selo>
              <p className="fe-nota">{quemAprovou(p)}</p>
            </>
          )}
        </div>
      </>
    );
  }
  if (p.estado === "falhou") {
    const vale = p.expira_em && new Date(p.expira_em).getTime() > Date.now();
    const oQue = a?.texto.startsWith("Tentou ") ? `Não consegui ${a.texto.slice(7)}. ` : "";
    return (
      <Nota
        tom="bad"
        acoes={
          <>
            <button
              type="button"
              className="fe-btn"
              onClick={() =>
                acoes.fazer(
                  p,
                  () => api.tentarEnvio(p.id),
                  (r) => (r.estado === "falhou" ? `Ainda não deu: ${r.falha ?? ""}` : "Feito."),
                )
              }
            >
              Tentar de novo
            </button>
            <button
              type="button"
              className="fe-btn sec"
              onClick={() => acoes.fazer(p, () => api.cancelarEnvio(p.id), "Cancelado.")}
            >
              Cancelar
            </button>
          </>
        }
      >
        <strong>{`${capitalizar((p.falha ?? "não deu certo").replace(/\.$/, ""))}.`}</strong>{" "}
        {`${oQue}${vale && p.expira_em ? `A sua aprovação ainda vale até ${horaSemZero(p.expira_em)}.` : "A sua aprovação venceu: ao tentar, ela pergunta de novo."}`}
      </Nota>
    );
  }
  if (a?.estado === "desfeito")
    return (
      <>
        <p className="fe-resumo">
          <Resumo texto={a.progresso?.desfeito ?? d.feito ?? p.texto} />
        </p>
        <div className="fe-acoes">
          <Selo icone="undo">Desfeito</Selo>
          <p className="fe-nota">{`Você desfez no ${a.progresso?.onde === "celular" ? "celular" : "PC"}`}</p>
        </div>
      </>
    );
  if (a?.estado === "em_parte")
    return (
      <>
        <Nota>
          <Resumo texto={d.feito ?? p.texto} />
        </Nota>
        {desfazer && <div className="fe-acoes">{desfazer}</div>}
      </>
    );
  return (
    <>
      <p className="fe-resumo">
        <Resumo texto={d.feito ?? d.resumo ?? p.texto} />
      </p>
      <div className="fe-acoes">
        <Selo tom="ok" icone="check">
          Feito
        </Selo>
        {p.editado && (
          <Selo tom="blue" icone="pen">
            Editada por você
          </Selo>
        )}
        <p className="fe-nota">{quemAprovou(p)}</p>
        {desfazer}
      </div>
    </>
  );
}
