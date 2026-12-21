// A primeira instalação, dentro do app de PC (canvas "Alice: primeira instalação revisada", "Alice: peças
// instaláveis" e "Alice: app de PC"). Quem faz o trabalho é o app (desktop/src/main/instalacao.ts): esta tela só
// desenha o estado que ele manda e pede cada passo pela lista fechada de comandos (window.aliceApp).
import { useEffect, useRef, useState } from "react";
import type { ApiAlice, PareamentoCelular } from "../../nucleo";
import {
  type DadosConta,
  type ErroInstalacao,
  type EstadoInstalacao,
  type Memoria,
  type Parte,
  type PonteApp,
  type PonteInstalacao,
  ponte,
} from "../appPc";
import {
  avisoDoGoogle,
  BotoesEntrar,
  CartaoConta,
  CorpoEmail,
  Ic as IcConta,
  LinhaErro,
  Nota,
  quando,
  useConta,
  useEntrarEmail,
} from "../conta";
import { Qr } from "../TelaCelulares";
import { useEstiloComputador } from "../TelaComputador";
import { JanelaChave, JanelaVoyage } from "../TelaMemoria";

type Ponte = PonteApp & PonteInstalacao;
type Passo = "comecar" | "existente" | "computador" | "baixando" | "conta" | "modelo" | "ligando" | "pronto";
type Jeito = "pc" | "voyage" | "palavras";

const PASSOS = ["Começar", "Este computador", "Sua conta", "Modelo", "Pronto"];
const NUMERO: Record<Passo, number> = {
  comecar: 1,
  existente: 1,
  computador: 2,
  baixando: 2,
  conta: 3,
  modelo: 4,
  ligando: 5,
  pronto: 5,
};

const gb = (b: number) => `${(b / 1e9).toLocaleString("pt-BR", { maximumFractionDigits: b >= 1e10 ? 0 : 1 })} GB`;
const nomeSistema = (s: string) => (s === "win32" ? "Windows" : s === "darwin" ? "Mac" : "Linux");

// --- ícones e pedaços --------------------------------------------------------------------------------------

const D = {
  cerebro:
    "M12 5v14M8.5 5.5A3 3 0 0 0 5 8.5a3 3 0 0 0-1 5.3A3 3 0 0 0 7 18.5a2.5 2.5 0 0 0 5 .5M15.5 5.5A3 3 0 0 1 19 8.5a3 3 0 0 1 1 5.3 3 3 0 0 1-3 4.7 2.5 2.5 0 0 1-5 .5M8.5 5.5A2.5 2.5 0 0 1 12 5a2.5 2.5 0 0 1 3.5.5",
  chip: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  busca: "M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12M20 20l-4.5-4.5",
  grafo:
    "M6 4.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6M18 3.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6M12 14.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6M8 8l3 7M16.5 7.8L13 15M8.3 6.8l7.4-.6",
  caixa: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  pessoas:
    "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c1.8.8 3 2.9 3 5.5",
  whats:
    "M5 19l1.2-3.6A8 8 0 1 1 9 18.2zM9.5 9.5c.3 1.8 2.2 3.8 4 4.3l1.2-1.1 1.8.9-.5 1.8c-3.2.2-7-3.6-6.8-6.8l1.8-.5.9 1.8z",
  navegador: "M3 6h18v12H3zM3 10h18M6 8h.01M9 8h.01",
  celular: "M7 3h10v18H7zM11 18h2",
};

function Ic({ d, tam = 22 }: { d: keyof typeof D; tam?: number }) {
  return (
    <svg
      width={tam}
      height={tam}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={D[d]} />
    </svg>
  );
}

const Check = ({ tam = 14 }: { tam?: number }) => (
  <svg
    width={tam}
    height={tam}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Aviso = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M12 4l9 16H3zM12 10v4M12 17v.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Gira = () => (
  <svg className="mem-gira" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3a9 9 0 1 0 9 9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
const Onda = ({ cor = "#A9ADFF", ponto = "#FBE38E", l = 34, a = 22, classe = "" }) => (
  <svg className={classe} width={l} height={a} viewBox="0 0 34 22" aria-hidden="true">
    <path d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8" fill="none" stroke={cor} strokeWidth="2" strokeLinecap="round" />
    <circle cx="29" cy="7" r="4" fill={ponto} />
  </svg>
);

type Tom = "ok" | "falta" | "azul" | "gira" | "erro" | "cinza" | "recomendada";
function Selo({ tom, children }: { tom: Tom; children: React.ReactNode }) {
  return (
    <span className={`inst-selo ${tom}`}>
      {tom === "ok" && <Check />}
      {tom === "gira" && <Gira />}
      {tom === "erro" && <Aviso />}
      {children}
    </span>
  );
}

function Barra({ fracao }: { fracao: number | null }) {
  return (
    <span className={`inst-barra${fracao === null ? " andando" : ""}`} aria-hidden="true">
      <span
        ref={(el) => {
          if (el && fracao !== null) el.style.setProperty("width", `${Math.round(fracao * 100)}%`);
        }}
      />
    </span>
  );
}

function Linha({
  ic,
  titulo,
  selo,
  texto,
  direita,
  children,
}: {
  ic: keyof typeof D;
  titulo: string;
  selo?: React.ReactNode;
  texto: React.ReactNode;
  direita?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="inst-linha">
      <span className="inst-linha-ic">
        <Ic d={ic} />
      </span>
      <div className="inst-linha-corpo">
        <div className="inst-linha-titulo">
          <span>{titulo}</span>
          {selo}
        </div>
        <span className="inst-linha-texto">{texto}</span>
        {children}
      </div>
      {direita}
    </li>
  );
}

/** "Não deu" com Tentar de novo e Ver detalhes (Instalação 2b). */
function NaoDeu({ erro, tentar, app }: { erro: ErroInstalacao; tentar: () => void; app: Ponte }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <div className="inst-acoes">
        <button type="button" className="btn-pc pequeno" onClick={tentar}>
          Tentar de novo
        </button>
        <button type="button" className="btn-pc pequeno" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
          {aberto ? "Esconder detalhes" : "Ver detalhes"}
        </button>
      </div>
      {aberto && (
        <div className="inst-detalhes">
          {erro.detalhes.map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <span className="inst-mono">{v}</span>
            </div>
          ))}
          <button
            type="button"
            className="btn-pc pequeno"
            onClick={() => app.copiar(erro.detalhes.map(([k, v]) => `${k}: ${v}`).join("\n"))}
          >
            Copiar detalhes
          </button>
        </div>
      )}
    </>
  );
}

function Lateral({ passo }: { passo: Passo }) {
  const atual = NUMERO[passo];
  return (
    <aside className="inst-lateral">
      <div className="inst-logo">
        <Onda />
        <span>alice</span>
      </div>
      <ol aria-label="Passos">
        {PASSOS.map((nome, i) => {
          const n = i + 1;
          const estado = n < atual ? "feito" : n === atual ? "atual" : "depois";
          return (
            <li key={nome} className={estado} aria-current={n === atual ? "step" : undefined}>
              <span className="inst-num">{n < atual ? <Check /> : n}</span>
              {nome}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

function Tela({ passo, rodape, children }: { passo: Passo; rodape: React.ReactNode; children: React.ReactNode }) {
  const conteudo = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: o foco vai para o título a cada passo novo
  useEffect(() => {
    conteudo.current?.scrollTo?.(0, 0);
    conteudo.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [passo]);
  return (
    <div className="inst">
      <Lateral passo={passo} />
      <div className="inst-principal">
        <div className="inst-conteudo" ref={conteudo}>
          {children}
        </div>
        <div className="inst-rodape">{rodape}</div>
      </div>
    </div>
  );
}

const Titulo = ({ children }: { children: React.ReactNode }) => (
  <h1 className="inst-h1" tabIndex={-1}>
    {children}
  </h1>
);

// --- a casca ------------------------------------------------------------------------------------------------

export function AppInstalar({ api }: { api: ApiAlice }) {
  useEstiloComputador();
  const app = ponte() as Ponte | null;
  const [e, setE] = useState<EstadoInstalacao | null>(null);
  const [passo, setPasso] = useState<Passo | null>(null);
  const [nome, setNome] = useState<string | null>(null);

  useEffect(() => {
    if (!app?.instEstado) return;
    app.instEstado().then(setE, () => {});
    return app.aoInstalacao(setE);
  }, [app]);

  useEffect(() => {
    if (e && passo === null) setPasso(e.existente ? "existente" : "comecar");
  }, [e, passo]);

  if (!app?.instEstado) return <p className="inst-fora">A instalação só roda dentro do app da Alice para PC.</p>;
  if (!e || !passo) return null;
  const nomeAtual = nome ?? (e.existente?.nome || e.nomeSugerido);
  const props = { e, app, ir: setPasso };

  if (passo === "comecar") return <Comecar {...props} nome={nomeAtual} setNome={setNome} />;
  if (passo === "existente") return <Existente {...props} nome={nomeAtual} setNome={setNome} />;
  if (passo === "computador") return <Computador {...props} />;
  if (passo === "baixando") return <Baixando {...props} />;
  if (passo === "conta") return <PassoConta {...props} />;
  if (passo === "modelo") return <Modelo {...props} />;
  if (passo === "ligando") return <Ligando {...props} />;
  return <Pronto {...props} api={api} />;
}

type Props = { e: EstadoInstalacao; app: Ponte; ir: (p: Passo) => void };

// --- 1 e 1b -------------------------------------------------------------------------------------------------

function CampoNome({ nome, setNome, dica }: { nome: string; setNome: (n: string) => void; dica: string }) {
  return (
    <label className="inst-campo">
      <span className="inst-campo-rotulo">Como você quer que a Alice te chame?</span>
      <input
        type="text"
        value={nome}
        maxLength={60}
        autoComplete="given-name"
        onChange={(ev) => setNome(ev.target.value)}
      />
      <span className="inst-dica">{dica}</span>
    </label>
  );
}

function Comecar({ e, app, ir, nome, setNome }: Props & { nome: string; setNome: (n: string) => void }) {
  return (
    <Tela
      passo="comecar"
      rodape={
        <>
          <button
            type="button"
            className="btn-pc primario"
            disabled={!nome.trim()}
            onClick={() => {
              void app.instComecar(nome.trim(), "nova");
              ir("computador");
            }}
          >
            Começar
          </button>
          <button
            type="button"
            className="inst-link"
            onClick={() => (e.existente ? ir("existente") : void app.instEscolherPasta?.())}
          >
            Já uso a Alice pelo terminal
          </button>
        </>
      }
    >
      <Titulo>Vamos deixar a Alice pronta neste computador</Titulo>
      <p className="inst-intro">
        Ela vai morar aqui: conversas, memória e segredos ficam neste PC. O servidor só repassa mensagens cifradas para
        o seu celular.
      </p>
      <CampoNome
        nome={nome}
        setNome={setNome}
        dica="É assim que ela vai falar com você. Dá para mudar depois em Ajustes > Sua conta."
      />
      <ul className="inst-itens">
        <li>
          <Ic d="chip" />
          Conferir o que o computador já tem e instalar o que falta.
        </li>
        <li>
          <Ic d="pessoas" />
          Ligar este PC à sua conta da Alice.
        </li>
        <li>
          <Ic d="cerebro" />
          Escolher quem pensa pela Alice.
        </li>
      </ul>
      <p className="inst-pequeno">Leva uns 10 minutos, quase tudo esperando download. Pode deixar rodando.</p>
    </Tela>
  );
}

function Existente({ e, app, ir, nome, setNome }: Props & { nome: string; setNome: (n: string) => void }) {
  const x = e.existente;
  if (!x) return null;
  return (
    <Tela
      passo="existente"
      rodape={
        <>
          <button
            type="button"
            className="btn-pc primario"
            disabled={!nome.trim()}
            onClick={() => {
              void app.instComecar(nome.trim(), "existente");
              ir("computador");
            }}
          >
            Usar esta Alice
          </button>
          <button
            type="button"
            className="btn-pc"
            disabled={!nome.trim()}
            onClick={() => {
              void app.instComecar(nome.trim(), "do-zero");
              ir("computador");
            }}
          >
            Instalar outra do zero
          </button>
          <span className="inst-rodape-nota">Do zero não apaga a que existe.</span>
        </>
      }
    >
      <Titulo>Achei uma Alice neste computador</Titulo>
      <p className="inst-intro">
        Ela foi instalada pelo terminal. Dá para o app cuidar dela daqui em diante, sem mexer em nada que já existe.
      </p>
      <dl className="inst-tabela">
        <div>
          <dt>Dados</dt>
          <dd>
            <code>{x.pastaCurta ?? x.pasta}</code>: memória, cofre e configuração
          </dd>
        </div>
        <div>
          <dt>Sua conta</dt>
          <dd>
            {x.relay
              ? "Ligada por um convite antigo. No próximo passo, você entra com a sua conta para o celular continuar funcionando."
              : "Ainda sem conta. No próximo passo, você entra com a sua conta para usar o celular."}
          </dd>
        </div>
        <div>
          <dt>Agora</dt>
          <dd>
            {x.ligada ? (
              <>
                Ligada pelo terminal (<code>alice iniciar</code>)
              </>
            ) : (
              "Desligada"
            )}
          </dd>
        </div>
      </dl>
      <CampoNome
        nome={nome}
        setNome={setNome}
        dica={
          x.nome
            ? `Esta Alice já te chamava de ${x.nome}. Mude se preferir outro nome.`
            : "É assim que ela vai falar com você. Dá para mudar depois em Ajustes > Sua conta."
        }
      />
    </Tela>
  );
}

// --- 2: este computador -------------------------------------------------------------------------------------

function LinhaClaude({ e, app }: { e: EstadoInstalacao; app: Ponte }) {
  const c = e.claude;
  if (c.fase === "esperando")
    return (
      <Linha
        ic="cerebro"
        titulo="Claude no terminal"
        selo={<Selo tom="cinza">Esperando a base</Selo>}
        texto="Confiro depois que a base instalar."
      />
    );
  if (c.fase === "conferindo")
    return (
      <Linha
        ic="cerebro"
        titulo="Claude no terminal"
        selo={<Selo tom="cinza">Conferindo</Selo>}
        texto="Quem pensa pela Alice."
      />
    );
  if (c.fase === "falta")
    return (
      <Linha
        ic="cerebro"
        titulo="Claude no terminal"
        selo={<Selo tom="falta">Falta</Selo>}
        texto="Quem pensa pela Alice. Instalo agora e você entra com a sua conta no passo Modelo."
        direita={
          <button type="button" className="btn-pc pequeno" onClick={() => app.instInstalarClaude()}>
            Instalar
          </button>
        }
      />
    );
  if (c.fase === "instalando")
    return (
      <Linha
        ic="cerebro"
        titulo="Claude no terminal"
        selo={<Selo tom="gira">Instalando</Selo>}
        texto="Baixando o Claude Code… Fica na pasta da Alice, fora do resto do sistema."
      >
        <Barra fracao={null} />
      </Linha>
    );
  if (c.fase === "erro" && c.erro)
    return (
      <Linha ic="cerebro" titulo="Claude no terminal" selo={<Selo tom="erro">Não deu</Selo>} texto={c.erro.motivo}>
        <NaoDeu erro={c.erro} tentar={() => app.instInstalarClaude()} app={app} />
      </Linha>
    );
  return (
    <Linha
      ic="cerebro"
      titulo="Claude no terminal"
      selo={<Selo tom="ok">Pronto</Selo>}
      texto={c.origem === "pc" && c.versao ? `Encontrado neste PC, versão ${c.versao}.` : "Instalado."}
    />
  );
}

function LinhaPlaca({ m }: { m: Memoria }) {
  const p = m.busca.medicao?.perfil;
  if (p?.aceleracao === "nvidia")
    return (
      <Linha
        ic="chip"
        titulo="Placa de vídeo"
        selo={<Selo tom="ok">Encontrada</Selo>}
        texto={`${p.placa}, com ${p.memoria_placa_gb.toLocaleString("pt-BR")} GB de memória de vídeo. Dá para rodar nela a busca e a transcrição, de graça, ou deixar a placa livre e usar a nuvem.`}
      />
    );
  if (p?.aceleracao === "apple")
    return (
      <Linha
        ic="chip"
        titulo="Chip da Apple"
        selo={<Selo tom="ok">Encontrado</Selo>}
        texto="Dá para rodar nele a busca e a transcrição, de graça, ou usar a nuvem."
      />
    );
  return (
    <Linha
      ic="chip"
      titulo="Placa de vídeo"
      selo={<Selo tom="cinza">Não encontrada</Selo>}
      texto="Sem placa, a busca roda no processador, se ele aguentar, ou na nuvem. Com uma placa de vídeo de uns 8 GB de memória de vídeo, ela roda na placa, de graça."
    />
  );
}

function Opcao({
  valor,
  marcado,
  aoMarcar,
  titulo,
  children,
}: {
  valor: Jeito;
  marcado: Jeito;
  aoMarcar: (j: Jeito) => void;
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`inst-opcao${marcado === valor ? " marcada" : ""}`}>
      <input type="radio" name="busca" checked={marcado === valor} onChange={() => aoMarcar(valor)} />
      <span className="inst-opcao-corpo">
        <span className="inst-opcao-titulo">{titulo}</span>
        {children}
      </span>
    </label>
  );
}

function OpcoesBusca({ m, jeito, setJeito }: { m: Memoria; jeito: Jeito; setJeito: (j: Jeito) => void }) {
  const med = m.busca.medicao;
  const p = med?.perfil;
  const rec = med?.recomendacao;
  const baixa = m.busca.peca?.download_bytes ?? 0;
  const naPlaca = p?.aceleracao === "nvidia" || p?.aceleracao === "apple";
  const fraco = rec?.pc === "nao_recomendado";
  const medido = med?.teste
    ? ` Uma busca leva perto de ${med.teste.busca_s.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s.`
    : "";
  return (
    <div className="inst-jeitos" role="radiogroup" aria-label="Busca nas lembranças">
      <Opcao
        valor="pc"
        marcado={jeito}
        aoMarcar={setJeito}
        titulo={
          p?.aceleracao === "apple"
            ? "No chip da Apple deste Mac"
            : naPlaca
              ? "Na placa de vídeo deste PC"
              : "No processador deste PC"
        }
      >
        <span className="inst-opcao-texto">
          {naPlaca
            ? `Grátis, e nada sai do PC.${p?.aceleracao === "nvidia" ? ` Usa uns 8 GB dos ${p.memoria_placa_gb.toLocaleString("pt-BR")} GB de memória de vídeo${baixa ? " e" : "."}` : ""}${baixa ? ` baixa cerca de ${gb(baixa)} para o disco.` : ""}`
            : fraco
              ? `Tudo fica no PC, com modelos compactos${baixa ? ` (cerca de ${gb(baixa)} no disco)` : ""}.`
              : `Tudo fica no PC. Usa versões compactas dos modelos${baixa ? ` (cerca de ${gb(baixa)} no disco)` : ""} e reordena só os melhores candidatos, para a resposta não demorar.`}
        </span>
        <span className="inst-opcao-medida">
          {fraco ? (
            <Selo tom="falta">Não recomendado para este computador</Selo>
          ) : (
            <Selo tom="ok">Roda bem neste PC</Selo>
          )}
          {!naPlaca && p?.nucleos
            ? `Medi aqui: ${p.nucleos} núcleos${fraco ? " e" : ","} ${Math.round(p.memoria_total_gb ?? 0)} GB de memória RAM.${fraco ? " A Alice ficaria lenta para responder." : medido}`
            : med?.teste
              ? `Medi aqui:${medido.replace(" Uma", " uma")}`
              : null}
        </span>
      </Opcao>
      <Opcao valor="voyage" marcado={jeito} aoMarcar={setJeito} titulo="Na nuvem, com a Voyage">
        <span className="inst-opcao-texto">
          Não usa a placa nem pesa no PC. No uso normal custa centavos por mês, e os primeiros 200 milhões de tokens são
          grátis. O texto das lembranças vai para a Voyage a cada busca. Pede uma conta e a chave da Voyage.
        </span>
      </Opcao>
      <Opcao valor="palavras" marcado={jeito} aoMarcar={setJeito} titulo="Só por palavras, por enquanto">
        <span className="inst-opcao-texto">
          Nada sai do PC e nada é baixado. Dá para ligar a busca por sentido depois em Ajustes &gt; Memória.
        </span>
        <span className="inst-opcao-medida coluna">
          <Selo tom="falta">Não recomendado</Selo>
          <span>
            A Alice só acha uma lembrança quando você usa as mesmas palavras dela, então perde muita coisa que você
            perguntar de outro jeito.
          </span>
        </span>
      </Opcao>
    </div>
  );
}

function Computador({ e, app, ir }: Props) {
  const m = e.memoria;
  const pronto =
    e.base.fase === "pronto" &&
    !!m?.busca.medicao &&
    !e.medindo &&
    !["esperando", "conferindo"].includes(e.claude.fase);
  const [jeito, setJeito] = useState<Jeito | null>(null);
  const [grafo, setGrafo] = useState(true);
  const [janela, setJanela] = useState<"voyage" | "chave" | null>(null);
  const marcado: Jeito = jeito ?? ((m?.busca.medicao?.recomendacao.marcado as Jeito) || "pc");
  const baixar =
    (marcado === "pc" ? (m?.busca.peca?.download_bytes ?? 0) : 0) + (grafo ? (m?.grafo.peca?.download_bytes ?? 0) : 0);
  const livre = e.discoLivre ? `${gb(e.discoLivre)} livres neste PC` : "";

  async function seguir(modelos?: "lite" | "padrao") {
    await app.instEscolher(marcado, modelos, grafo).catch(() => {});
    if (grafo && m && !m.grafo.chave) setJanela("chave");
    else ir("baixando");
  }

  const rodape = (
    <>
      <button type="button" className="btn-pc" onClick={() => ir(e.existente ? "existente" : "comecar")}>
        Voltar
      </button>
      <span className="inst-rodape-texto">
        {e.base.fase === "erro"
          ? "A Alice precisa da base para seguir"
          : !pronto
            ? e.base.fase === "trabalhando"
              ? "Leva uns 2 minutos"
              : ""
            : baixar
              ? `Vai baixar cerca de ${gb(baixar)}${livre ? ` · ${livre}` : ""}`
              : marcado === "pc"
                ? livre
                : `Nada a baixar para a busca${livre ? ` · ${livre}` : ""}`}
      </span>
      <button
        type="button"
        className="btn-pc primario"
        disabled={!pronto}
        onClick={() => (marcado === "voyage" && m && !m.busca.voyage_chave ? setJanela("voyage") : seguir())}
      >
        Instalar e continuar
      </button>
    </>
  );

  return (
    <Tela passo="computador" rodape={rodape}>
      <Titulo>O que este computador já tem</Titulo>
      <p className="inst-intro">Tudo que faltar, eu instalo por aqui. Nada vai para fora do PC sem você escolher.</p>
      {!pronto ? (
        <>
          <ul className="inst-lista">
            {e.base.fase === "erro" && e.base.erro ? (
              <Linha
                ic="caixa"
                titulo="Base da Alice"
                selo={<Selo tom="erro">Não deu</Selo>}
                texto={e.base.erro.motivo}
              >
                <NaoDeu erro={e.base.erro} tentar={() => app.instTentarBase()} app={app} />
              </Linha>
            ) : e.base.fase === "pronto" ? (
              <Linha
                ic="caixa"
                titulo="Base da Alice"
                selo={<Selo tom="ok">Pronto</Selo>}
                texto="Python e Node, dentro da pasta da Alice."
              />
            ) : (
              <Linha
                ic="caixa"
                titulo="Base da Alice"
                selo={<Selo tom="gira">Instalando</Selo>}
                texto={`Python e Node, dentro da pasta da Alice.${e.base.texto ? ` ${e.base.texto}… (${e.base.etapa} de ${e.base.total})` : ""}`}
              >
                <Barra fracao={e.base.etapa ? (e.base.etapa - 0.5) / e.base.total : null} />
              </Linha>
            )}
            {e.base.fase === "pronto" ? (
              <LinhaClaude e={e} app={app} />
            ) : (
              <Linha
                ic="cerebro"
                titulo="Claude no terminal"
                selo={<Selo tom="cinza">{e.base.fase === "erro" ? "Esperando a base" : "Conferindo"}</Selo>}
                texto={e.base.fase === "erro" ? "Confiro depois que a base instalar." : "Quem pensa pela Alice."}
              />
            )}
            <Linha
              ic="chip"
              titulo="Placa de vídeo"
              selo={<Selo tom="cinza">{e.base.fase === "erro" ? "Esperando a base" : "Conferindo"}</Selo>}
              texto={
                e.base.fase === "erro"
                  ? "Confiro depois que a base instalar."
                  : "Vejo se o PC tem placa de vídeo e quanta memória ela tem."
              }
            />
          </ul>
          {e.base.fase !== "erro" && (
            <>
              <h2 className="inst-h2">Peças da Alice</h2>
              <p className="inst-intro">
                Quando a base terminar, eu meço este computador por uns 15 segundos e mostro aqui os jeitos de busca que
                rodam bem nele.
              </p>
            </>
          )}
        </>
      ) : (
        m && (
          <>
            <ul className="inst-lista">
              <LinhaClaude e={e} app={app} />
              <LinhaPlaca m={m} />
            </ul>
            <h2 className="inst-h2">Peças da Alice</h2>
            <p className="inst-pequeno">
              Cada peça vem do catálogo da Alice e é conferida antes de instalar. Python e Node vêm junto, dentro da
              pasta da Alice: nada muda no resto do sistema.
            </p>
            <ul className="inst-lista">
              <Linha
                ic="busca"
                titulo="Busca nas lembranças"
                texto="Como a Alice acha o que você já contou a ela. Tem três jeitos, e dá para trocar depois em Ajustes > Memória:"
              />
            </ul>
            <OpcoesBusca m={m} jeito={marcado} setJeito={setJeito} />
            <ul className="inst-lista">
              <li className="inst-linha">
                <input
                  type="checkbox"
                  className="inst-marcar"
                  checked={grafo}
                  aria-label="Instalar Memória em grafo"
                  onChange={(ev) => setGrafo(ev.target.checked)}
                />
                <span className="inst-linha-ic">
                  <Ic d="grafo" />
                </span>
                <div className="inst-linha-corpo">
                  <div className="inst-linha-titulo">
                    <span>Memória em grafo</span>
                    <Selo tom="recomendada">Recomendada</Selo>
                  </div>
                  <span className="inst-linha-texto">
                    Responde melhor "o que mudou desde…". Cada conversa nova passa por um modelo na nuvem (o Gemini, com
                    a sua chave) para virar grafo: o trecho vai para o Google, e no seu uso custa centavos por mês. No
                    PC, ocupa uns 300 MB no disco e perto de 1 GB de memória RAM.
                  </span>
                </div>
              </li>
              <Linha
                ic="whats"
                titulo="WhatsApp"
                selo={<Selo tom="cinza">Depois, em Conectores</Selo>}
                texto="Instalado quando você ligar em Conectores > WhatsApp."
              />
              <Linha
                ic="navegador"
                titulo="Navegador da Alice"
                selo={<Selo tom="cinza">Depois, em Conectores</Selo>}
                texto="Instalado quando você ligar o navegador em Conectores."
              />
            </ul>
          </>
        )
      )}
      {janela === "voyage" && (
        <JanelaVoyage app={app} temChave={false} aoFechar={() => setJanela(null)} aoUsar={(mod) => seguir(mod)} />
      )}
      {janela === "chave" && (
        <JanelaChave
          qual="gemini"
          nome="Gemini"
          app={app}
          aoFechar={() => {
            setJanela(null);
            ir("baixando");
          }}
          aoGuardar={() => {
            setJanela(null);
            ir("baixando");
          }}
        />
      )}
    </Tela>
  );
}

// --- 2: baixando as peças -----------------------------------------------------------------------------------

function useFaltam(e: EstadoInstalacao): number | null {
  const amostras = useRef<{ t: number; b: number }[]>([]);
  const pecas = [e.memoria?.busca.peca, e.memoria?.grafo.peca].filter((p) => p?.trabalhando && p.progresso);
  const baixado = pecas.reduce((s, p) => s + (p?.progresso?.baixado ?? 0), 0);
  const total = pecas.reduce((s, p) => s + (p?.progresso?.total ?? 0), 0);
  useEffect(() => {
    amostras.current = [...amostras.current, { t: Date.now(), b: baixado }].slice(-20);
  }, [baixado]);
  const a = amostras.current;
  if (!total || a.length < 3) return null;
  const v = (a[a.length - 1].b - a[0].b) / ((a[a.length - 1].t - a[0].t) / 1000);
  return v > 0 ? Math.max(1, Math.round((total - baixado) / v / 60)) : null;
}

function LinhaPeca({
  ic,
  titulo,
  peca,
  pronto,
  tentar,
  app,
}: {
  ic: keyof typeof D;
  titulo: string;
  peca: Memoria["busca"]["peca"];
  pronto: string;
  tentar: () => void;
  app: Ponte;
}) {
  if (!peca) {
    const erro: ErroInstalacao = {
      motivo: "Não achei esta peça no catálogo da Alice agora. Tente de novo em alguns minutos.",
      detalhes: [
        ["Peça", titulo],
        ["O que houve", "o catálogo das peças não respondeu ou não tem esta peça"],
      ],
    };
    return (
      <Linha ic={ic} titulo={titulo} selo={<Selo tom="erro">Não deu</Selo>} texto={erro.motivo}>
        <NaoDeu erro={erro} tentar={tentar} app={app} />
      </Linha>
    );
  }
  if (peca.erro && !peca.trabalhando) {
    const erro: ErroInstalacao = {
      motivo: peca.progresso
        ? `O download parou em ${gb(peca.progresso.baixado)} de ${gb(peca.progresso.total)}: ${peca.erro}`
        : peca.erro,
      detalhes: [
        ["Peça", titulo],
        ["O que houve", peca.erro],
      ],
    };
    return (
      <Linha ic={ic} titulo={titulo} selo={<Selo tom="erro">Não deu</Selo>} texto={erro.motivo}>
        <NaoDeu erro={erro} tentar={tentar} app={app} />
      </Linha>
    );
  }
  if (peca.trabalhando) {
    const pr = peca.progresso;
    return (
      <Linha
        ic={ic}
        titulo={titulo}
        selo={<Selo tom="azul">Baixando</Selo>}
        texto={
          pr?.total
            ? `Baixando… ${gb(pr.baixado)} de ${gb(pr.total)}. Cada arquivo é conferido pela assinatura antes de entrar.`
            : "Baixando… Cada arquivo é conferido pela assinatura antes de entrar."
        }
      >
        <Barra fracao={pr?.total ? pr.baixado / pr.total : null} />
      </Linha>
    );
  }
  if (peca.instalada) return <Linha ic={ic} titulo={titulo} selo={<Selo tom="ok">Pronto</Selo>} texto={pronto} />;
  return (
    <Linha
      ic={ic}
      titulo={titulo}
      selo={<Selo tom="cinza">Na fila</Selo>}
      texto="Começa assim que a anterior terminar."
    />
  );
}

function Baixando({ e, app, ir }: Props) {
  const m = e.memoria;
  const faltam = useFaltam(e);
  const comBusca = m?.busca.jeito === "pc";
  const comGrafo = !!m?.grafo.ligado;
  const algumErro = [comBusca ? m?.busca.peca : null, comGrafo ? m?.grafo.peca : null].some(
    (p) => p?.erro && !p.trabalhando,
  );
  return (
    <Tela
      passo="baixando"
      rodape={
        <>
          <button type="button" className="btn-pc" onClick={() => ir("computador")}>
            Voltar
          </button>
          <span className="inst-rodape-texto">
            {algumErro ? "Dá para continuar sem a busca" : faltam ? `Faltam uns ${faltam} minutos` : ""}
          </span>
          <button type="button" className="btn-pc primario" onClick={() => ir("conta")}>
            Continuar
          </button>
        </>
      }
    >
      <Titulo>Instalando as peças</Titulo>
      <p className="inst-intro">
        Pode seguir para os próximos passos: os downloads continuam enquanto você liga a conta e escolhe o modelo.
      </p>
      <ul className="inst-lista">
        <LinhaClaude e={e} app={app} />
        {comBusca && m && (
          <LinhaPeca
            ic="busca"
            titulo="Busca por sentido"
            peca={m.busca.peca}
            pronto="Modelos baixados e conferidos. Liga junto com a Alice no fim."
            tentar={() =>
              m.busca.peca ? app.instalarPeca(m.busca.peca.id) : app.instEscolher("pc", undefined, comGrafo)
            }
            app={app}
          />
        )}
        {comGrafo && m && (
          <LinhaPeca
            ic="grafo"
            titulo="Memória em grafo"
            peca={m.grafo.peca}
            pronto="Banco instalado e conferido. Liga junto com a Alice no fim."
            tentar={() =>
              m.grafo.peca
                ? app.instalarPeca(m.grafo.peca.id)
                : app.instEscolher(m.busca.jeito ?? "palavras", undefined, true)
            }
            app={app}
          />
        )}
      </ul>
    </Tela>
  );
}

// --- 3: sua conta ------------------------------------------------------------------------------------------

function PassoConta({ e, app, ir }: Props) {
  const { dados: d, setDados, recarregar } = useConta(app);
  const [nomePc, setNomePc] = useState<string | null>(null);
  const [comEmail, setComEmail] = useState(false);
  const [servidorFora, setServidorFora] = useState(false);
  if (!d)
    return (
      <Tela passo="conta" rodape={null}>
        {null}
      </Tela>
    );
  const pc = nomePc ?? (d.no.nome || d.maquina);
  const seguir = () => ir("modelo");
  const voltar = (
    <button type="button" className="btn-pc" onClick={() => ir(e.memoria ? "baixando" : "computador")}>
      Voltar
    </button>
  );
  const resposta = (r: DadosConta | { erro: string }) => {
    if ("relay" in r) {
      setDados(r);
      setServidorFora(false);
    } else if (r.erro === "servidor") setServidorFora(true);
  };
  const sair = async () => {
    setComEmail(false);
    if (app.contaSair) resposta(await app.contaSair());
  };

  // 3d, 3e e 3f: já entrou
  const c = d.conta;
  if (c) {
    const sit = c.situacao;
    return (
      <Tela
        passo="conta"
        rodape={
          <>
            {voltar}
            <button type="button" className="btn-pc primario inst-direita" onClick={seguir}>
              {sit === "recusada" ? "Continuar só neste PC" : "Continuar"}
            </button>
          </>
        }
      >
        <Titulo>
          {sit === "aprovada"
            ? "Este PC está ligado à sua conta"
            : sit === "recusada"
              ? "O acesso não foi aprovado"
              : "Pedido de acesso enviado"}
        </Titulo>
        <p className="inst-intro">
          {sit === "aprovada"
            ? "No fim da instalação, você pareia o celular para falar com a Alice fora de casa."
            : sit === "recusada"
              ? "A Alice continua funcionando neste PC, com memória, conversas e conectores. Só o celular fica de fora por enquanto."
              : "Quando quem cuida da Alice aprovar, eu te aviso aqui no PC e o celular passa a funcionar. Pode seguir: o resto da instalação não depende disso."}
        </p>
        <CartaoConta
          c={c}
          linha={
            sit === "aprovada"
              ? `Acesso aprovado ${quando(c.resposta_em ?? c.pedido_em)}`
              : sit === "recusada"
                ? `Resposta de ${quando(c.resposta_em)}`
                : `Pedido feito ${quando(c.pedido_em)}`
          }
          acao={
            sit === "esperando" ? (
              <button type="button" className="cta-link" onClick={() => void sair()}>
                Trocar de conta
              </button>
            ) : undefined
          }
        />
        {sit === "recusada" && c.mensagem && (
          <div className="cta-mensagem">
            <span className="cta-pequeno">Mensagem de quem cuida da Alice</span>
            <span className="cta-mensagem-texto">{c.mensagem}</span>
          </div>
        )}
        {sit === "recusada" && (
          <div>
            <button type="button" className="btn-pc" onClick={() => void sair()}>
              Entrar com outra conta
            </button>
          </div>
        )}
        {sit === "esperando" && (
          <ul className="cta-itens">
            <li>
              <IcConta d="conversa" tam={22} />
              <div>
                <div className="cta-item-topo">
                  <span className="cta-item-titulo">Conversar com a Alice neste PC</span>
                  <span className="cta-selo ok">
                    <IcConta d="ok" tam={13} />
                    Funciona no fim da instalação
                  </span>
                </div>
                <span className="cta-cinza">
                  Memória, conversas, WhatsApp e conectores não dependem da aprovação: tudo roda neste PC.
                </span>
              </div>
            </li>
            <li>
              <IcConta d="celular" tam={22} />
              <div>
                <div className="cta-item-topo">
                  <span className="cta-item-titulo">Falar com ela pelo celular</span>
                  <span className="cta-selo cinza">
                    <IcConta d="relogio" tam={13} />
                    Depois da aprovação
                  </span>
                </div>
                <span className="cta-cinza">
                  O celular passa pelo servidor da Alice, e é ele que espera o sim. O QR para parear aparece assim que o
                  acesso sair.
                </span>
              </div>
            </li>
          </ul>
        )}
      </Tela>
    );
  }

  // 3a: entrando com o Google
  if (d.entrada?.metodo === "google")
    return (
      <Tela
        passo="conta"
        rodape={
          <button
            type="button"
            className="btn-pc"
            onClick={async () => app.contaCancelar && resposta(await app.contaCancelar())}
          >
            Voltar
          </button>
        }
      >
        <Titulo>Entrando com o Google</Titulo>
        <p className="inst-intro">
          Abri o navegador na página do Google. Escolha a conta e aceite: eu volto para cá sozinha.
        </p>
        <div role="status" className="cta-esperando">
          <Onda cor="#3438D1" ponto="#F2C94C" l={34} a={22} classe="onda" />
          <span>Esperando você entrar no navegador</span>
        </div>
        <div className="inst-acoes">
          <button type="button" className="btn-pc" onClick={() => void app.contaAbrirGoogle?.()}>
            Abrir a página de novo
          </button>
          {d.entrar.email && (
            <button
              type="button"
              className="btn-pc sem-borda"
              onClick={async () => {
                if (app.contaCancelar) resposta(await app.contaCancelar());
                setComEmail(true);
              }}
            >
              Usar um e-mail
            </button>
          )}
        </div>
        <Nota>
          A Alice recebe do Google só o seu nome e o seu e-mail, para criar a conta. Ela não lê o seu Gmail nem a sua
          Agenda por aqui: isso só acontece se você ligar esses conectores depois.
        </Nota>
      </Tela>
    );

  // 3b e 3c: e-mail e código
  if (comEmail || d.entrada?.metodo === "email")
    return <PassoContaEmail d={d} setDados={setDados} app={app} nomePc={pc} voltar={() => setComEmail(false)} />;

  // 3 e 3g: os botões, ou o servidor fora do ar
  const fora = d.servidor_fora || servidorFora;
  const aviso = avisoDoGoogle(d);
  const semJeito = !d.entrar.google && !d.entrar.email;
  return (
    <Tela
      passo="conta"
      rodape={
        <>
          {voltar}
          {!fora && (
            <span className="inst-rodape-nota longa">
              Sem conta, a Alice funciona só neste PC. Dá para entrar depois em Ajustes &gt; Sua conta.
            </span>
          )}
          <button type="button" className={`inst-link${fora ? " inst-direita" : ""}`} onClick={seguir}>
            Pular por agora
          </button>
        </>
      }
    >
      <Titulo>Ligar este PC à sua conta</Titulo>
      <p className="inst-intro">
        Com a conta, o celular acha o seu PC fora de casa. O servidor só repassa pacotes fechados: ele não lê suas
        conversas.
      </p>
      {fora ? (
        <>
          <Nota tom="erro">
            <strong>Não consegui falar com o servidor da Alice.</strong> Confira a internet. Se ela estiver funcionando,
            o servidor pode estar fora do ar por alguns minutos.
          </Nota>
          <div>
            <button
              type="button"
              className="btn-pc primario"
              onClick={async () => {
                setServidorFora(false);
                await recarregar(true);
              }}
            >
              Tentar de novo
            </button>
          </div>
        </>
      ) : semJeito ? (
        <Nota>Este servidor ainda não aceita contas novas. Dá para entrar depois em Ajustes &gt; Sua conta.</Nota>
      ) : (
        <>
          <BotoesEntrar
            d={d}
            google={async () => app.contaGoogle && resposta(await app.contaGoogle(pc))}
            email={() => setComEmail(true)}
          />
          {aviso && <LinhaErro>{aviso}</LinhaErro>}
          <p className="cta-cinza">Já tem conta? Use o mesmo botão: se a conta existe, eu só entro nela.</p>
          <Nota>
            A Alice está em teste, e cada conta nova é aprovada uma a uma por quem cuida dela. Enquanto o pedido espera,
            você termina a instalação e já conversa com a Alice neste PC. Só o celular espera a aprovação.
          </Nota>
          <label className="inst-campo cta-campo">
            <span className="inst-campo-rotulo">Nome deste computador</span>
            <input type="text" value={pc} maxLength={80} onChange={(ev) => setNomePc(ev.target.value)} />
            <span className="inst-dica">Aparece no celular e na lista de aparelhos.</span>
          </label>
        </>
      )}
    </Tela>
  );
}

function PassoContaEmail({
  d,
  setDados,
  app,
  nomePc,
  voltar,
}: {
  d: DadosConta;
  setDados: (d: DadosConta) => void;
  app: Ponte;
  nomePc: string;
  voltar: () => void;
}) {
  const f = useEntrarEmail(app, d, setDados, nomePc);
  return (
    <Tela
      passo="conta"
      rodape={
        <>
          <button
            type="button"
            className="btn-pc"
            onClick={async () => {
              await f.trocar();
              voltar();
            }}
          >
            Voltar
          </button>
          {f.enviado && (
            <button
              type="button"
              className="btn-pc primario inst-direita"
              disabled={f.codigo.length !== 6 || f.travado}
              onClick={() => void f.conferir()}
            >
              Entrar
            </button>
          )}
        </>
      }
    >
      <Titulo>Entrar com um e-mail</Titulo>
      <CorpoEmail d={d} f={f} />
    </Tela>
  );
}

// --- 4: modelo ----------------------------------------------------------------------------------------------

function Modelo({ e, app, ir }: Props) {
  const l = e.login;
  const [codigo, setCodigo] = useState("");
  // Quem já entrou no Claude (pelo terminal, antes) só passa pelo teste.
  // biome-ignore lint/correctness/useExhaustiveDependencies: uma vez, ao chegar no passo
  useEffect(() => {
    if (e.claude.entrou && l.fase === "parado") void app.instTestarModelo();
  }, []);

  let selo: React.ReactNode;
  let texto: React.ReactNode;
  let extra: React.ReactNode = null;
  if (e.claude.fase === "erro" && e.claude.erro) {
    selo = <Selo tom="erro">Não deu</Selo>;
    texto = e.claude.erro.motivo;
    extra = <NaoDeu erro={e.claude.erro} tentar={() => app.instInstalarClaude()} app={app} />;
  } else if (l.fase === "pronto") {
    selo = <Selo tom="ok">Pronto</Selo>;
    texto = "Entrou e respondeu ao teste.";
  } else if (l.fase === "esperando" || l.fase === "testando") {
    selo = <Selo tom="gira">Esperando você entrar</Selo>;
    texto =
      l.fase === "testando"
        ? "Entrou. Fazendo uma pergunta de teste."
        : "Abri o navegador na página do Claude. Entre com a sua conta lá; esta tela segue sozinha quando você terminar.";
    if (l.fase === "esperando")
      extra = (
        <>
          <div className="inst-acoes">
            <button type="button" className="btn-pc pequeno" onClick={() => app.instAbrirLogin()}>
              Abrir o navegador de novo
            </button>
            <button type="button" className="btn-pc pequeno" onClick={() => app.instCancelarLogin()}>
              Cancelar
            </button>
          </div>
          <div className="inst-codigo">
            <span>A página do Claude mostrou um código para colar aqui?</span>
            <label className="inst-campo">
              <span className="inst-campo-rotulo">Código do Claude</span>
              <input type="text" value={codigo} onChange={(ev) => setCodigo(ev.target.value)} autoComplete="off" />
            </label>
            <button
              type="button"
              className="btn-pc pequeno"
              disabled={!codigo.trim()}
              onClick={async () => {
                if (await app.instCodigoClaude(codigo)) setCodigo("");
              }}
            >
              Enviar código
            </button>
          </div>
        </>
      );
  } else if (l.fase === "erro" && l.erro) {
    selo = <Selo tom="erro">Não entrou</Selo>;
    texto = l.erro.motivo;
    extra = <NaoDeu erro={l.erro} tentar={() => app.instEntrarClaude()} app={app} />;
  } else {
    selo = <Selo tom="falta">Falta entrar</Selo>;
    texto = null;
    extra = null;
  }
  const falta =
    !(l.fase === "pronto") && !(e.claude.fase === "erro") && !["esperando", "testando", "erro"].includes(l.fase);

  return (
    <Tela
      passo="modelo"
      rodape={
        <>
          <button type="button" className="btn-pc" onClick={() => ir("conta")}>
            Voltar
          </button>
          <span className="inst-rodape-texto" />
          <button
            type="button"
            className="btn-pc primario"
            disabled={l.fase !== "pronto"}
            onClick={() => ir("ligando")}
          >
            Continuar
          </button>
        </>
      }
    >
      <Titulo>Quem pensa pela Alice</Titulo>
      <p className="inst-intro">
        A memória e os segredos ficam na Alice. O modelo só recebe a pergunta e as lembranças que importam para ela.
      </p>
      <div className="inst-jeitos sem-recuo">
        <label className="inst-opcao marcada">
          <input type="radio" name="modelo" checked readOnly />
          <span className="inst-opcao-corpo">
            <span className="inst-opcao-titulo">Claude, com a sua assinatura</span>
            <span className="inst-opcao-texto">
              Usa o Claude no terminal deste PC, com o login da sua conta. Sem custo além da assinatura.
            </span>
            <span className="inst-opcao-medida">
              {selo}
              {falta ? (
                <>
                  <button type="button" className="btn-pc pequeno" onClick={() => app.instEntrarClaude()}>
                    Entrar no Claude
                  </button>
                  <span className="inst-pequeno">Abre o navegador para você entrar.</span>
                </>
              ) : (
                <span>{texto}</span>
              )}
            </span>
            {extra}
          </span>
        </label>
        <label className="inst-opcao apagada">
          <input type="radio" name="modelo" disabled />
          <span className="inst-opcao-corpo">
            <span className="inst-opcao-titulo">Outro modelo</span>
            <span className="inst-opcao-texto">
              Codex, um modelo pela API ou um modelo local. A Alice já é feita para trocar, mas estas opções chegam
              depois.
            </span>
          </span>
        </label>
      </div>
    </Tela>
  );
}

// --- 5: ligando e pronto ------------------------------------------------------------------------------------

const NOMES_PARTES: Record<string, [string, "a" | "o"]> = {
  api: ["Memória e conversas", "a"],
  busca: ["Busca por sentido", "a"],
  grafo: ["Memória em grafo", "a"],
  whatsapp: ["WhatsApp", "o"],
  navegador: ["Navegador da Alice", "o"],
  no: ["Ligação com o celular", "a"],
};

function rotuloParte(p: Parte, m: Memoria | null): string {
  const [nome] = NOMES_PARTES[p.nome] ?? [p.titulo];
  if (p.nome === "busca") {
    const a = m?.busca.medicao?.perfil.aceleracao;
    return `${nome}, ${a === "nvidia" ? "na placa de vídeo" : a === "apple" ? "no chip da Apple" : "no processador"}`;
  }
  return nome;
}

function Ligando({ e, app, ir }: Props) {
  const { dados } = useConta(app);
  // biome-ignore lint/correctness/useExhaustiveDependencies: liga uma vez, ao chegar no passo
  useEffect(() => {
    void app.instLigar();
  }, []);
  // Sem conta (e sem convite antigo), a ligação com o celular só existe depois da aprovação: não é um erro aqui.
  const comServidor = !!dados?.no.ligado;
  const partes = (e.ligar?.partes ?? []).filter((p) => p.nome !== "no" || comServidor);
  const andando = partes.some((p) => p.situacao === "ligando" || p.situacao === "na_fila");
  const api = partes.find((p) => p.nome === "api");
  const apiOk = api?.situacao === "funcionando";
  const ruins = partes.filter((p) => ["tentando", "parado", "fora"].includes(p.situacao));
  useEffect(() => {
    if (apiOk && !andando && ruins.length === 0 && partes.length) ir("pronto");
  }, [apiOk, andando, ruins.length, partes.length, ir]);
  const buscaNaPlaca =
    partes.some((p) => p.nome === "busca" && p.situacao === "ligando") &&
    e.memoria?.busca.medicao?.perfil.aceleracao === "nvidia";

  return (
    <Tela
      passo="ligando"
      rodape={
        <button
          type="button"
          className="btn-pc primario inst-direita"
          disabled={!apiOk || andando}
          onClick={() => ir("pronto")}
        >
          Abrir a Alice
        </button>
      }
    >
      <Titulo>Ligando a Alice pela primeira vez</Titulo>
      <ul className="inst-partes">
        {partes.map((p) => {
          const [, g] = NOMES_PARTES[p.nome] ?? ["", "o"];
          const ruim = ["tentando", "parado", "fora"].includes(p.situacao);
          return (
            <li key={p.nome}>
              <div className="inst-parte">
                <span>{rotuloParte(p, e.memoria)}</span>
                {p.situacao === "funcionando" ? (
                  <Selo tom="ok">{g === "a" ? "Pronta" : "Pronto"}</Selo>
                ) : p.situacao === "ligando" ? (
                  <span className="inst-ligando">
                    <Onda cor="#3438D1" ponto="#F2C94C" l={20} a={13} classe="onda" />
                    Ligando
                  </span>
                ) : ruim ? (
                  <Selo tom="erro">Não ligou</Selo>
                ) : (
                  <Selo tom="cinza">Na fila</Selo>
                )}
              </div>
              {ruim && (
                <div className="inst-parte-motivo">
                  {p.motivo || p.detalhe}
                  <div className="inst-acoes">
                    <button type="button" className="btn-pc pequeno" onClick={() => app.parte(p.nome, "tentar")}>
                      Tentar de novo
                    </button>
                    <button type="button" className="btn-pc pequeno" onClick={() => app.instVerRegistros?.(p.nome)}>
                      Ver registros
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {buscaNaPlaca && (
        <p className="inst-pequeno">Carregar os modelos na placa de vídeo leva até 3 minutos na primeira vez.</p>
      )}
    </Tela>
  );
}

function Interruptor({
  rotulo,
  texto,
  ligado,
  mudar,
}: {
  rotulo: string;
  texto: string;
  ligado: boolean;
  mudar: (v: boolean) => void;
}) {
  return (
    <label className="inst-interruptor">
      <span>
        <span className="inst-interruptor-rotulo">{rotulo}</span>
        <span className="inst-interruptor-texto">{texto}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={ligado}
        className="aj-chave"
        checked={ligado}
        onChange={(ev) => mudar(ev.target.checked)}
      />
    </label>
  );
}

function PainelCelular({ conta, api }: { conta: DadosConta | null; api: ApiAlice }) {
  const [p, setP] = useState<PareamentoCelular | null>(null);
  const comServidor = !!conta?.no.ligado && conta.conta?.situacao !== "recusada";
  useEffect(() => {
    if (!comServidor) return;
    let vivo = true;
    let t: ReturnType<typeof setInterval> | null = null;
    api.parearCelular().then(
      (novo) => {
        if (!vivo) return;
        setP(novo);
        t = setInterval(
          () =>
            api.pareamento().then(
              (x) => vivo && setP(x),
              () => {},
            ),
          1000,
        );
      },
      () => {},
    );
    return () => {
      vivo = false;
      if (t) clearInterval(t);
      api.cancelarPareamento().catch(() => {});
    };
  }, [api, comServidor]);

  if (!comServidor && conta?.conta?.situacao === "esperando")
    return (
      <div className="inst-painel">
        <span className="inst-painel-titulo">Parear o celular</span>
        <Selo tom="cinza">Depois da aprovação</Selo>
        <span className="inst-pequeno">
          Eu te aviso quando o acesso sair. O QR aparece aqui e nos primeiros passos da conversa.
        </span>
      </div>
    );
  if (!comServidor)
    return (
      <div className="inst-painel">
        <span className="inst-painel-titulo">Parear o celular</span>
        <span className="inst-pequeno">Entre com a sua conta em Ajustes &gt; Sua conta para usar o celular.</span>
      </div>
    );
  return (
    <div className="inst-painel centro">
      <span className="inst-painel-titulo">Parear o celular</span>
      <Qr modulos={p && (p.fase === "aguardando" || p.fase === "conferir") ? p.qr_modulos : null} tamanho={180} />
      <span className="inst-pequeno">
        {p?.fase === "pareado" && p.aparelho
          ? `${p.aparelho} pareado.`
          : "Leia com o app da Alice no celular. Opcional: dá para fazer depois em Celulares."}
      </span>
    </div>
  );
}

function Pronto({ e, app, api }: Props & { api: ApiAlice }) {
  const { dados } = useConta(app);
  const [comSistema, setComSistema] = useState(true);
  const [atalho, setAtalho] = useState(true);
  const mac = e.sistema === "darwin";
  return (
    <Tela
      passo="pronto"
      rodape={
        <button
          type="button"
          className="btn-pc primario inst-direita"
          onClick={() => app.instConcluir({ abrirComSistema: comSistema, atalhoLigado: atalho })}
        >
          Abrir a Alice
        </button>
      }
    >
      <div className="inst-pronto">
        <div className="inst-pronto-esq">
          <Titulo>A Alice está ligada</Titulo>
          <p className="inst-intro">Ela fica no ícone da bandeja, perto do relógio. Fechar a janela não desliga.</p>
          <div>
            <Interruptor
              rotulo={`Abrir a Alice com o ${nomeSistema(e.sistema)}`}
              texto="Liga sozinha quando você entra no computador."
              ligado={comSistema}
              mudar={setComSistema}
            />
            <Interruptor
              rotulo="Atalho Perguntar à Alice"
              texto={`${mac ? "Ctrl + Option + Espaço" : "Ctrl + Alt + Espaço"}, de qualquer lugar.`}
              ligado={atalho}
              mudar={setAtalho}
            />
          </div>
        </div>
        <PainelCelular conta={dados} api={api} />
      </div>
    </Tela>
  );
}
