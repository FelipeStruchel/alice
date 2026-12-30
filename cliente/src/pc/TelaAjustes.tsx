import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiAlice } from "../nucleo";
import { type Ajustes, type ClienteOauth, type ErroConfig, type InfoApp, ponte } from "./appPc";
import { ArquivosEmAjustes } from "./arquivos/Ajustes";
import { useConta } from "./conta";
import { ReconstruirGrafo } from "./ReconstruirGrafo";
import { useEstiloComputador } from "./TelaComputador";
import { AbaPedidos, AbaSuaConta, usePedidos } from "./TelaConta";
import { AbaMemoria } from "./TelaMemoria";
import { Versoes } from "./Versoes";

type Aba = "conta" | "app" | "memoria" | "avancado" | "pedidos";

/**
 * Ajustes (telas aprovadas em 19/12/2026): Sua conta e Pedidos de acesso (./TelaConta.tsx, 21/12/2026), Este app,
 * Memória (com as peças, ./TelaMemoria.tsx) e Modo avançado. Pedidos de acesso só aparece para a conta que cuida
 * do servidor.
 */
export function TelaAjustes({ aba, api, anunciar }: { aba: Aba; api: ApiAlice; anunciar: (t: string) => void }) {
  useEstiloComputador();
  const app = ponte();
  const titulo = useRef<HTMLHeadingElement>(null);
  const { dados: conta } = useConta(app);
  const cuida = !!conta?.conta?.admin && conta.conta.situacao === "aprovada";
  const { pedidos } = usePedidos(cuida);
  useEffect(() => {
    titulo.current?.focus();
  }, []);
  if (!app) return null;
  const atual: Aba = aba;
  const abas: [Aba, string, string][] = [
    ["conta", "Sua conta", "#/computador/ajustes/conta"],
    ["app", "Este app", "#/computador/ajustes"],
    ["memoria", "Memória", "#/computador/ajustes/memoria"],
    ["avancado", "Modo avançado", "#/computador/ajustes/avancado"],
    ...(cuida ? [["pedidos", "Pedidos de acesso", "#/computador/ajustes/pedidos"] as [Aba, string, string]] : []),
  ];
  const esperando = pedidos?.esperando.length ?? 0;
  return (
    <div className="pc-tela larga" id="ajustes">
      <nav aria-label="Caminho" className="pc-caminho">
        <a href="#/computador">Este computador</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Ajustes</span>
      </nav>
      <h1 ref={titulo} tabIndex={-1}>
        Ajustes
      </h1>
      <div className="aj-abas" role="tablist" aria-label="Ajustes">
        {abas.map(([id, rotulo, href]) => (
          <a key={id} role="tab" href={href} aria-selected={atual === id} className={atual === id ? "ativa" : ""}>
            {rotulo}
            {id === "pedidos" && esperando > 0 && <span className="ped-conta">{esperando}</span>}
          </a>
        ))}
      </div>
      {atual === "conta" ? (
        <AbaSuaConta anunciar={anunciar} api={api} />
      ) : atual === "pedidos" ? (
        <AbaPedidos anunciar={anunciar} />
      ) : atual === "app" ? (
        <EsteApp api={api} anunciar={anunciar} />
      ) : atual === "memoria" ? (
        <AbaMemoria api={api} anunciar={anunciar} />
      ) : (
        <Avancado anunciar={anunciar} />
      )}
    </div>
  );
}

function Chave({
  id,
  titulo,
  texto,
  ligada,
  aoMudar,
}: {
  id: string;
  titulo: string;
  texto?: string;
  ligada: boolean;
  aoMudar: (v: boolean) => void;
}) {
  return (
    <div className="aj-linha">
      <div className="aj-texto">
        <label htmlFor={id}>{titulo}</label>
        {texto && <span id={`${id}-t`}>{texto}</span>}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={ligada}
        className="aj-chave"
        checked={ligada}
        aria-describedby={texto ? `${id}-t` : undefined}
        onChange={(e) => aoMudar(e.target.checked)}
      />
    </div>
  );
}

const NOMES_TECLAS: Record<string, string> = {
  Control: "Ctrl",
  Alt: "Alt",
  Shift: "Shift",
  Meta: "⌘",
  Command: "⌘",
  Space: "Espaço",
  CommandOrControl: "Ctrl",
};

/** Do teclado do navegador para o acelerador do Electron ("Control+Alt+Space"). */
function acelerador(e: KeyboardEvent): string | null {
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Command"].filter(
    Boolean,
  ) as string[];
  if (["Control", "Alt", "Shift", "Meta"].includes(e.key) || mods.length === 0) return null;
  const tecla =
    e.code === "Space"
      ? "Space"
      : /^Key[A-Z]$/.test(e.code)
        ? e.code.slice(3)
        : /^Digit\d$/.test(e.code)
          ? e.code.slice(5)
          : null;
  return tecla ? [...mods, tecla].join("+") : null;
}

function EsteApp({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  const app = ponte();
  const [aj, setAj] = useState<Ajustes | null>(null);
  const [info, setInfo] = useState<InfoApp | null>(null);
  const [ouvindo, setOuvindo] = useState(false);
  const [procurando, setProcurando] = useState(false);

  useEffect(() => {
    app?.ajustes().then(setAj, () => {});
    app?.info().then(setInfo, () => {});
  }, [app]);

  useEffect(() => {
    if (!ouvindo || !app) return;
    const ouvir = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.key === "Escape") return setOuvindo(false);
      const a = acelerador(e);
      if (!a) return;
      setOuvindo(false);
      app.mudarAjustes({ atalho: a }).then(
        (novo) => {
          setAj(novo);
          app.info().then(setInfo, () => {});
          anunciar("Atalho trocado.");
        },
        () => {},
      );
    };
    window.addEventListener("keydown", ouvir, true);
    return () => window.removeEventListener("keydown", ouvir, true);
  }, [ouvindo, app, anunciar]);

  if (!app || !aj) return null;
  const mudar = (p: Partial<Ajustes>) => {
    setAj({ ...aj, ...p });
    app.mudarAjustes(p).then(setAj, () => {});
  };
  const sistema = info?.nomeDoSistema || "o sistema";
  const teclas = (info?.atalho?.length ? info.atalho : aj.atalho.split("+")).map((t) => NOMES_TECLAS[t] ?? t);
  const telas = info?.telas
    ? ` · telas conferidas em ${new Date(info.telas.conferidasEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${new Date(info.telas.conferidasEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
    : "";

  return (
    <div className="aj-secoes">
      <section>
        <h2>Ao ligar o computador</h2>
        <Chave
          id="aj-sistema"
          titulo={`Abrir a Alice com o ${sistema}`}
          texto={`Ela liga sozinha quando você entra no ${sistema}.`}
          ligada={aj.abrirComSistema}
          aoMudar={(v) => mudar({ abrirComSistema: v })}
        />
        <Chave
          id="aj-bandeja"
          titulo="Começar só na bandeja"
          texto="Sem abrir a janela."
          ligada={aj.comecarNaBandeja}
          aoMudar={(v) => mudar({ comecarNaBandeja: v })}
        />
      </section>
      <section>
        <h2>Janela e atalho</h2>
        <Chave
          id="aj-fechar"
          titulo="Fechar a janela deixa a Alice ligada"
          texto="Ela continua na bandeja. Para desligar, use o menu do ícone."
          ligada={aj.fecharDeixaLigada}
          aoMudar={(v) => mudar({ fecharDeixaLigada: v })}
        />
        <div className="aj-linha">
          <div className="aj-texto">
            <span className="aj-rotulo">Atalho Perguntar à Alice</span>
            <span>Abre a caixa de pergunta de qualquer programa.</span>
          </div>
          <div className="aj-atalho">
            <span className="aj-teclas" aria-live="polite">
              {teclas.map((t) => (
                <kbd key={t}>{t}</kbd>
              ))}
            </span>
            <button type="button" className="btn-pc" aria-pressed={ouvindo} onClick={() => setOuvindo(!ouvindo)}>
              Mudar
            </button>
          </div>
        </div>
      </section>
      <section>
        <h2>Notificações</h2>
        {aj.notificarLembretes !== undefined && (
          <Chave
            id="aj-n-lembretes"
            titulo="Lembretes"
            texto="Desligado, eles não aparecem na tela deste PC. Continuam em Avisos e no celular."
            ligada={aj.notificarLembretes}
            aoMudar={(v) => mudar({ notificarLembretes: v })}
          />
        )}
        <Chave
          id="aj-n-aprov"
          titulo="Aprovações"
          texto="Mensagens, convites e pedidos de segredo esperando o seu sim."
          ligada={aj.notificarAprovacoes}
          aoMudar={(v) => mudar({ notificarAprovacoes: v })}
        />
        <Chave
          id="aj-n-rel"
          titulo="Relatórios das frentes"
          ligada={aj.notificarRelatorios}
          aoMudar={(v) => mudar({ notificarRelatorios: v })}
        />
        <Chave
          id="aj-n-pecas"
          titulo="Quando uma peça para e não volta"
          ligada={aj.notificarPecas}
          aoMudar={(v) => mudar({ notificarPecas: v })}
        />
        <Chave
          id="aj-n-conteudo"
          titulo="Mostrar o conteúdo nas notificações"
          texto='Desligue se você compartilha a tela. Elas passam a dizer só o tipo, como "Um lembrete para você" ou "Uma aprovação nova".'
          ligada={aj.mostrarConteudo}
          aoMudar={(v) => mudar({ mostrarConteudo: v })}
        />
      </section>
      <ArquivosEmAjustes api={api} anunciar={anunciar} />
      <section>
        <h2>Atualizações</h2>
        <Chave
          id="aj-atualizar"
          titulo="Atualizar sozinha"
          texto="Baixa e confere a versão nova; reinicia de madrugada se você não estiver usando."
          ligada={aj.atualizarSozinha}
          aoMudar={(v) => mudar({ atualizarSozinha: v })}
        />
        <p className="aj-versoes">
          App {info?.versao ?? ""}
          {info?.telas ? ` · Alice ${info.telas.versao}` : ""}
          {telas}
        </p>
        <button
          type="button"
          className="btn-pc"
          disabled={procurando}
          onClick={() => {
            setProcurando(true);
            app
              .procurarAtualizacao()
              .then(() => anunciar("Procurei: se houver versão nova, ela aparece em Este computador."))
              .catch(() => anunciar("Não consegui procurar agora."))
              .finally(() => setProcurando(false));
          }}
        >
          Procurar agora
        </button>
      </section>
    </div>
  );
}

function Avancado({ anunciar }: { anunciar: (t: string) => void }) {
  const app = ponte();
  const [arquivo, setArquivo] = useState("");
  const [original, setOriginal] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [erros, setErros] = useState<ErroConfig[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [sistema, setSistema] = useState("");
  const pedido = useRef(0);

  useEffect(() => {
    app?.info().then(
      (i) => setSistema(i.sistema),
      () => {},
    );
    app?.config().then(
      (c) => {
        setArquivo(c.arquivo);
        setOriginal(c.texto);
        setTexto(c.texto);
      },
      () => {},
    );
  }, [app]);

  const conferir = useCallback(
    (t: string) => {
      const n = ++pedido.current;
      app?.conferirConfig(t).then(
        (r) => n === pedido.current && setErros(r.erros),
        () => {},
      );
    },
    [app],
  );
  useEffect(() => {
    if (original === null) return;
    const t = setTimeout(() => conferir(texto), 300);
    return () => clearTimeout(t);
  }, [texto, original, conferir]);

  if (!app || original === null) return null;
  const mudou = texto !== original;

  return (
    <div className="aj-secoes">
      <div className="aj-nota">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 9l3 3-3 3M12 15h5" />
        </svg>
        <span>
          Para quem conhece a Alice por dentro. Tudo aqui também dá para fazer pela linha de comando, que continua
          funcionando igual.
        </span>
      </div>
      <section>
        <h2>Arquivo de configuração</h2>
        <p className="aj-apoio">
          <code>{arquivo}</code>. Começa vazio. A Alice confere antes de salvar.
        </p>
        <textarea
          className="aj-config"
          aria-label="config.toml"
          spellCheck={false}
          value={texto}
          aria-invalid={erros.length > 0}
          aria-describedby={erros.length ? "aj-erros" : undefined}
          onChange={(e) => setTexto(e.target.value)}
        />
        {erros.length > 0 && (
          <ul className="aj-erros" id="aj-erros">
            {erros.map((e) => (
              <li key={`${e.linha}${e.mensagem}`}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 4l9 16H3z" />
                  <path d="M12 10v4M12 17v.5" />
                </svg>
                {e.linha ? `Linha ${e.linha}: ${e.mensagem}` : e.mensagem}
              </li>
            ))}
          </ul>
        )}
        <div className="pc-botoes aj-salvar">
          <button
            type="button"
            className="btn-pc primario"
            disabled={!mudou || erros.length > 0 || salvando}
            onClick={() => {
              setSalvando(true);
              app
                .salvarConfig(texto)
                .then((r) => {
                  if (r.erros?.length) return setErros(r.erros);
                  setOriginal(texto);
                  anunciar("Salvo. A Alice está reiniciando.");
                })
                .catch(() => anunciar("Não consegui salvar."))
                .finally(() => setSalvando(false));
            }}
          >
            Salvar e reiniciar
          </button>
          <button type="button" className="btn-pc" disabled={!mudou} onClick={() => setTexto(original)}>
            Desfazer mudanças
          </button>
        </div>
      </section>
      <section>
        <h2>Ferramentas</h2>
        <ul className="aj-ferramentas">
          <li>
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
            <div className="aj-texto">
              <span className="aj-rotulo">Pasta da Alice</span>
              <span>
                Abre a pasta .alice{" "}
                {sistema === "win32"
                  ? "no Explorador de Arquivos"
                  : sistema === "darwin"
                    ? "no Finder"
                    : "no gerenciador de arquivos"}
                .
              </span>
            </div>
            <button type="button" className="btn-pc" onClick={() => app.abrirPasta("alice")}>
              Abrir
            </button>
          </li>
          <li>
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M7 9l3 3-3 3M12 15h5" />
            </svg>
            <div className="aj-texto">
              <span className="aj-rotulo">Terminal da Alice</span>
              <span>Abre o terminal do sistema já na pasta da Alice, com os comandos alice no caminho.</span>
            </div>
            <button type="button" className="btn-pc" onClick={() => app.abrirTerminal()}>
              Abrir
            </button>
          </li>
          <ClienteProprio />
          <ReconstruirGrafo />
          <Versoes />
        </ul>
      </section>
    </div>
  );
}

/** Cliente OAuth próprio (quadros PcAvancadoPecas e PcAvancadoFerramentas, aprovados em 21/12/2026). */
function ClienteProprio() {
  const app = ponte();
  const [c, setC] = useState<ClienteOauth | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    app?.clienteOauth?.().then(setC, () => {});
  }, [app]);
  if (!app?.clienteOauth || !c) return null;
  const desde = c.desde ? new Date(c.desde).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
  return (
    <li className="aj-ferramenta-coluna">
      <div className="aj-ferramenta-linha">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M8 11V8a4 4 0 0 1 8 0v3M5 11h14v9H5zM12 15v2" />
        </svg>
        <div className="aj-texto">
          <span className="aj-rotulo">Cliente OAuth próprio</span>
          <span>
            {c.proprio
              ? `Usando o seu projeto do Google Cloud desde ${desde}. As contas do Google conectadas antes precisam ser conectadas de novo, em Conectores.`
              : "Para usar o seu projeto do Google Cloud no lugar do da Alice. Pede o arquivo JSON baixado de lá."}
          </span>
        </div>
        {c.proprio ? (
          <button
            type="button"
            className="btn-pc"
            onClick={() =>
              app.voltarClienteOauth?.().then(
                (x) => {
                  setErro(false);
                  setC(x);
                },
                () => {},
              )
            }
          >
            Voltar para o da Alice
          </button>
        ) : (
          <button
            type="button"
            className="btn-pc"
            onClick={() =>
              app.importarClienteOauth?.().then(
                (x) => {
                  if (!x) return;
                  if ("erro" in x) return setErro(true);
                  setErro(false);
                  setC(x);
                },
                () => {},
              )
            }
          >
            Importar arquivo
          </button>
        )}
      </div>
      {erro && (
        <div role="note" className="aj-erro-nota">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 4l9 16H3z" />
            <path d="M12 10v4M12 17v.5" />
          </svg>
          <div>
            Esse arquivo não é o de um cliente OAuth do Google. No Google Cloud, abra Credenciais, escolha o seu cliente
            do tipo "App para computador" e use Baixar JSON.
          </div>
        </div>
      )}
    </li>
  );
}
