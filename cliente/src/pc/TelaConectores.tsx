import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  ateInteiro,
  type Conector,
  type ConectorFora,
  dadosNav,
  dia,
  diaRelativo,
  type EstadoPecaNav,
  estadoDaPeca,
  frasesDaQueda,
  horaDe,
  horaSemZero,
  MB,
  MEXER,
  type PainelMexer,
  type PecaNavegador,
  type Pedido,
  type QuedaConector,
  type ResumoNavegador,
  type ResumoWhatsApp,
  resumoDasRegras,
  siteCurto,
  tituloDaAcao,
  type VistoDeFora,
  versaoCurta,
} from "../nucleo";
import { useConfirmar } from "./dialogo";
import { CaiuEParou, DialogoDeFora, ligarDeNovo, ligarOlhado, pegarOlhado } from "./ferramentas/DeFora";
import { useEstiloFerramentas } from "./ferramentas/pecas";
import { Confere, Escudo, IconeGoogle, Info, Olho, Pessoas, Voltar } from "./icones";
import { Barra, useEstiloPecaNavegador, usePecaNavegador } from "./NavegadorPeca";
import { Ic } from "./pecas";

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
  "google-agenda": "Para a Alice marcar compromissos na sua agenda e saber o que você já tem marcado.",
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

type Tom = "ok" | "warn" | "bad" | "neutro" | "andando";
type Letra = { letra: string; cor: "verde" | "indigo" | "azul" | "cinza" };
/** Uma linha de Ligados, no desenho do canvas "Alice: conectores" (e a do Navegador, do canvas do navegador). */
type LinhaLigada = {
  chave: string;
  marca: Letra;
  titulo: string;
  sub: React.ReactNode;
  estado: { tom: Tom; texto: string };
  acoes: React.ReactNode;
};

const MARCA_GOOGLE: Letra = { letra: "A", cor: "azul" };
const MARCA: Record<string, Letra> = { "google-agenda": MARCA_GOOGLE };
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

const MARCA_MEXER: Letra = { letra: "P", cor: "azul" };
/** A linha do Mexer no PC: quantas pastas ela vê e se o PC inteiro está ligado. */
export function linhaDoMexer(m: PainelMexer): LinhaLigada {
  const pastas = m.pastas.length
    ? plural(m.pastas.length, "pasta liberada", "pastas liberadas")
    : "Nenhuma pasta liberada";
  return {
    chave: MEXER,
    marca: MARCA_MEXER,
    titulo: "Mexer no PC",
    sub: `${pastas} · PC inteiro ${m.inteiro.ligado ? `ligado ${ateInteiro(m.inteiro)}` : "desligado"}`,
    estado: !m.ligado
      ? { tom: "neutro", texto: "Desligado" }
      : m.inteiro.ligado
        ? { tom: "warn", texto: "PC inteiro ligado" }
        : { tom: "ok", texto: "Pronto" },
    acoes: <a href="#/conectores/mexer">Abrir</a>,
  };
}

/** A linha do WhatsApp em Ligados: o estado da conexão e as conversas ligadas. */
export function linhaDoZap(z: ResumoWhatsApp): LinhaLigada | null {
  if (!z.configurado) return null;
  const estado: LinhaLigada["estado"] =
    z.conexao === "conectado"
      ? z.pausado
        ? { tom: "warn", texto: "Leitura pausada" }
        : { tom: "ok", texto: "Conectado" }
      : z.conexao === "vincular"
        ? { tom: "warn", texto: "Vincular de novo" }
        : z.conexao === "parado"
          ? { tom: "bad", texto: "Parado" }
          : { tom: "neutro", texto: "Desvinculado" };
  return {
    chave: "whatsapp",
    marca: { letra: "W", cor: "verde" },
    titulo: "WhatsApp",
    sub: `Seu número · ${plural(z.ligadas, "conversa ligada", "conversas ligadas")}`,
    estado,
    acoes: <a href="#/whatsapp">Abrir</a>,
  };
}

/**
 * A linha do Navegador em Ligados (canvas "Alice: navegador no app", seção "Navegador em Conectores"). Os estados
 * da peça (baixando, ligando, religando, não religou, falta o Chrome, versão nova) vêm do supervisor e passam na
 * frente; depois vêm os de sempre: parado por você, ação esperando o seu sim, aprovar no seu Chrome e pronto.
 */
export function linhaDoNavegador(
  r: ResumoNavegador,
  pedidos: Pedido[],
  retomar: () => void,
  peca: EstadoPecaNav | null = null,
  cancelar: () => void = () => {},
): LinhaLigada | null {
  const base = { chave: "navegador", marca: { letra: "N", cor: "indigo" } as Letra, titulo: "Navegador" };
  const abrir = <a href="#/navegador">Abrir</a>;
  if (peca && peca.qual !== "disponivel") {
    const linha = linhaDaPeca(peca, cancelar);
    if (linha) return { ...base, ...linha };
  }
  if (!r.instalado || peca?.qual === "disponivel") return null;
  if (!r.online)
    return {
      ...base,
      sub: "Sem ele, a Alice não abre sites.",
      estado: { tom: "neutro", texto: "Desligado" },
      acoes: abrir,
    };
  if (r.parado)
    return {
      ...base,
      sub: "Ela não abre nem clica em nada até você retomar.",
      estado: { tom: "neutro", texto: "Parado por você" },
      acoes: (
        <>
          <button type="button" className="como-link" onClick={retomar}>
            Retomar
          </button>
          {abrir}
        </>
      ),
    };
  const esperando = pedidos.filter((p) => p.tipo === "navegador" && p.aba === "pendentes");
  if (esperando.length) {
    const d = dadosNav(esperando[0]);
    const sub = d ? `${tituloDaAcao(d)}${d.dominio ? ` em ${siteCurto(d.dominio)}` : ""}` : "Uma ação no navegador";
    return {
      ...base,
      sub: esperando.length === 1 ? sub : `${sub} e mais ${esperando.length - 1}`,
      estado: {
        tom: "warn",
        texto: esperando.length === 1 ? "1 ação espera seu sim" : `${esperando.length} ações esperam seu sim`,
      },
      acoes:
        esperando.length === 1 ? (
          <a href={`#/aprovacoes/n/${encodeURIComponent(esperando[0].id)}`}>Ver pedido</a>
        ) : (
          <a href="#/aprovacoes">Ver pedidos</a>
        ),
    };
  }
  if (r.modo === "extensao")
    return {
      ...base,
      sub: "Seu Chrome, grupo de abas “Alice”",
      estado:
        r.conexao.estado === "conectando"
          ? { tom: "warn", texto: "Aprove no seu Chrome" }
          : { tom: "ok", texto: "Pronto" },
      acoes: abrir,
    };
  const livres = r.config ? Object.values(r.config.sites).filter((n) => n === "livre").length : null;
  return {
    ...base,
    sub: `Abre o Chrome dela quando uma tarefa pede${livres === null ? "" : ` · ${plural(livres, "site liberado", "sites liberados")}`}`,
    estado: { tom: "ok", texto: "Pronto" },
    acoes: abrir,
  };
}

/** Os estados da peça na linha do Navegador. */
function linhaDaPeca(p: EstadoPecaNav, cancelar: () => void): Omit<LinhaLigada, "chave" | "marca" | "titulo"> | null {
  switch (p.qual) {
    case "baixando":
      return {
        sub: (
          <>
            {`Navegador da Alice ${p.versao}, do catálogo da Alice`}
            <span className="andamento">
              <Barra feito={p.baixado} total={p.total} />
            </span>
          </>
        ),
        estado: { tom: "andando", texto: "Baixando" },
        acoes: (
          <button type="button" className="como-link perigo" onClick={cancelar}>
            Cancelar
          </button>
        ),
      };
    case "ligando":
      return {
        sub:
          p.fase === "abrindo" ? "Abrindo o Chrome da Alice pela primeira vez" : "Testando: abrir e fechar uma página",
        estado: { tom: "andando", texto: "Ligando" },
        acoes: <a href="#/conectores/navegador">Abrir</a>,
      };
    case "religando": {
      const h = horaDe(p.caiu);
      return {
        sub: `Parou${h ? ` às ${h}` : ""}. A Alice religa sozinha.`,
        estado: { tom: "andando", texto: `Religando, ${p.tentativa} de ${p.de}` },
        acoes: <a href="#/navegador">Abrir</a>,
      };
    }
    case "nao_religou": {
      const h = horaDe(p.caiu);
      return {
        sub: `Tentei religar ${p.de} vezes${h ? ` desde ${h}` : ""}. Sem ele, a Alice não abre sites.`,
        estado: { tom: "bad", texto: "Não religou" },
        acoes: <a href="#/navegador">Ver o que houve</a>,
      };
    }
    case "falta_chrome":
      return {
        sub: "Não achei o Chrome neste computador.",
        estado: { tom: "warn", texto: "Falta o Chrome" },
        acoes: <a href="#/conectores/navegador/chrome">Resolver</a>,
      };
    case "instalando_chrome":
      return {
        sub: `Instalando o Chrome, ${MB(p.baixado)} de ${MB(p.total)} MB`,
        estado: { tom: "andando", texto: "Instalando o Chrome" },
        acoes: <a href="#/conectores/navegador/chrome">Abrir</a>,
      };
    case "senha_chrome":
      return {
        sub: "O computador pede a sua senha para terminar de instalar o Chrome.",
        estado: { tom: "warn", texto: "Falta a sua senha no PC" },
        acoes: <a href="#/conectores/navegador/chrome">Abrir</a>,
      };
    case "nao_instalou_chrome":
      return {
        sub: "Nada ficou pela metade. Dá para tentar de novo ou usar outro jeito.",
        estado: { tom: "bad", texto: "Não instalou o Chrome" },
        acoes: <a href="#/conectores/navegador/chrome">Resolver</a>,
      };
    case "versao":
      return {
        sub: `Segue na ${p.versao}, que funciona normalmente.`,
        estado: { tom: "warn", texto: `A ${versaoCurta(p.para)} espera você` },
        acoes: <a href="#/conectores/navegador/atualizacao">Ver o que mudou</a>,
      };
    default:
      return null;
  }
}

export function TelaConectores({ api, anunciar, aoAtualizar }: Props) {
  useEstiloConectores();
  useEstiloPecaNavegador();
  useEstiloFerramentas();
  const [lista, setLista] = useState<Conector[] | { erro: string } | null>(null);
  const [zap, setZap] = useState<ResumoWhatsApp | null>(null);
  const [mexer, setMexer] = useState<PainelMexer | null>(null);
  const [nav, setNav] = useState<ResumoNavegador | null>(null);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const { peca, agir } = usePecaNavegador(api, nav);
  const [liberadas, setLiberadas] = useState<number | null>(null);
  const [deFora, setDeFora] = useState<ConectorFora[]>([]);
  const [visto, setVisto] = useState<VistoDeFora | null>(null);

  const lerPlugins = useCallback(() => {
    api.conectores().then(
      (l) => {
        setLista(l);
        aoAtualizar(l);
      },
      (e) => setLista({ erro: (e as Error).message }),
    );
    api.conectoresDeFora().then(setDeFora, () => setDeFora([]));
  }, [api, aoAtualizar]);

  useEffect(() => {
    setVisto(pegarOlhado()); // veio de "Adicionar um conector": o que ele oferece abre por cima
  }, []);
  useEffect(() => {
    lerPlugins();
    api.regrasDela().then(
      (r) => setLiberadas(r.regras.length),
      () => setLiberadas(null),
    );
    // WhatsApp e Navegador entram na lista quando existem neste PC; sem eles, a lista fica só com os plugins.
    api.whatsapp().then(setZap, () => setZap(null));
    api.navegador().then(setNav, () => setNav(null));
    api.painelMexer().then(setMexer, () => setMexer(null));
    api.aprovacoes("pendentes").then(
      (l) => setPedidos(l.itens),
      () => setPedidos([]),
    );
  }, [api, lerPlugins]);

  // um conector que caiu volta sozinho: a linha acompanha
  const caido = (Array.isArray(lista) ? lista : []).some((c) => c.queda) || deFora.some((c) => c.queda);
  useEffect(() => {
    if (!caido) return;
    const t = setInterval(lerPlugins, 5000);
    return () => clearInterval(t);
  }, [caido, lerPlugins]);

  /** A linha de um conector que caiu: religando sozinho ou desligado por falha. */
  const comQueda = (id: string, q: QuedaConector, abrir: string): Pick<LinhaLigada, "sub" | "estado" | "acoes"> => ({
    sub: frasesDaQueda(q).linha,
    estado: { tom: q.desligado ? "bad" : "andando", texto: frasesDaQueda(q).estado },
    acoes: q.desligado ? (
      <button
        className="btn sec pequeno"
        type="button"
        onClick={async () => {
          await ligarDeNovo(api, id, anunciar);
          lerPlugins();
        }}
      >
        Ligar de novo
      </button>
    ) : (
      <a href={abrir}>Abrir</a>
    ),
  });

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

  async function cancelarDownload() {
    try {
      await agir("cancelar");
      anunciar("Cancelado. O que já tinha baixado foi apagado.");
    } catch (e) {
      anunciar(`Não consegui cancelar: ${(e as Error).message}`);
    }
  }

  async function ligarNavegador(p: PecaNavegador) {
    if (!p.instalada) {
      location.hash = "#/conectores/navegador"; // a tela de antes de ligar, com o que ele pode fazer
      return;
    }
    try {
      await agir("ligar"); // você já desligou uma vez: liga na hora, sem tela
      anunciar("Ligando o navegador.");
    } catch (e) {
      anunciar(`Não consegui ligar: ${(e as Error).message}`);
    }
  }

  async function retomar() {
    try {
      setNav(await api.retomarNavegador());
      anunciar("Navegador retomado.");
    } catch (e) {
      anunciar(`Não consegui retomar: ${(e as Error).message}`);
    }
  }

  const plugins = Array.isArray(lista) ? lista : [];
  const ligados: LinhaLigada[] = [];
  if (mexer?.ligado || mexer?.pastas.length) ligados.push(linhaDoMexer(mexer));
  const z = zap && linhaDoZap(zap);
  if (z) ligados.push(z);
  const estPeca = estadoDaPeca(peca, nav);
  const n = nav && linhaDoNavegador(nav, pedidos, retomar, estPeca, () => cancelarDownload());
  if (n) ligados.push(n);
  for (const c of plugins) {
    if (c.situacao === "conectado")
      ligados.push({
        chave: c.nome,
        marca: MARCA[c.nome] ?? { letra: c.titulo.slice(0, 1), cor: "cinza" },
        titulo: c.titulo,
        sub: c.conta ? `Sua conta Google · ${c.conta}` : "Sua conta Google",
        estado: { tom: "ok", texto: "Conectado" },
        acoes: <a href={`#/conectores/${c.nome}`}>Abrir</a>,
        ...(c.queda ? comQueda(c.nome, c.queda, `#/conectores/${c.nome}`) : {}),
      });
    else if (c.situacao === "reconectar")
      ligados.push({
        chave: c.nome,
        marca: MARCA[c.nome] ?? { letra: c.titulo.slice(0, 1), cor: "cinza" },
        titulo: c.titulo,
        sub: c.conta ? `Sua conta Google · ${c.conta}` : "Sua conta Google",
        estado: { tom: "bad", texto: "Precisa reconectar" },
        acoes: (
          <button className="btn sec pequeno" type="button" onClick={() => conectar(c)}>
            Reconectar
          </button>
        ),
      });
  }
  for (const c of deFora) {
    const abrir = `#/conectores/fora/${encodeURIComponent(c.id)}`;
    ligados.push({
      chave: `fora-${c.id}`,
      marca: { letra: c.titulo.slice(0, 1).toUpperCase(), cor: "cinza" },
      titulo: c.titulo,
      sub: "Fora do catálogo. Sempre pergunta.",
      estado: { tom: "ok", texto: "Pronto" },
      acoes: <a href={abrir}>Abrir</a>,
      ...(c.queda ? comQueda(c.id, c.queda, abrir) : {}),
      ...(c.mudou
        ? {
            sub: "Os arquivos dele mudaram. Parei de usar até você conferir de novo.",
            estado: { tom: "warn" as Tom, texto: "Mudou" },
            acoes: <a href={abrir}>Conferir</a>,
          }
        : {}),
    });
  }
  const disponiveis = plugins.filter((c) => c.situacao === "desconectado");
  const navDisponivel = estPeca?.qual === "disponivel" && peca ? { e: estPeca, p: peca } : null;
  const mexerDisponivel = !!mexer && !mexer.ligado && !mexer.pastas.length;
  const nDisponiveis = disponiveis.length + (navDisponivel ? 1 : 0) + (mexerDisponivel ? 1 : 0);

  return (
    <div className="pagina fe">
      <div className="pagina-conectores larga">
        <h1>Conectores</h1>
        <p className="lide">
          O que a Alice alcança fora da conversa. Você liga, desliga e escolhe o que cada um pode fazer.
        </p>
        {liberadas !== null && (
          <div className="fe-atalhos">
            <a href="#/conectores/regras">
              <span className="marca">
                <Ic n="shield" t={21} e="1.9" />
              </span>
              <span className="txt">
                <span className="t">O que ela faz sem perguntar</span>
                <span className="s">{resumoDasRegras(liberadas)}</span>
              </span>
              <span className="seta">
                <Ic n="direita" t={18} e="2" />
              </span>
            </a>
            <a href="#/conectores/historico">
              <span className="marca">
                <Ic n="historico" t={21} e="1.9" />
              </span>
              <span className="txt">
                <span className="t">Tudo o que a Alice fez</span>
                <span className="s">Cada ação, quando foi e quem pediu.</span>
              </span>
              <span className="seta">
                <Ic n="direita" t={18} e="2" />
              </span>
            </a>
          </div>
        )}
        {lista && "erro" in lista && <p className="msg-form ruim">{`Não consegui abrir: ${lista.erro}`}</p>}
        {ligados.length > 0 && (
          <section className="secao-con" aria-label="Ligados">
            <div className="cab-secao">
              <h2>Ligados</h2>
              <span>{ligados.length}</span>
            </div>
            <ul className="ligados">
              {ligados.map((l) => (
                <li key={l.chave}>
                  <Marca m={l.marca} />
                  <div className="info">
                    <div className="nome">{l.titulo}</div>
                    <div className="sub">{l.sub}</div>
                  </div>
                  <div className="estado-linha">
                    <span className={`ponto-estado ${l.estado.tom}`}>
                      <i aria-hidden="true" />
                      {l.estado.texto}
                    </span>
                  </div>
                  <div className="acoes-linha">{l.acoes}</div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {nDisponiveis > 0 && (
          <section className="secao-con" aria-label="Disponíveis">
            <div className="cab-secao">
              <h2>Disponíveis</h2>
              <span>{`${nDisponiveis} no catálogo`}</span>
            </div>
            <div className="disponiveis">
              {mexerDisponivel && (
                <article>
                  <div className="topo">
                    <Marca m={MARCA_MEXER} pequena />
                    <h3>Mexer no PC</h3>
                  </div>
                  <p className="desc">
                    Acha, organiza e escreve arquivos nas pastas que você escolher. Mudar alguma coisa espera o seu sim.
                  </p>
                  <p className="pede">
                    <Ic n="pc" t={15} e="2" />
                    Só neste computador
                  </p>
                  <div>
                    <a className="btn sec pequeno" href="#/conectores/mexer">
                      Ligar
                    </a>
                  </div>
                </article>
              )}
              {navDisponivel && (
                <article>
                  <div className="topo">
                    <Marca m={{ letra: "N", cor: "indigo" }} pequena />
                    <h3>Navegador</h3>
                  </div>
                  <p className="desc">
                    Abre sites e pesquisa por você numa janela própria do Chrome. Comprar, enviar ou apagar algo espera
                    o seu sim.
                  </p>
                  <p className="pede">
                    <Ic n="pc" t={15} e="2" />
                    {navDisponivel.e.jaAqui
                      ? "Já está neste computador · liga na hora"
                      : `Usa o Chrome deste computador · baixa ${navDisponivel.e.mb} MB`}
                  </p>
                  <div>
                    <button className="btn sec pequeno" type="button" onClick={() => ligarNavegador(navDisponivel.p)}>
                      Ligar
                    </button>
                  </div>
                </article>
              )}
              {disponiveis.map((c) => (
                <article key={c.nome}>
                  <div className="topo">
                    <Marca m={MARCA[c.nome] ?? { letra: c.titulo.slice(0, 1), cor: "cinza" }} pequena />
                    <h3>{c.titulo}</h3>
                  </div>
                  <p className="desc">{DESCRICAO[c.nome] ?? ""}</p>
                  <p className="pede">
                    <Ic n="plug" t={15} e="2" />
                    Sua conta Google
                  </p>
                  <div>
                    <button className="btn sec pequeno" type="button" onClick={() => conectar(c)}>
                      Conectar
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        {liberadas !== null && (
          <div className="fe-pe">
            {peca?.conferido_em && (
              <span className="conferido">
                <Ic n="shield" t={16} e="2" />
                {`Catálogo da Alice, conferido ${diaRelativo(peca.conferido_em)} às ${horaSemZero(peca.conferido_em)}.`}
              </span>
            )}
            <a className="fe-link" href="#/conectores/adicionar">
              Adicionar um conector fora do catálogo
            </a>
          </div>
        )}
      </div>
      {visto && (
        <DialogoDeFora
          v={visto}
          aoFechar={() => setVisto(null)}
          aoLigar={() => {
            const v = visto;
            setVisto(null);
            ligarOlhado(api, v, anunciar);
          }}
        />
      )}
    </div>
  );
}

function Marca({ m, pequena = false }: { m: Letra; pequena?: boolean }) {
  return (
    <span aria-hidden="true" className={`marca-con ${m.cor}${pequena ? " pequena" : ""}`}>
      {m.letra}
    </span>
  );
}

// --- Google Agenda -----------------------------------------------------------------------------

export function TelaGoogleAgenda({ api, anunciar, aoAtualizar, nome }: Props & { nome: string }) {
  useEstiloConectores();
  useEstiloFerramentas();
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
    // Sem o app de login (cópia montada do código), também: a Agenda nem aparece em Conectores.
    if (
      c &&
      "nome" in c &&
      (c.situacao === "sem_cliente" || (c.situacao === "desconectado" && c.conexao.fase === "nenhuma"))
    )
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
    return null; // sem o app de login (cópia montada do código) não há tela: o efeito acima leva à lista
  }

  return (
    <div className="pagina">
      <div className="pagina-conectores">
        {voltar}
        <h1>Google Agenda</h1>
        <p className="lide">
          {aguardando || falhou
            ? "Conectando com a sua conta Google."
            : "A Alice marca compromissos na sua agenda e sabe o que você já tem marcado."}
        </p>
        {situacao}
        {c.queda?.desligado && !aguardando && !falhou && (
          <div className="fe-painel" style={{ marginTop: 28 }}>
            <span className="ponto-estado bad">
              <i aria-hidden="true" />
              Desligado por falha
            </span>
            <CaiuEParou api={api} anunciar={anunciar} id={nome} queda={c.queda} aoLigar={recarregar} />
          </div>
        )}
        {aviso && (
          <p className="msg-form ruim" role="status">
            {aviso}
          </p>
        )}
        {falhou && (
          <div className="aviso-info" role="note">
            <Info />
            <div>
              <strong>Outros motivos que aparecem aqui:</strong> a permissão da agenda ficou desmarcada na tela do
              Google, o pedido passou de 10 minutos ou o Google não respondeu. A frase de cima sempre diz qual foi.
            </div>
          </div>
        )}
        {aguardando && <PedidoDoGoogle aviso={!!c.aviso_nao_verificado} />}
        {c.situacao === "reconectar" && !aguardando && !falhou && (
          <div className="aviso-info" role="note">
            <Info />
            <div>
              <strong>Enquanto isso:</strong> a Alice não marca nem lê a sua agenda. Se você pedir para marcar algo, ela
              avisa que não conseguiu e guarda o pedido. Os lembretes em Avisos continuam funcionando.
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
                    Nada ainda. Peça na conversa, por exemplo: marca o dentista dia 23 às 14h.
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
              Ex.: “marca o dentista dia 23 às 14h”. O evento entra na sua agenda. Para só ser lembrado, diga “me
              lembra”: fica em Avisos.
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

function PedidoDoGoogle({ aviso }: { aviso: boolean }) {
  return (
    <section className="pedido-google">
      <h2>O que o Google vai pedir</h2>
      <p>
        Uma única permissão: <strong>ver, criar, alterar e apagar eventos nas agendas que você possui</strong>. A Alice
        não pede acesso a e-mail, contatos, Drive nem às agendas de outras pessoas que você só acompanha.
      </p>
      <ol>
        <li>Escolha a sua conta.</li>
        {aviso && (
          <li>
            Se o Google avisar que <strong>ainda não verificou a Alice</strong>, toque em <strong>Avançado</strong> e em{" "}
            <strong>Acessar Alice</strong>.
            <span className="passo-nota">Só aparece até o Google terminar de conferir a Alice.</span>
          </li>
        )}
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
