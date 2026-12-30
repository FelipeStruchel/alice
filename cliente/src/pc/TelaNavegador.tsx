/**
 * Navegador da Alice no PC (design "Alice: navegador no app"): os cartões do navegador na fila, o detalhe de uma
 * ação, o painel (estado, onde ela navega, logins e o que pode em cada site) e entrar num site.
 *
 * Login digitado aqui vai direto para o navegador no PC: os valores ficam só no estado do formulário, são mandados
 * uma vez e apagados em seguida. Título, endereço e elemento vêm da página e aparecem só como texto.
 */
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import {
  type ApiAlice,
  type CampoLogin,
  type ConfigNavegador,
  type DadosNavegador,
  dadosNav,
  diaMes,
  ehLogin,
  estadoDaPeca,
  grupo,
  hora,
  loginNoSite,
  metaDoPedido,
  type NivelSite,
  type PecaNavegador,
  type Pedido,
  pareceGolpe,
  porQuePede,
  type RespostaPreencher,
  type ResumoNavegador,
  rotuloNav,
  siteCurto,
  tituloDaAcao,
  versaoCurta,
} from "../nucleo";
import { useConfirmar } from "./dialogo";
import { EntrarNoSite } from "./guardados/Entrar";
import { EstaPeca, TopoDaPeca, useEstiloPecaNavegador, usePecaNavegador } from "./NavegadorPeca";
import { Caixa, Etiqueta, Ic, Origem, Selo, useEstiloAprovacoes } from "./pecas";

export function useEstiloNavegador(carregar = true) {
  useLayoutEffect(() => {
    if (!carregar || document.querySelector('link[data-estilo="navegador"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "navegador.css";
    l.dataset.estilo = "navegador";
    document.head.append(l);
  }, [carregar]);
}

const erroDe = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";

export const SEGURO =
  "O que você digita vai cifrado do app direto para o navegador no seu PC. Não passa pelo modelo e não entra em conversa, memória, histórico nem log. O perfil da Alice não guarda a senha: fica só a sessão.";
const LEG_ACAO = "Foto da aba no momento do pedido. Em amarelo, onde a Alice vai mexer.";
const LEG_LOGIN = "Foto da aba agora. Os números são os campos que a Alice marcou.";

// --- peças ---------------------------------------------------------------------------------------

export function Num({ n }: { n: number }) {
  return (
    <span className="num-campo" aria-hidden="true">
      {n}
    </span>
  );
}

/** A foto da aba, com a barra do Chrome da Alice desenhada por cima (endereço como texto, nunca como link). */
export function FotoAba({ api, p, d, legenda }: { api: ApiAlice; p: Pedido; d: DadosNavegador; legenda: string }) {
  const [foto, setFoto] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!d.tem_imagem || p.estado !== "pendente") {
      setFoto(null);
      return;
    }
    let vivo = true;
    api.fotoDaAba(p.id).then(
      (f) => vivo && setFoto(`data:${f.tipo};base64,${f.dados}`),
      () => vivo && setFoto(null),
    );
    return () => {
      vivo = false;
    };
  }, [api, p.id, p.estado, d.tem_imagem]);
  let caminho = "";
  try {
    const u = new URL(d.url);
    caminho = u.pathname + u.search;
  } catch {
    caminho = "";
  }
  return (
    <figure className="foto-aba">
      <div className="barra" aria-hidden="true">
        <span className="bolinhas">
          <i />
          <i />
          <i />
        </span>
        <span className="end">
          <strong>{d.dominio}</strong>
          {caminho}
        </span>
        <span className="dela">Alice</span>
      </div>
      {foto ? (
        <img src={foto} alt={`Foto da aba ${d.titulo || d.dominio || ""}`.trim()} />
      ) : (
        <div className="sem-foto">{foto === undefined ? "Carregando a foto…" : "Sem foto desta aba."}</div>
      )}
      <figcaption>{legenda}</figcaption>
    </figure>
  );
}

function DominioOk({ d }: { d: DadosNavegador }) {
  const soCodigo = d.campos.every((c) => c.chave === "codigo");
  return (
    <p className="dominio-ok">
      <Ic n="lock" t={18} e="2" />
      <span>
        {soCodigo ? "Seu código" : "Sua senha"} vai para <strong>{d.dominio}</strong>
      </span>
    </p>
  );
}

const ATRIBUTOS: Record<CampoLogin["chave"], { tipo: string; auto: string; modo?: "numeric" }> = {
  usuario: { tipo: "email", auto: "username" },
  senha: { tipo: "password", auto: "current-password" },
  codigo: { tipo: "text", auto: "one-time-code", modo: "numeric" },
};

type Resultado = { tipo: "feito" | "proximo" | "golpe"; id: string };

/**
 * O formulário de login do design (Main e PcNavEntrar): o aviso do domínio com o cadeado, os campos numerados como
 * os selos da foto e "Depois, clicar em N". Os valores existem só aqui e somem depois de mandados.
 */
export function FormLogin({
  api,
  p,
  d,
  prefixo,
  rotuloDesistir,
  anunciar,
  aoTerminar,
  aoDesistir,
  extra,
  foto,
}: {
  api: ApiAlice;
  p: Pedido;
  d: DadosNavegador;
  prefixo: string;
  rotuloDesistir: string;
  anunciar: (t: string) => void;
  aoTerminar: (r: Resultado) => void;
  aoDesistir: () => void;
  extra?: React.ReactNode;
  /** a foto da aba, ao lado do que ele digita */
  foto?: React.ReactNode;
}) {
  const [valores, setValores] = useState<Partial<Record<CampoLogin["chave"], string>>>({});
  const [enviar, setEnviar] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const comCofre = loginNoSite(d);
  const preenchidos = d.campos.filter((c) => (valores[c.chave] ?? "").length > 0);

  async function preencher(e: React.FormEvent) {
    e.preventDefault();
    if (!preenchidos.length || ocupado) return;
    setOcupado(true);
    setErro(null);
    try {
      respondeu(await api.preencherLogin(p.id, { ...valores, enviar: enviar && !!d.enviar }));
      setValores({});
    } catch (x) {
      setErro(erroDe(x));
    } finally {
      setOcupado(false);
    }
  }
  function respondeu(r: RespostaPreencher) {
    if (r.desfecho === "dominio_mudou") aoTerminar({ tipo: "golpe", id: p.id });
    else if (r.desfecho === "proximo_passo" && r.proximo) {
      anunciar("O site pediu mais um passo.");
      aoTerminar({ tipo: "proximo", id: r.proximo.id });
    } else {
      anunciar(r.desfecho === "entrou" ? `Você entrou em ${d.dominio}.` : "Preenchido na página.");
      aoTerminar({ tipo: "feito", id: p.id });
    }
  }

  async function naJanela() {
    await api.digitarNaJanela(p.id);
    anunciar("A janela da Alice está na frente. Quando você entrar, o pedido sai da fila sozinho.");
  }
  async function janela() {
    try {
      await naJanela();
    } catch (x) {
      setErro(erroDe(x));
    }
  }

  if (comCofre)
    return (
      <EntrarNoSite
        api={api}
        p={p}
        d={d}
        dominio={<DominioOk d={d} />}
        rotuloDesistir={rotuloDesistir === "Desistir" ? "Recusar" : rotuloDesistir}
        janela={naJanela}
        aoResponder={respondeu}
        aoDesistir={aoDesistir}
        extra={extra}
        foto={foto}
      />
    );
  return (
    <form className="nav-form" onSubmit={preencher} autoComplete="on">
      <DominioOk d={d} />
      {d.campos.map((c) => {
        const a = ATRIBUTOS[c.chave];
        const id = `${prefixo}-${c.chave}-${p.id}`;
        return (
          <div key={c.chave} className="campo-login">
            <label htmlFor={id}>
              <Num n={c.numero} />
              {c.rotulo}
            </label>
            <input
              id={id}
              type={a.tipo}
              autoComplete={a.auto}
              inputMode={a.modo}
              className={c.chave === "codigo" ? "codigo" : undefined}
              value={valores[c.chave] ?? ""}
              maxLength={c.chave === "codigo" ? 64 : 512}
              onChange={(e) => setValores((v) => ({ ...v, [c.chave]: e.target.value }))}
            />
          </div>
        );
      })}
      {d.enviar && (
        <label className="depois-clicar">
          <input type="checkbox" checked={enviar} onChange={(e) => setEnviar(e.target.checked)} />
          <span>
            Depois, clicar em <Num n={d.enviar.numero} /> “{d.enviar.rotulo}”
          </span>
        </label>
      )}
      {erro && (
        <Caixa tom="bad">
          <strong>Não deu certo.</strong> {erro}
        </Caixa>
      )}
      {extra}
      <div className="acoes-pedido">
        <button type="submit" className="btn" disabled={!preenchidos.length || ocupado}>
          Preencher na página
        </button>
        <button type="button" className="btn sec" onClick={janela}>
          Prefiro digitar na janela
        </button>
        <button type="button" className="btn texto-perigo" onClick={aoDesistir}>
          {rotuloDesistir}
        </button>
      </div>
    </form>
  );
}

// --- o cartão na fila ----------------------------------------------------------------------------

type Fazer = (p: Pedido, acao: () => Promise<unknown>, feito: string) => Promise<void>;

/** O cartão do navegador na fila de Pendentes (ação, login ou passo seu). */
export function PendenteNavegador({
  p,
  api,
  fazer,
  anunciar,
}: {
  p: Pedido;
  api: ApiAlice;
  fazer: Fazer;
  anunciar: (t: string) => void;
}) {
  const d = dadosNav(p);
  if (!d) return null;
  const desistir = () => fazer(p, () => api.recusar(p.id, ""), "Desistiu. Nada foi feito.");

  const terminar = (r: Resultado) => {
    if (r.tipo === "golpe") location.hash = `#/aprovacoes/n/${encodeURIComponent(r.id)}`;
    else fazer(p, async () => {}, "");
  };
  if (loginNoSite(d))
    return (
      <>
        {!pareceGolpe(d) && <p className="fe-resumo">{d.motivo || tituloDaAcao(d)}</p>}
        <FormLogin
          api={api}
          p={p}
          d={d}
          prefixo="fila"
          rotuloDesistir="Desistir"
          anunciar={anunciar}
          aoDesistir={desistir}
          aoTerminar={terminar}
          foto={<FotoAba api={api} p={p} d={d} legenda="Foto da aba agora." />}
        />
      </>
    );
  if (ehLogin(d)) {
    return (
      <>
        {d.motivo && d.motivo !== d.efeito && <Origem>{d.motivo}</Origem>}
        {d.campos.every((c) => c.chave === "codigo") && !d.motivo && (
          <Origem>A senha entrou. Agora o site pede um código.</Origem>
        )}
        <p className="nav-titulo">{tituloDaAcao(d)}</p>
        <div className="nav-linha">
          <div className="nav-form-col">
            <FormLogin
              api={api}
              p={p}
              d={d}
              prefixo="fila"
              rotuloDesistir="Desistir"
              anunciar={anunciar}
              aoDesistir={desistir}
              aoTerminar={terminar}
            />
          </div>
          <div className="nav-foto-col">
            <FotoAba api={api} p={p} d={d} legenda={LEG_LOGIN} />
          </div>
        </div>
        <Origem icone="shield">{SEGURO}</Origem>
        <p className="nav-nota">
          Se o site pedir um código depois, ele chega aqui como um pedido novo. Login não vence: fica na fila até você
          entrar ou desistir.
        </p>
      </>
    );
  }

  if (d.pedido === "hand_off") {
    // Desafio de imagem e outros passos que só dá para fazer na tela do PC.
    return (
      <>
        <p className="nav-titulo">{tituloDaAcao(d)}</p>
        <div className="nav-linha">
          <div className="nav-col">
            <p className="nav-por-que" style={{ fontSize: 15, color: "var(--apoio)" }}>
              {d.handoff === "captcha"
                ? "O site pediu uma verificação de imagem antes de seguir. Isso a Alice não faz por você: resolva na janela dela, que já está na frente, e toque em Já resolvi."
                : `${d.motivo} Faça na janela da Alice, que já está na frente, e toque em Já resolvi.`}
            </p>
            <p className="nav-nota">Não vence. Fica na fila até você fazer ou desistir, e a Alice segue com o resto.</p>
          </div>
          <div className="nav-foto-col">
            <FotoAba api={api} p={p} d={d} legenda="Foto da aba no momento do pedido." />
          </div>
        </div>
        <div className="acoes-pedido">
          <button type="button" className="btn" onClick={() => fazer(p, () => api.aprovar(p.id), "Feito.")}>
            Já resolvi
          </button>
          <button type="button" className="btn texto-perigo" onClick={desistir}>
            Desistir
          </button>
        </div>
      </>
    );
  }

  const aprovar = () => fazer(p, () => api.aprovar(p.id), "Feito no navegador.");
  const recusar = () => fazer(p, () => api.recusar(p.id, ""), "Recusado. Nada foi feito.");
  if (d.sensivel) {
    return (
      <>
        <p className="nav-titulo">{tituloDaAcao(d)}</p>
        <Caixa icone="send">
          <strong>Isto pode enviar, publicar, comprar ou apagar algo em {d.dominio}.</strong> Enviar, comprar, postar e
          excluir pedem o seu sim em qualquer site, até nos que estão como livre.
        </Caixa>
        <Prazo d={d} />
        <div className="acoes-pedido">
          <button type="button" className="btn" onClick={aprovar}>
            Aprovar e enviar
          </button>
          <button type="button" className="btn texto-perigo" onClick={recusar}>
            Recusar
          </button>
          <a className="link-forte fim" href={`#/aprovacoes/n/${encodeURIComponent(p.id)}`}>
            Ver a foto da aba
          </a>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="nav-linha">
        <div className="nav-col">
          <p className="nav-titulo">{tituloDaAcao(d)}</p>
          {d.valores.length > 0 && <Digitar valores={d.valores} />}
          {porQuePede(d) && <p className="nav-por-que">{porQuePede(d)}</p>}
          <Prazo d={d} />
        </div>
        <div className="nav-foto-col">
          <FotoAba api={api} p={p} d={d} legenda={LEG_ACAO} />
        </div>
      </div>
      <div className="acoes-pedido">
        <button type="button" className="btn" onClick={aprovar}>
          Aprovar
        </button>
        <button type="button" className="btn texto-perigo" onClick={recusar}>
          Recusar
        </button>
        <a className="link-forte fim" href={`#/aprovacoes/n/${encodeURIComponent(p.id)}`}>
          Ver detalhes
        </a>
      </div>
    </>
  );
}

function Digitar({ valores, grande = false }: { valores: string[]; grande?: boolean }) {
  return (
    <div className={`nav-digitar${grande ? " grande" : ""}`}>
      <span>O que ela vai digitar</span>
      <p>{valores.join("\n")}</p>
    </div>
  );
}

function Prazo({ d }: { d: DadosNavegador }) {
  if (!d.vence) return null;
  return (
    <span className="nav-prazo">
      <Ic n="clock" t={16} e="2" />
      Vence às {hora(d.vence)}
    </span>
  );
}

/** Em Aprovadas e Recusadas: o que aconteceu com a ação ou o login. */
export function HistoricoNavegador({ p, api }: { p: Pedido; api: ApiAlice }) {
  const d = dadosNav(p);
  if (!d) return null;
  const login = d.pedido === "hand_off";
  const frase = login ? (
    <>
      Entrar na sua conta em <strong>{d.dominio}</strong>
    </>
  ) : (
    <>
      {tituloDaAcao(d)} em <strong>{d.dominio}</strong>
    </>
  );
  if (p.aba === "aprovadas") {
    return (
      <>
        <p className="paragrafo">{frase}</p>
        {p.estado === "falhou" ? (
          <Caixa tom="bad">
            <strong>Não deu certo.</strong> {primeiraMaiuscula(p.falha ?? "o navegador não fez a ação")}. Nada foi
            feito; peça de novo na conversa.
          </Caixa>
        ) : (
          <div className="meta-linha">
            <Selo tom="ok" icone="check">
              {login ? "Entrou" : "Feito"}
            </Selo>
            <span>
              {login
                ? p.nota?.startsWith("Você entrou pela janela")
                  ? "Você entrou pela janela da Alice."
                  : "Preenchido por você. Nada do que você digitou foi guardado."
                : p.aprovado_onde === "celular"
                  ? "Aprovada no celular"
                  : "Aprovada no PC"}
            </span>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <p className="paragrafo" style={{ color: "var(--nevoa)" }}>
        {frase}
      </p>
      {d.dominio_mudou ? (
        <>
          <Caixa tom="bad">
            <strong>
              A aba saiu de {d.dominio} para {d.dominio_atual}.
            </strong>{" "}
            Nada foi preenchido nem feito.
          </Caixa>
          <div className="acoes-pedido">
            <BotaoEnderecoOficial api={api} d={d} classe="btn sec" />
          </div>
        </>
      ) : (
        <p className="nota-pedido">
          {p.estado === "recusada"
            ? "Nada foi feito. Para tentar de novo, peça na conversa: o pedido do navegador não reabre."
            : p.nota}
        </p>
      )}
    </>
  );
}

const primeiraMaiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function BotaoEnderecoOficial({ api, d, classe }: { api: ApiAlice; d: DadosNavegador; classe: string }) {
  const [erro, setErro] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className={classe}
        onClick={async () => {
          try {
            const novo = await api.entrarNoSite(d.dominio ?? "");
            location.hash = `#/navegador/entrar/${encodeURIComponent(novo.id)}`;
          } catch (e) {
            setErro(erroDe(e));
          }
        }}
      >
        Tentar no endereço oficial
      </button>
      {erro && <span className="nota-pedido">{erro}</span>}
    </>
  );
}

// --- o detalhe de uma ação --------------------------------------------------------------------------

type PropsTela = { api: ApiAlice; anunciar: (t: string) => void; aoMudar: () => void };

/** Detalhe de um pedido do navegador (#/aprovacoes/n/<id>); depois de resolvido, o que aconteceu. */
export function TelaPedidoNav({ id, api, anunciar, aoMudar }: PropsTela & { id: string }) {
  useEstiloAprovacoes();
  useEstiloNavegador();
  const [p, setP] = useState<Pedido | { erro: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const recarregar = useCallback(async () => {
    try {
      setP((await api.pedido(id)).pedido);
    } catch (e) {
      setP({ erro: erroDe(e) });
    }
  }, [api, id]);
  useEffect(() => {
    recarregar();
  }, [recarregar]);

  const voltar = (
    <a className="voltar-aprov" href="#/aprovacoes">
      <Ic n="back" t={20} e="2" />
      Aprovações
    </a>
  );
  if (!p) return <div className="pagina" />;
  const d = "erro" in p ? null : dadosNav(p);
  if ("erro" in p || !d)
    return (
      <div className="pagina">
        <div className="nav-detalhe">
          {voltar}
          <div className="erro vazio-fila" role="alert">
            <p>Não consegui abrir este pedido: {"erro" in p ? p.erro : "não é do navegador"}</p>
          </div>
        </div>
      </div>
    );

  const fazer = async (acao: () => Promise<unknown>, feito: string) => {
    try {
      await acao();
      anunciar(feito);
      setErro(null);
    } catch (e) {
      setErro(erroDe(e));
    }
    aoMudar();
    await recarregar();
  };

  // A aba mudou de site na hora de preencher: o aviso no lugar do pedido.
  if (d.dominio_mudou) {
    return (
      <div className="pagina">
        <div className="nav-detalhe">
          {voltar}
          <article className="pedido">
            <Etiqueta icone="alert" rotulo={rotuloNav(d)} meta={metaDoPedido(p)} />
            <p className="nav-titulo">Não preenchi nada</p>
            <Caixa tom="bad">
              <strong>A aba saiu de {d.dominio}.</strong> O pedido era para <strong>{d.dominio}</strong>, e na hora de
              preencher ela estava em <strong>{d.dominio_atual}</strong>. Pode ser um redirecionamento comum ou uma
              página que imita o site. Por segurança, o que você digitou foi descartado e o pedido acabou.
            </Caixa>
            <div className="acoes-pedido">
              <BotaoEnderecoOficial api={api} d={d} classe="btn" />
              <a className="btn sec" href="#/aprovacoes" style={{ display: "inline-flex", alignItems: "center" }}>
                Deixar para depois
              </a>
            </div>
          </article>
        </div>
      </div>
    );
  }

  const pendente = p.estado === "pendente";
  const vence = d.vence ? minutosAte(d.vence) : null;
  return (
    <div className="pagina">
      <div className="nav-detalhe">
        {voltar}
        <h1>{tituloDaAcao(d)}</h1>
        <p className="lide-larga">
          {pendente
            ? `A Alice quer ${d.acao === "click" ? "clicar" : d.acao === "select_option" ? "escolher" : "digitar"} no ${d.dominio}, numa aba dela. Nada acontece até você responder.`
            : metaDoPedido(p)}
        </p>
        <div className="corpo">
          <div className="foto">
            <FotoAba api={api} p={p} d={d} legenda={LEG_ACAO} />
          </div>
          <div className="lado">
            {d.valores.length > 0 && <Digitar valores={d.valores} grande />}
            <dl className="nav-dl">
              <div>
                <dt>Site</dt>
                <dd>{d.dominio}</dd>
              </div>
              <div>
                <dt>Página</dt>
                <dd>
                  {d.titulo ? `${d.titulo} · ` : ""}
                  {d.url.replace(/^[a-z]+:\/\//i, "")}
                </dd>
              </div>
              <div>
                <dt>Onde</dt>
                <dd>{ondeMexe(d.elemento)}</dd>
              </div>
              <div>
                <dt>Por que pede</dt>
                <dd>{porQueCurto(d)}</dd>
              </div>
              {d.vence && pendente && (
                <div>
                  <dt>Vence</dt>
                  <dd>
                    {`${grupo(d.vence) === "Hoje" ? "Hoje" : diaMes(d.vence)} às ${hora(d.vence)}`}
                    {vence !== null && vence > 0 ? `, daqui a ${vence} ${vence === 1 ? "minuto" : "minutos"}` : ""}
                  </dd>
                </div>
              )}
            </dl>
            {pendente && (
              <>
                <Caixa tom="info">Se a aba mudar de site antes do seu sim, o pedido é cancelado e nada é feito.</Caixa>
                <div className="acoes-pedido">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => fazer(() => api.aprovar(p.id), "Feito no navegador.")}
                  >
                    {d.sensivel ? "Aprovar e enviar" : "Aprovar"}
                  </button>
                  <button
                    type="button"
                    className="btn texto-perigo"
                    onClick={() => fazer(() => api.recusar(p.id, ""), "Recusado. Nada foi feito.")}
                  >
                    Recusar
                  </button>
                </div>
                <p className="nav-nota">
                  Quer mudar o que ela vai digitar? Recuse e diga na conversa; o pedido não é editável, porque o texto é
                  a própria ação.
                </p>
              </>
            )}
            {erro && (
              <Caixa tom="bad">
                <strong>Não deu certo.</strong> {erro}
              </Caixa>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** "hoje", "ontem" ou "em 14/12", como no painel do design. */
export function usadoEm(iso: string): string {
  const g = grupo(iso);
  return g === "Hoje" ? "hoje" : g === "Ontem" ? "ontem" : `em ${diaMes(iso)}`;
}

const minutosAte = (iso: string) => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));

const PAPEIS: Record<string, string> = {
  textbox: "Caixa de texto",
  searchbox: "Caixa de busca",
  button: "Botão",
  link: "Link",
  combobox: "Lista",
  checkbox: "Caixa de marcar",
  radio: "Opção",
  option: "Opção",
  menuitem: "Item do menu",
  tab: "Aba",
};

/** 'textbox "Title"' vira 'Caixa de texto “Title”'. */
export function ondeMexe(elemento: string): string {
  const m = /^(\w+)\s+"(.*)"$/.exec(elemento.trim());
  if (!m) return elemento;
  return `${PAPEIS[m[1]] ?? m[1]} “${m[2]}”`;
}

function porQueCurto(d: DadosNavegador): string {
  if (d.sensivel) return "Enviar, comprar, postar e excluir sempre pedem o seu sim";
  if (/confirmação para escrever/.test(d.motivo)) return `${d.dominio} está como confirmar na sua lista de sites`;
  return d.motivo;
}

// --- o painel -------------------------------------------------------------------------------------

const NIVEIS: { v: NivelSite; rotulo: string }[] = [
  { v: "livre", rotulo: "livre" },
  { v: "confirmar", rotulo: "confirmar" },
  { v: "leitura", rotulo: "só leitura" },
  { v: "bloqueado", rotulo: "bloqueado" },
];

export function TelaNavegador({
  api,
  anunciar,
  aoAtualizar,
}: {
  api: ApiAlice;
  anunciar: (t: string) => void;
  aoAtualizar: (r: ResumoNavegador) => void;
}) {
  useEstiloAprovacoes();
  useEstiloNavegador();
  const confirmar = useConfirmar();
  const [r, setR] = useState<ResumoNavegador | { erro: string } | null>(null);
  const [site, setSite] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  // A peça (canvas "Alice: navegador no app", Navegador em Conectores): religando, não religou e "Esta peça".
  const { peca, lida: pecaLida, agir: agirPeca } = usePecaNavegador(api, r && !("erro" in r) ? r : null);
  useEstiloPecaNavegador();

  const usar = useCallback(
    (x: ResumoNavegador) => {
      setR(x);
      aoAtualizar(x);
    },
    [aoAtualizar],
  );
  const recarregar = useCallback(async () => {
    try {
      usar(await api.navegador());
    } catch (e) {
      setR({ erro: erroDe(e) });
    }
  }, [api, usar]);
  useEffect(() => {
    recarregar();
    const t = setInterval(() => document.visibilityState === "visible" && recarregar(), 10000);
    return () => clearInterval(t);
  }, [recarregar]);

  const fazer = async (acao: () => Promise<ResumoNavegador>, feito: string) => {
    try {
      usar(await acao());
      setErro(null);
      anunciar(feito);
    } catch (e) {
      setErro(erroDe(e));
    }
  };
  const entrar = async (alvo: string) => {
    try {
      const p = await api.entrarNoSite(alvo);
      location.hash = `#/navegador/entrar/${encodeURIComponent(p.id)}`;
    } catch (e) {
      setErro(erroDe(e));
    }
  };

  const cabeca = (
    <div>
      <a className="voltar-aprov" href="#/conectores">
        <Ic n="back" t={20} e="2" />
        Conectores
      </a>
      <h1>Navegador</h1>
      <p className="lide-larga">
        A Alice navega com ações que passam pelas suas regras antes de chegar ao Chrome. As que mudam algo esperam o seu
        sim em Aprovações.
      </p>
    </div>
  );
  if (!r) return <div className="pagina" />;
  if ("erro" in r)
    return (
      <div className="pagina">
        <div className="nav-painel">
          {cabeca}
          <div className="erro vazio-fila" role="alert">
            <p>Não consegui abrir o navegador: {r.erro}</p>
          </div>
        </div>
      </div>
    );
  // Com o supervisor, quem não tem o navegador vai para "Ligar o navegador" (o estado "ainda não instalado" sai).
  if (!r.instalado && pecaLida && peca) {
    location.hash = "#/conectores/navegador";
    return <div className="pagina" />;
  }
  if (!r.instalado)
    return (
      <div className="pagina">
        <div className="nav-painel">
          {cabeca}
          <section className="nav-cartao">
            <p className="nav-titulo" style={{ fontSize: 20 }}>
              O navegador ainda não está neste PC
            </p>
            <p className="texto">
              Com ele, a Alice abre sites numa janela dela, com as suas regras, e pede o seu sim aqui antes de mudar
              qualquer coisa. A instalação é feita uma vez, no PC.
            </p>
            <p className="nav-nota">Passo a passo no guia do alice-navegador, em “Rodar”.</p>
          </section>
        </div>
      </div>
    );

  const ext = r.modo === "extensao";
  const cfg = r.config;
  return (
    <div className="pagina">
      <div className="nav-painel">
        {cabeca}
        {TopoDaPeca({ peca, agir: agirPeca, anunciar }) ?? <Estado r={r} fazer={fazer} api={api} />}
        {erro && (
          <Caixa tom="bad">
            <strong>Não deu certo.</strong> {erro}
          </Caixa>
        )}
        {r.online && cfg && (
          <>
            <section className="nav-cartao">
              <h2>Onde a Alice navega</h2>
              <div className="nav-modos">
                <ModoOpcao
                  ligado={!ext}
                  titulo="Perfil da Alice"
                  desc="Um Chrome só dela, que abre sozinho. Vê só os sites em que você entrou lá. Mais seguro."
                  aoEscolher={() => fazer(() => api.mudarNavegador({ modo: "cdp" }), "Agora no perfil da Alice.")}
                />
                <ModoOpcao
                  ligado={ext}
                  titulo="Seu Chrome"
                  desc="O Chrome que você usa, com os seus logins, preso a um grupo de abas “Alice”. Cada conexão pede o seu sim no Chrome."
                  aoEscolher={() => fazer(() => api.mudarNavegador({ modo: "extensao" }), "Agora no seu Chrome.")}
                />
              </div>
            </section>
            {ext ? (
              <section className="nav-cartao">
                <h2>Logins</h2>
                <p className="texto">
                  No seu Chrome a Alice usa os logins que você já tem. Ela só mexe nas abas do grupo “Alice”: as que
                  você emprestar na aprovação e as que ela abrir.
                </p>
              </section>
            ) : (
              <section className="nav-cartao">
                <h2>Sites em que você entrou no perfil da Alice</h2>
                <p className="texto">
                  Você faz o login na janela da Alice; o Chrome dela guarda só a sessão, nunca a senha. Aqui fica só o
                  nome do site e as datas.
                </p>
                {!!r.logins?.length && (
                  <ul className="nav-lista">
                    {r.logins.map((l) => (
                      <li key={l.dominio}>
                        <span className="site">
                          <Ic n="globe" t={18} />
                          {l.dominio}
                        </span>
                        <span className="quando">
                          Entrou em {diaMes(l.desde)} · usado {usadoEm(l.ultimo)}
                        </span>
                        <button type="button" className="acao" onClick={() => entrar(l.dominio)}>
                          Entrar de novo
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <form
                  className="nav-entrar-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (site.trim()) entrar(site.trim());
                  }}
                >
                  <div>
                    <label htmlFor="nav-novo">Entrar num site</label>
                    <input
                      id="nav-novo"
                      placeholder="amazon.com.br"
                      value={site}
                      maxLength={300}
                      onChange={(e) => setSite(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn" disabled={!site.trim()}>
                    <Ic n="login" t={18} e="2" />
                    Abrir na janela da Alice
                  </button>
                </form>
              </section>
            )}
            <Niveis cfg={cfg} api={api} fazer={fazer} confirmar={confirmar} />
          </>
        )}
        <EstaPeca peca={peca} agir={agirPeca} anunciar={anunciar} />
      </div>
    </div>
  );
}

function Estado({
  r,
  fazer,
  api,
}: {
  r: Extract<ResumoNavegador, { instalado: true }>;
  fazer: (a: () => Promise<ResumoNavegador>, f: string) => Promise<void>;
  api: ApiAlice;
}) {
  const ext = r.modo === "extensao";
  if (!r.online)
    return (
      <section className="nav-cartao nav-estado">
        <div className="qual desligado">
          <i aria-hidden="true" />
          <div>
            <p className="t">Desligado</p>
            <p className="s">
              O navegador da Alice não respondeu neste PC. Sem ele, a Alice não abre sites, e os sites, os logins e o
              modo ficam sem poder mudar daqui.
            </p>
          </div>
        </div>
        <button type="button" className="btn sec" onClick={() => fazer(api.navegador, "Conferido.")}>
          Tentar de novo
        </button>
        <p className="rodape">
          Ele liga junto com a Alice no PC. Se continuar desligado, abra o terminal do PC e rode o lançador de novo.
        </p>
      </section>
    );
  if (r.parado)
    return (
      <section className="nav-cartao nav-estado">
        <div className="qual parado">
          <i aria-hidden="true" />
          <div>
            <p className="t">Parado</p>
            <p className="s">
              Você parou o navegador. A Alice não age em nenhum site até você retomar; as ações que esperavam o seu sim
              foram canceladas.
            </p>
          </div>
        </div>
        <button type="button" className="btn" onClick={() => fazer(api.retomarNavegador, "Navegador retomado.")}>
          <Ic n="check" t={18} e="2" />
          Retomar
        </button>
        <p className="rodape">
          Retomar volta a aceitar ações. O que foi cancelado não volta sozinho: peça de novo na conversa.
        </p>
      </section>
    );
  const esperando = ext && r.conexao.estado === "conectando";
  return (
    <section className="nav-cartao nav-estado">
      <div className={`qual${esperando ? " esperando" : ""}`}>
        <i aria-hidden="true" />
        <div>
          <p className="t">{esperando ? "Esperando você no Chrome" : "Conectado"}</p>
          <p className="s">
            {esperando
              ? "Abri a página da extensão do Playwright no seu Chrome. Escolha as abas que quer emprestar (ou nenhuma) e aprove."
              : ext
                ? "Ligado ao seu Chrome, no grupo de abas “Alice”."
                : "Chrome da Alice pronto para abrir quando ela precisar."}
          </p>
        </div>
      </div>
      <button type="button" className="btn perigo" onClick={() => fazer(api.pararNavegador, "Navegador parado.")}>
        <Ic n="stop" t={18} e="2" />
        Parar o navegador
      </button>
      <p className="rodape">
        Parar congela tudo na hora e cancela as ações esperando o seu sim. Volta quando você tocar em Retomar.
      </p>
    </section>
  );
}

function ModoOpcao({
  ligado,
  titulo,
  desc,
  aoEscolher,
}: {
  ligado: boolean;
  titulo: string;
  desc: string;
  aoEscolher: () => void;
}) {
  return (
    <button type="button" aria-pressed={ligado} onClick={() => !ligado && aoEscolher()}>
      <span className="q">
        <Ic n={ligado ? "check" : "tabs"} t={18} e={ligado ? "2" : "1.8"} />
        {titulo}
      </span>
      <span className="d">{desc}</span>
    </button>
  );
}

function Niveis({
  cfg,
  api,
  fazer,
  confirmar,
}: {
  cfg: ConfigNavegador;
  api: ApiAlice;
  fazer: (a: () => Promise<ResumoNavegador>, f: string) => Promise<void>;
  confirmar: ReturnType<typeof useConfirmar>;
}) {
  const sites = Object.entries(cfg.sites).sort(([a], [b]) => a.localeCompare(b));
  const mudar = (dom: string, nivel: NivelSite) =>
    fazer(() => api.mudarNavegador({ sites: { [dom]: nivel } }), `${dom}: ${nivel}.`);
  async function adicionar() {
    const dom = await confirmar({
      titulo: "Adicionar site",
      texto: "Ele entra como confirmar: toda escrita pede o seu sim. Depois você muda na lista.",
      rotuloSim: "Adicionar",
      rotuloNao: "Cancelar",
      perigo: false,
      campo: { rotulo: "Site", dica: "Ex.: wikipedia.org" },
    });
    if (dom === false || !dom.trim()) return;
    const limpo = dom
      .trim()
      .toLowerCase()
      .replace(/^[a-z]+:\/\//i, "")
      .split("/")[0];
    await mudar(limpo, "confirmar");
  }
  return (
    <section className="nav-cartao">
      <h2>O que ela pode fazer em cada site</h2>
      <p className="texto">
        Site fora da lista é só leitura. Livre: age sem perguntar, menos enviar, comprar, postar e excluir. Confirmar:
        toda escrita pede o seu sim.
      </p>
      <ul className="nav-lista niveis">
        {sites.map(([dom, nivel]) => (
          <li key={dom}>
            <label htmlFor={`n-${dom}`}>{dom}</label>
            <select id={`n-${dom}`} value={nivel} onChange={(e) => mudar(dom, e.target.value as NivelSite)}>
              {NIVEIS.map((n) => (
                <option key={n.v} value={n.v}>
                  {n.rotulo}
                </option>
              ))}
            </select>
          </li>
        ))}
        <li>
          <label htmlFor="n-sempre">
            bancos, corretoras e cofres de senha <span>{cfg.sempreBloqueados} sites, sempre bloqueados</span>
          </label>
          <select id="n-sempre" value="bloqueado" disabled>
            <option value="bloqueado">bloqueado</option>
          </select>
        </li>
      </ul>
      <div>
        <button type="button" className="btn sec icone" onClick={adicionar}>
          <Ic n="plus" t={18} e="2" />
          Adicionar site
        </button>
      </div>
    </section>
  );
}

// --- entrar num site --------------------------------------------------------------------------------

/** Entrar num site no perfil da Alice (#/navegador/entrar/<id do pedido de login>). */
export function TelaEntrar({ id, api, anunciar, aoMudar }: PropsTela & { id: string }) {
  useEstiloAprovacoes();
  useEstiloNavegador();
  const [p, setP] = useState<Pedido | { erro: string } | null>(null);
  useEffect(() => {
    api.pedido(id).then(
      (x) => setP(x.pedido),
      (e) => setP({ erro: erroDe(e) }),
    );
  }, [api, id]);
  const voltar = (
    <a className="voltar-aprov" href="#/navegador">
      <Ic n="back" t={20} e="2" />
      Navegador
    </a>
  );
  if (!p) return <div className="pagina" />;
  const d = "erro" in p ? null : dadosNav(p);
  if ("erro" in p || !d || p.estado !== "pendente" || !ehLogin(d)) {
    const texto =
      "erro" in p
        ? `Não consegui abrir: ${p.erro}`
        : d && !ehLogin(d) && p.estado === "pendente"
          ? "A Alice abriu o site, mas não achou onde entrar. Entre direto na janela dela."
          : "Este login já terminou.";
    return (
      <div className="pagina">
        <div className="nav-entrar">
          {voltar}
          <p className="vazio-fila">{texto}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="pagina">
      <div className="nav-entrar">
        <div>
          {voltar}
          <h1>Entrar em {siteCurto(d.dominio)}</h1>
          <p className="lide-larga">
            Abri o site numa aba da Alice e marquei onde vai cada coisa. Digite aqui e ela preenche lá, ou entre direto
            na janela dela.
          </p>
        </div>
        <div className="corpo">
          <FormLogin
            api={api}
            p={p}
            d={d}
            prefixo="entrar"
            rotuloDesistir="Cancelar"
            anunciar={anunciar}
            extra={<Origem icone="shield">{SEGURO}</Origem>}
            aoDesistir={async () => {
              await api.recusar(p.id, "").catch(() => {});
              aoMudar();
              location.hash = "#/navegador";
            }}
            aoTerminar={(r) => {
              aoMudar();
              if (r.tipo === "golpe") location.hash = `#/aprovacoes/n/${encodeURIComponent(r.id)}`;
              else if (r.tipo === "proximo") location.hash = `#/navegador/entrar/${encodeURIComponent(r.id)}`;
              else location.hash = "#/navegador";
            }}
          />
          <div className="foto">
            <FotoAba api={api} p={p} d={d} legenda={LEG_LOGIN} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A linha do rodapé da barra lateral ("Navegador: perfil da Alice"). */
export function estadoDoNavegador(
  r: ResumoNavegador | null,
  peca: PecaNavegador | null = null,
): { tom: "ok" | "warn" | "bad" | "neutro"; linha: string } | null {
  // o ponto do rodapé segue a linha de Conectores (canvas "Alice: navegador no app", Navegador em Conectores)
  const p = estadoDaPeca(peca, r);
  if (p?.qual === "baixando") return { tom: "neutro", linha: "Navegador: baixando" };
  if (p?.qual === "ligando") return { tom: "neutro", linha: "Navegador: ligando" };
  if (p?.qual === "religando") return { tom: "warn", linha: `Navegador: religando, ${p.tentativa} de ${p.de}` };
  if (p?.qual === "nao_religou") return { tom: "bad", linha: "Navegador: não religou" };
  if (p?.qual === "falta_chrome") return { tom: "warn", linha: "Navegador: falta o Chrome" };
  if (p?.qual === "instalando_chrome") return { tom: "neutro", linha: "Navegador: instalando o Chrome" };
  if (p?.qual === "senha_chrome") return { tom: "warn", linha: "Navegador: falta a sua senha" };
  if (p?.qual === "nao_instalou_chrome") return { tom: "bad", linha: "Navegador: não instalou o Chrome" };
  if (p?.qual === "versao") return { tom: "warn", linha: `Navegador: a ${versaoCurta(p.para)} espera você` };
  if (!r?.instalado || p?.qual === "disponivel") return null;
  if (!r.online) return { tom: "neutro", linha: "Navegador desligado" };
  if (r.parado) return { tom: "bad", linha: "Navegador parado" };
  if (r.modo === "extensao")
    return r.conexao.estado === "conectando"
      ? { tom: "warn", linha: "Navegador: aprove no seu Chrome" }
      : { tom: "ok", linha: "Navegador: seu Chrome" };
  return { tom: "ok", linha: "Navegador: perfil da Alice" };
}
