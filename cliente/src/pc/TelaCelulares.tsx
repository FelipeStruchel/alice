import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type ApiAlice, type Celular as CelularT, dia, type PareamentoCelular, type ResumoCelulares } from "../nucleo";
import { useConfirmar } from "./dialogo";
import { Celular, Computador, IconeQr, Voltar } from "./icones";

type Props = { api: ApiAlice; anunciar: (t: string) => void; aoAtualizar: (r: ResumoCelulares) => void };

/** O CSS destas telas fica num arquivo à parte, carregado só quando uma delas abre (o app.css aprovado não muda). */
function useEstiloCelulares() {
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="celulares"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "celulares.css";
    l.dataset.estilo = "celulares";
    document.head.append(l);
  }, []);
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function vistoHa(ms: number, agora = Date.now()): string {
  const min = Math.round((agora - ms) / 60000);
  if (min < 2) return "Visto agora há pouco";
  if (min < 60) return `Visto há ${min} minutos`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "Visto há 1 hora" : `Visto há ${h} horas`;
  const d = Math.round(h / 24);
  if (d < 14) return d === 1 ? "Visto ontem" : `Visto há ${d} dias`;
  const s = Math.round(d / 7);
  if (d < 60) return `Visto há ${s} semanas`;
  return `Visto em ${dia(new Date(ms).toISOString())}`;
}

// --- Celulares e acesso ------------------------------------------------------------------------

export function TelaCelulares({ api, anunciar, aoAtualizar }: Props) {
  useEstiloCelulares();
  const confirmar = useConfirmar();
  const [resumo, setResumo] = useState<ResumoCelulares | { erro: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      const r = await api.celulares();
      setResumo(r);
      aoAtualizar(r);
    } catch (e) {
      setResumo({ erro: (e as Error).message });
    }
  }, [api, aoAtualizar]);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  async function revogar(c: CelularT) {
    const sim = await confirmar({
      titulo: `Revogar ${c.nome}?`,
      texto:
        "Ele perde o acesso na hora: não entra mais no servidor de passagem nem abre nada deste computador. Para usar de novo, é preciso parear outra vez.",
      rotuloSim: "Revogar",
      rotuloNao: "Manter",
    });
    if (!sim) return;
    try {
      await api.revogarCelular(c.id);
      setAviso(null);
      anunciar(`${c.nome} revogado.`);
      await recarregar();
    } catch (e) {
      setAviso(`Não consegui revogar: ${(e as Error).message}`);
    }
  }

  return (
    <div className="pagina">
      <div className="pagina-celulares">
        <div className="cab-celulares">
          <div>
            <h1>Celulares e acesso</h1>
            <p className="lide">
              Quem pode falar com a sua Alice fora deste computador. Um celular revogado perde o acesso na hora.
            </p>
          </div>
          {resumo && "registrado" in resumo && resumo.registrado && (
            <a className="btn" href="#/celulares/parear">
              <IconeQr />
              Parear um celular
            </a>
          )}
        </div>
        {resumo && "erro" in resumo && <p className="msg-form ruim">{`Não consegui abrir: ${resumo.erro}`}</p>}
        {resumo && "registrado" in resumo && !resumo.registrado && (
          <section className="este-pc">
            <span className="icone">
              <Computador />
            </span>
            <div className="info">
              <h2>Este computador ainda não está ligado a um servidor de passagem</h2>
              <p className="impressao">
                O acesso pelo celular passa pelo seu servidor, cifrado de ponta a ponta. Rode alice iniciar neste
                computador para ligar.
              </p>
            </div>
          </section>
        )}
        {resumo && "registrado" in resumo && resumo.registrado && (
          <>
            <section className="este-pc" aria-labelledby="este-pc">
              <span className="icone">
                <Computador />
              </span>
              <div className="info">
                <h2 id="este-pc">{`Este computador: ${resumo.nome}`}</h2>
                <div className={`situacao${resumo.ligado ? "" : " desligado"}`}>
                  <i aria-hidden="true" />
                  {resumo.ligado
                    ? `Ligado ao seu servidor${resumo.desde ? ` desde ${hora(resumo.desde)}` : ""} · cifrado de ponta a ponta`
                    : "Sem conexão com o seu servidor agora. Os celulares não alcançam a Alice até ele voltar."}
                </div>
                <div className="impressao tab">{`Impressão da chave: ${resumo.impressao}`}</div>
              </div>
            </section>
            <h2 className="secao-celulares">Celulares pareados</h2>
            <ul className="celulares">
              {resumo.aparelhos.length ? (
                resumo.aparelhos.map((c) => <ItemCelular key={c.id} c={c} revogar={() => revogar(c)} />)
              ) : (
                <li>
                  <span className="vazio-lista">
                    Nenhum celular pareado ainda. Toque em Parear um celular e leia o QR com o app da Alice.
                  </span>
                </li>
              )}
            </ul>
            {!resumo.relay_respondeu && (
              <p className="msg-form">
                O servidor de passagem não respondeu agora; a lista mostra os celulares guardados neste computador.
              </p>
            )}
            {aviso && (
              <p className="msg-form ruim" role="status">
                {aviso}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ItemCelular({ c, revogar }: { c: CelularT; revogar: () => void }) {
  let atividade: string | null = null;
  if (c.online) atividade = c.push ? "Ativo agora · notificações com conteúdo" : "Ativo agora";
  else if (c.visto_em) atividade = vistoHa(c.visto_em) + (c.push ? " · notificações com conteúdo" : "");
  else if (c.online === false) atividade = "Ainda não se conectou";
  return (
    <li>
      <span className="icone">
        <Celular tamanho={22} />
      </span>
      <div className="info">
        <div className="nome">{c.nome}</div>
        <div className="meta">{`Pareado em ${dia(new Date(c.criado_em).toISOString())}`}</div>
        {atividade && <div className="meta pequeno">{atividade}</div>}
        {!c.chaves_aqui && (
          <div className="meta pequeno ruim">As chaves dele não estão neste computador. Revogue e pareie de novo.</div>
        )}
      </div>
      <button className="btn texto-perigo" type="button" onClick={revogar}>
        Revogar
      </button>
    </li>
  );
}

// --- Parear um celular -------------------------------------------------------------------------

const EM_ANDAMENTO = new Set(["abrindo", "aguardando", "conferir"]);

export function TelaParear({ api, anunciar, aoAtualizar }: Props) {
  useEstiloCelulares();
  const [p, setP] = useState<PareamentoCelular | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [agora, setAgora] = useState(Date.now());
  const [ocupado, setOcupado] = useState(false);
  const atual = useRef<PareamentoCelular | null>(null);
  const anterior = useRef<string | null>(null);

  const mostrar = useCallback(
    (novo: PareamentoCelular) => {
      atual.current = novo;
      setP(novo);
      setAgora(Date.now());
      if (novo.fase === anterior.current) return;
      anterior.current = novo.fase;
      if (novo.fase === "conferir") anunciar(`${novo.aparelho} pediu para entrar. Confira o código de segurança.`);
      else if (novo.fase === "pareado") anunciar(`${novo.aparelho} pareado.`);
      else if (novo.fase === "vencido") anunciar("O QR e o código venceram.");
      else if (novo.fase === "erro") anunciar("O pareamento não foi concluído.");
    },
    [anunciar],
  );

  const gerar = useCallback(async () => {
    setOcupado(true);
    setErro(null);
    try {
      mostrar(await api.parearCelular());
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }, [api, mostrar]);

  // Abre um pareamento ao entrar e cancela ao sair, se ainda estiver aberto.
  useEffect(() => {
    gerar();
    return () => {
      if (atual.current && EM_ANDAMENTO.has(atual.current.fase)) api.cancelarPareamento().catch(() => {});
    };
  }, [api, gerar]);

  // Acompanha o pareamento enquanto ele está em andamento.
  useEffect(() => {
    if (!p || !EM_ANDAMENTO.has(p.fase)) return;
    const t = setInterval(async () => {
      setAgora(Date.now());
      try {
        const novo = await api.pareamento();
        if (novo.id === atual.current?.id) mostrar(novo);
      } catch {
        /* tenta de novo no próximo segundo */
      }
    }, 1000);
    return () => clearInterval(t);
  }, [api, p, mostrar]);

  useEffect(() => {
    if (p?.fase === "pareado") api.celulares().then(aoAtualizar, () => {});
  }, [api, p?.fase, aoAtualizar]);

  async function conferir(igual: boolean) {
    if (!p) return;
    setOcupado(true);
    try {
      mostrar(await api.conferirPareamento(p.id, igual));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const aberto = p && (p.fase === "aguardando" || p.fase === "conferir");
  const faltam = p?.expira_em ? Math.max(0, Math.ceil((p.expira_em - agora) / 60000)) : null;

  return (
    <div className="pagina">
      <div className="pagina-celulares larga">
        <a className="voltar" href="#/celulares">
          <Voltar />
          Celulares
        </a>
        <h1>Parear um celular</h1>
        <p className="lide">Abra a Alice no celular e leia este QR. Ele vale por 5 minutos e serve uma vez só.</p>
        {erro && (
          <p className="msg-form ruim" role="status">
            {`Não consegui abrir o pareamento: ${erro}`}
          </p>
        )}
        <div className="passos">
          <section className="passo qr" aria-labelledby="passo-1">
            <h2 id="passo-1">Passo 1 · no celular, toque em Ler o QR</h2>
            <div className={`quadro-qr${aberto && p.fase === "aguardando" ? "" : " apagado"}`}>
              <Qr modulos={aberto ? p.qr_modulos : null} />
            </div>
            <div className="sem-camera">Sem câmera? Digite este código</div>
            <div className="codigo-curto tab">{aberto ? p.codigo : "····-····"}</div>
            <div className="validade">
              {p?.fase === "aguardando" && p.expira_em && (
                <span className="tab">{`Vale até ${hora(p.expira_em)} · faltam ${faltam} min`}</span>
              )}
              <button className="btn sec" type="button" onClick={gerar} disabled={ocupado}>
                Gerar outro
              </button>
            </div>
          </section>
          <section className="passo conferir" aria-labelledby="passo-2" aria-live="polite">
            <h2 id="passo-2">Passo 2 · aparece quando o celular ler o QR</h2>
            <Passo2 p={p} ocupado={ocupado} conferir={conferir} />
          </section>
        </div>
        <section className="por-tras">
          <h2>O que acontece por trás</h2>
          <ul>
            <li>O QR leva o endereço do seu servidor e uma chave de uso único.</li>
            <li>Celular e computador trocam chaves ali mesmo. Daí em diante o servidor só repassa pacotes fechados.</li>
            <li>Você revoga um celular a qualquer hora em Celulares, e ele perde o acesso na hora.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

function Passo2({
  p,
  ocupado,
  conferir,
}: {
  p: PareamentoCelular | null;
  ocupado: boolean;
  conferir: (igual: boolean) => void;
}) {
  if (p?.fase === "conferir" && p.sas) {
    return (
      <>
        <h3>Confira o código de segurança</h3>
        <p>
          Um celular pediu para entrar: <strong>{p.aparelho}</strong>. Ele deve estar mostrando este mesmo número.
        </p>
        <div className="sas tab">
          <span aria-hidden="true">{`${p.sas.slice(0, 3)} ${p.sas.slice(3)}`}</span>
          <span className="so-leitor">{p.sas.split("").join(" ")}</span>
        </div>
        <div className="acoes-passo">
          <button className="btn" type="button" disabled={ocupado} onClick={() => conferir(true)}>
            É o mesmo, parear
          </button>
          <button className="btn texto-perigo" type="button" disabled={ocupado} onClick={() => conferir(false)}>
            Não bate, recusar
          </button>
        </div>
        <p className="ajuda">
          Se o número não bate, outra pessoa pode estar tentando entrar no lugar do seu celular. Recuse e gere outro QR.
        </p>
      </>
    );
  }
  if (p?.fase === "pareado") {
    return (
      <>
        <h3>{`${p.aparelho} está pareado`}</h3>
        <p>Pode fechar esta tela. O celular já conversa com a Alice, cifrado de ponta a ponta.</p>
        <div className="acoes-passo">
          <a className="btn" href="#/celulares">
            Ver celulares
          </a>
        </div>
      </>
    );
  }
  if (p?.fase === "recusado") {
    return (
      <>
        <h3>Pareamento recusado</h3>
        <p>O celular não entrou. Gere outro QR para tentar de novo.</p>
      </>
    );
  }
  if (p?.fase === "vencido") {
    return (
      <>
        <h3>O QR e o código venceram</h3>
        <p>Gere outro para parear.</p>
      </>
    );
  }
  if (p?.fase === "erro") {
    return (
      <>
        <h3>O pareamento não foi concluído</h3>
        <p>{`${p.motivo ? `${p.motivo[0].toUpperCase()}${p.motivo.slice(1)}. ` : ""}Gere outro para tentar de novo.`}</p>
      </>
    );
  }
  return <p>Esperando um celular ler o QR ou digitar o código.</p>;
}

/** O QR vem pronto do PC (módulos); aqui cada módulo escuro vira um quadradinho do caminho, sem serviço de fora. */
export function Qr({ modulos, tamanho = 232 }: { modulos: string[] | null; tamanho?: number }) {
  if (!modulos?.length) return <svg width={tamanho} height={tamanho} aria-hidden="true" />;
  const n = modulos.length;
  let d = "";
  modulos.forEach((linha, y) => {
    for (let x = 0; x < linha.length; x++) if (linha[x] === "1") d += `M${x} ${y}h1v1h-1z`;
  });
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox={`0 0 ${n} ${n}`}
      role="img"
      aria-label="QR de pareamento"
      shapeRendering="crispEdges"
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#1B1F3B" />
    </svg>
  );
}
