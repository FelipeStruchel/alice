import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type ApiAlice, type Conector, dia } from "../nucleo";
import { useConfirmar } from "./dialogo";
import { Calendario, Confere, Escudo, IconeGoogle, Info, Olho, Pessoas, Voltar } from "./icones";

type Props = { api: ApiAlice; anunciar: (t: string) => void; aoAtualizar: (c: Conector[]) => void };

/** O CSS destas telas fica num arquivo à parte, carregado só quando uma delas abre (o app.css aprovado não muda). */
function useEstiloConectores() {
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="conectores"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "conectores.css";
    l.dataset.estilo = "conectores";
    document.head.append(l);
  }, []);
}

const DESCRICAO: Record<string, string> = {
  "google-agenda": "Para a Alice marcar lembretes e compromissos na sua agenda e saber o que você já tem marcado.",
};

function quando(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(hoje.getTime() - 86400000);
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === hoje.toDateString()) return `hoje ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `ontem ${hora}`;
  return `${dia(iso)} ${hora}`;
}

const rotuloAviso = (m: number) => (m >= 1440 ? `${m / 1440} dia` : m >= 60 ? `${m / 60} h` : `${m} min`);

/**
 * Abre a página do Google numa aba nova. A aba abre já no clique (o navegador só deixa abrir janela no gesto
 * da pessoa) e recebe o endereço quando a API responde.
 */
function abrirAba(): Window | null {
  const w = window.open("", "_blank");
  if (w) w.opener = null;
  return w;
}

// --- Conectores --------------------------------------------------------------------------------

export function TelaConectores({ api, anunciar, aoAtualizar }: Props) {
  useEstiloConectores();
  const [lista, setLista] = useState<Conector[] | { erro: string } | null>(null);

  useEffect(() => {
    api.conectores().then(
      (l) => {
        setLista(l);
        aoAtualizar(l);
      },
      (e) => setLista({ erro: (e as Error).message }),
    );
  }, [api, aoAtualizar]);

  async function conectar(c: Conector) {
    const aba = abrirAba();
    try {
      const r = await api.conectar(c.nome);
      if (aba && r.url) aba.location.href = r.url;
      anunciar("Continue no navegador.");
    } catch (e) {
      aba?.close();
      anunciar(`Não consegui começar: ${(e as Error).message}`);
    }
    location.hash = `#/conectores/${c.nome}`;
  }

  return (
    <div className="pagina">
      <div className="pagina-conectores">
        <h1>Conectores</h1>
        <p className="lide">
          O que a Alice pode usar fora do PC. Cada um liga e desliga aqui, e o que fala em seu nome passa pela fila de
          aprovação.
        </p>
        {lista && "erro" in lista && <p className="msg-form ruim">{`Não consegui abrir: ${lista.erro}`}</p>}
        {Array.isArray(lista) && (
          <ul className="conectores">
            {lista.map((c) => (
              <li key={c.nome}>
                <span className="icone">
                  <Calendario />
                </span>
                <div className="info">
                  <div className="titulo">
                    <h2>{c.titulo}</h2>
                    <Selo c={c} />
                  </div>
                  <p>{DESCRICAO[c.nome] ?? ""}</p>
                </div>
                <AcaoDaLista c={c} conectar={() => conectar(c)} />
              </li>
            ))}
          </ul>
        )}
        <p className="nota-rodape">
          <Info />
          <span>
            Para conectar a agenda, você só escolhe a conta no Google e aceita. Não precisa de chave nem de senha.
          </span>
        </p>
      </div>
    </div>
  );
}

function Selo({ c }: { c: Conector }) {
  if (c.situacao === "conectado") return <span className="selo bom">Conectado</span>;
  if (c.situacao === "reconectar") return <span className="selo atencao">Precisa conectar de novo</span>;
  return <span className="selo">Desconectado</span>;
}

function AcaoDaLista({ c, conectar }: { c: Conector; conectar: () => void }) {
  if (c.situacao === "conectado")
    return (
      <a className="btn sec" href={`#/conectores/${c.nome}`}>
        Abrir
      </a>
    );
  // Sem o app registrado no Google ainda não dá para abrir o login: a tela do conector explica o passo do dono.
  if (c.situacao === "sem_cliente")
    return (
      <a className="btn" href={`#/conectores/${c.nome}`}>
        <IconeGoogle />
        {`Conectar ${c.titulo}`}
      </a>
    );
  return (
    <button className="btn" type="button" onClick={conectar}>
      <IconeGoogle />
      {c.situacao === "reconectar" ? "Conectar de novo" : `Conectar ${c.titulo}`}
    </button>
  );
}

// --- Google Agenda -----------------------------------------------------------------------------

export function TelaGoogleAgenda({ api, anunciar, aoAtualizar, nome }: Props & { nome: string }) {
  useEstiloConectores();
  const confirmar = useConfirmar();
  const [c, setC] = useState<Conector | { erro: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const url = useRef<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      const novo = await api.conector(nome);
      setC(novo);
      api.conectores().then(aoAtualizar, () => {});
      return novo;
    } catch (e) {
      setC({ erro: (e as Error).message });
      return null;
    }
  }, [api, nome, aoAtualizar]);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  const aguardando = c !== null && "nome" in c && c.conexao.fase === "aguardando";

  // Desconectado sem nada em andamento: o lugar de conectar é a lista (como no design aprovado).
  useEffect(() => {
    if (c && "nome" in c && c.situacao === "desconectado" && c.conexao.fase === "nenhuma")
      location.hash = "#/conectores";
  }, [c]);

  // Enquanto a pessoa está no Google, acompanha a volta.
  useEffect(() => {
    if (!aguardando) return;
    const t = setInterval(async () => {
      try {
        const r = await api.conexaoConector(nome);
        if (r.fase === "conectado") {
          anunciar(`${nome === "google-agenda" ? "Google Agenda" : nome} conectado.`);
          recarregar();
        } else if (r.fase !== "aguardando") recarregar();
      } catch {
        /* tenta de novo no próximo ciclo */
      }
    }, 1500);
    return () => clearInterval(t);
  }, [api, nome, aguardando, anunciar, recarregar]);

  async function conectar() {
    const aba = abrirAba();
    setOcupado(true);
    setAviso(null);
    try {
      const r = await api.conectar(nome);
      url.current = r.url ?? null;
      if (aba && r.url) aba.location.href = r.url;
      else aba?.close();
      anunciar("Continue no navegador.");
      await recarregar();
    } catch (e) {
      aba?.close();
      setAviso(`Não consegui começar: ${(e as Error).message}`);
    } finally {
      setOcupado(false);
    }
  }

  async function cancelar() {
    await api.cancelarConexao(nome).catch(() => {});
    url.current = null;
    await recarregar();
  }

  async function desconectar(titulo: string) {
    const sim = await confirmar({
      titulo: `Desconectar o ${titulo}?`,
      texto:
        "A Alice para de marcar e de ver a sua agenda. O acesso sai do cofre deste PC e o Google é avisado. Os eventos que ela já criou continuam na agenda.",
      rotuloSim: "Desconectar",
      rotuloNao: "Manter",
      perigo: true,
    });
    if (!sim) return;
    try {
      await api.desconectar(nome);
      anunciar(`${titulo} desconectado.`);
      location.hash = "#/conectores";
    } catch (e) {
      setAviso(`Não consegui desconectar: ${(e as Error).message}`);
    }
  }

  async function mudarAviso(m: number) {
    try {
      setC(await api.preferenciasConector(nome, { lembrete_minutos: m }));
      anunciar(`Aviso padrão: ${rotuloAviso(m)} antes.`);
    } catch (e) {
      setAviso(`Não consegui mudar o aviso: ${(e as Error).message}`);
    }
  }

  const voltar = (
    <a className="voltar" href="#/conectores">
      <Voltar />
      Conectores
    </a>
  );
  if (!c || "erro" in c)
    return (
      <div className="pagina">
        <div className="pagina-conectores">
          {voltar}
          <h1>Google Agenda</h1>
          {c && <p className="msg-form ruim">{`Não consegui abrir: ${c.erro}`}</p>}
        </div>
      </div>
    );

  const erroConexao = c.conexao.fase === "erro" ? (c.conexao.erro ?? "") : null;
  const falhou = erroConexao !== null && c.situacao !== "conectado";
  if (!aguardando && !falhou && c.situacao === "desconectado") return null; // o efeito acima leva à lista
  let situacao: React.ReactNode;
  if (aguardando) {
    situacao = (
      <Situacao
        ponto="andando"
        titulo="Continue no navegador"
        texto="Abri a página de login do Google numa aba nova deste PC. Assim que você aceitar, a Alice termina sozinha. O pedido vale por 10 minutos."
      >
        {url.current ? (
          <a className="btn sec" href={url.current} target="_blank" rel="noopener noreferrer">
            Abrir o Google de novo
          </a>
        ) : (
          <button className="btn sec" type="button" onClick={conectar} disabled={ocupado}>
            Abrir o Google de novo
          </button>
        )}
        <button className="btn texto-perigo" type="button" onClick={cancelar}>
          Cancelar
        </button>
      </Situacao>
    );
  } else if (falhou) {
    situacao = (
      <Situacao
        ponto="erro"
        titulo="Não conectado"
        texto={`${frase(erroConexao)}, então nada foi conectado e nada ficou guardado.`}
      >
        <button className="btn" type="button" onClick={conectar} disabled={ocupado}>
          <IconeGoogle />
          Tentar de novo
        </button>
        <a className="btn sec" href="#/conectores">
          Voltar aos conectores
        </a>
      </Situacao>
    );
  } else if (c.situacao === "conectado") {
    situacao = (
      <Situacao
        ponto="bom"
        titulo="Conectado"
        texto={`${c.conta ? `Conta ${c.conta}, desde` : "Desde"} ${quando(c.conectado_em)}. O acesso se renova sozinho.`}
      >
        <button className="btn texto-perigo" type="button" onClick={() => desconectar(c.titulo)}>
          Desconectar
        </button>
      </Situacao>
    );
  } else if (c.situacao === "reconectar") {
    situacao = (
      <Situacao
        ponto="atencao"
        titulo="Precisa conectar de novo"
        texto={`O Google não aceitou mais o acesso${c.conta ? ` da conta ${c.conta}` : ""}. Isso acontece quando você remove a Alice em “Apps com acesso à sua conta” ou troca a senha do Google.`}
      >
        <button className="btn" type="button" onClick={conectar} disabled={ocupado}>
          <IconeGoogle />
          Conectar de novo
        </button>
        <button className="btn texto-perigo" type="button" onClick={() => desconectar(c.titulo)}>
          Desconectar
        </button>
      </Situacao>
    );
  } else {
    situacao = (
      <Situacao
        ponto="parado"
        titulo="Falta registrar o app da Alice no Google"
        texto="É um passo do dono da Alice, feito uma vez. Ele identifica o app, não a sua conta. Depois, conectar é só escolher a conta e aceitar."
      />
    );
  }

  return (
    <div className="pagina">
      <div className="pagina-conectores">
        {voltar}
        <h1>Google Agenda</h1>
        <p className="lide">
          {aguardando || falhou
            ? "Conectando com a sua conta Google."
            : "A Alice marca na sua agenda o que você pedir para lembrar."}
        </p>
        {situacao}
        {aviso && (
          <p className="msg-form ruim" role="status">
            {aviso}
          </p>
        )}
        {c.situacao === "sem_cliente" && !aguardando && !falhou && <ComoRegistrar />}
        {falhou && (
          <div className="aviso-info" role="note">
            <Info />
            <div>
              <strong>Outros motivos que aparecem aqui:</strong> a permissão da agenda ficou desmarcada na tela do
              Google, o pedido passou de 10 minutos ou o Google não respondeu. A frase de cima sempre diz qual foi.
            </div>
          </div>
        )}
        {aguardando && <PedidoDoGoogle />}
        {c.situacao === "reconectar" && !aguardando && !falhou && (
          <div className="aviso-info" role="note">
            <Info />
            <div>
              <strong>Enquanto isso:</strong> a Alice não marca nem lê a sua agenda. Se você pedir um lembrete, ela
              avisa que não conseguiu e guarda o pedido para marcar quando voltar.
            </div>
          </div>
        )}
        {!aguardando && !falhou && c.situacao === "conectado" && <Regras />}
        {!aguardando && c.situacao === "conectado" && (
          <section className="bloco-conector">
            <h2>Como a Alice marca</h2>
            <div className="ajustes">
              <div>
                <div>
                  <strong>Agenda</strong>
                  <small>Onde entram os eventos novos</small>
                </div>
                <span className="valor">
                  {c.preferencias.calendario === "primary" ? "Principal" : c.preferencias.calendario}
                </span>
              </div>
              <div>
                <div>
                  <strong id="rotulo-aviso">Aviso antes do evento</strong>
                  <small>Quando você não disser outro</small>
                </div>
                <fieldset className="segmentos" aria-labelledby="rotulo-aviso">
                  {c.lembretes_possiveis.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={c.preferencias.lembrete_minutos === m}
                      onClick={() => mudarAviso(m)}
                    >
                      {rotuloAviso(m)}
                    </button>
                  ))}
                </fieldset>
              </div>
              <div>
                <div>
                  <strong>Fuso</strong>
                  <small>Horários que você fala sem dizer o fuso</small>
                </div>
                <span className="valor">
                  {c.preferencias.fuso === "America/Sao_Paulo" ? "São Paulo" : c.preferencias.fuso}
                </span>
              </div>
            </div>
          </section>
        )}
        {!aguardando && !falhou && (c.situacao === "conectado" || c.situacao === "reconectar") && (
          <section className="bloco-conector">
            <h2>O que a Alice fez na agenda</h2>
            <ul className="atividade">
              {c.atividade.length ? (
                c.atividade.map((a) => (
                  <li key={`${a.em}-${a.texto}`}>
                    <span className="quando">{quando(a.em)}</span>
                    <span>{a.texto}</span>
                  </li>
                ))
              ) : (
                <li>
                  <span className="vazio-lista">
                    Nada ainda. Peça na conversa, por exemplo: me lembra do dentista dia 23 às 14h.
                  </span>
                </li>
              )}
            </ul>
          </section>
        )}
        <OndeFica />
      </div>
    </div>
  );
}

/** A frase da falha, do jeito que a tela mostra ("Você não aceitou na página do Google"). */
function frase(erro: string): string {
  if (erro.includes("não aceitou")) return "Você não aceitou na página do Google";
  if (erro.includes("permissão")) return "A permissão da agenda ficou desmarcada na tela do Google";
  if (erro.includes("venceu")) return "O pedido passou de 10 minutos";
  if (erro === "cancelado") return "Você cancelou o pedido";
  return `Não deu certo: ${erro}`;
}

function ComoRegistrar() {
  return (
    <section className="pedido-google">
      <h2>Como registrar (uma vez, uns 5 minutos)</h2>
      <ol>
        <li>No Google Cloud, crie o app da Alice no modo Pessoal e ative a API do Google Agenda.</li>
        <li>Baixe o arquivo do cliente.</li>
        <li>
          No terminal do PC: <code>alice-conexao registrar-cliente google arquivo.json</code>
        </li>
      </ol>
      <p>O passo a passo completo está em docs/conectores.md. Depois disso, o botão Conectar aparece aqui.</p>
    </section>
  );
}

function Situacao({
  ponto,
  titulo,
  texto,
  children,
}: {
  ponto: "bom" | "atencao" | "andando" | "parado" | "erro";
  titulo: string;
  texto: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="situacao-conector" aria-labelledby="situacao-conector">
      <span className={`ponto ${ponto}`} aria-hidden="true" />
      <div className="info">
        <h2 id="situacao-conector">{titulo}</h2>
        <p>{texto}</p>
      </div>
      {children && <div className="acoes-conector">{children}</div>}
    </section>
  );
}

function Regras() {
  return (
    <section className="bloco-conector">
      <h2>O que a Alice pode fazer</h2>
      <ul className="regras">
        <li>
          <span className="verde">
            <Confere />
          </span>
          <div>
            <strong>Criar eventos só seus, sem perguntar</strong>
            <small>
              Ex.: “me lembra do dentista dia 23 às 14h”. O evento entra na sua agenda com aviso no celular do Google.
            </small>
          </div>
        </li>
        <li>
          <span className="azul">
            <Olho />
          </span>
          <div>
            <strong>Ver os seus eventos</strong>
            <small>Para responder “o que tenho amanhã?” e não marcar nada em cima de outra coisa.</small>
          </div>
        </li>
        <li>
          <span className="ambar">
            <Pessoas />
          </span>
          <div>
            <strong>Convidar outras pessoas só com o seu sim</strong>
            <small>
              Convite é falar em seu nome: vira um pedido na fila de aprovação e só sai depois que você aprova.
            </small>
          </div>
        </li>
      </ul>
    </section>
  );
}

function PedidoDoGoogle() {
  return (
    <section className="pedido-google">
      <h2>O que o Google vai pedir</h2>
      <p>
        Uma única permissão: <strong>ver, criar, alterar e apagar eventos nas agendas que você possui</strong>. A Alice
        não pede acesso a e-mail, contatos, Drive nem às agendas de outras pessoas que você só acompanha.
      </p>
      <ol>
        <li>Escolha a sua conta.</li>
        <li>
          Toque em <strong>Continuar</strong> para dar a permissão.
        </li>
        <li>Pronto: a página diz que pode fechar, e esta tela muda sozinha.</li>
      </ol>
    </section>
  );
}

function OndeFica() {
  return (
    <section className="onde-fica">
      <h2>
        <Escudo />
        Onde fica o acesso
      </h2>
      <ul>
        <li>Você entra no próprio site do Google. A Alice nunca vê a sua senha.</li>
        <li>A chave de acesso que o Google devolve fica cifrada no cofre deste PC e se renova sozinha.</li>
        <li>O seu servidor e o celular nunca recebem a chave, só o que você pede para ver.</li>
      </ul>
    </section>
  );
}
