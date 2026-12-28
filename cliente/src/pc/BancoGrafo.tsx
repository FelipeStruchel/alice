/**
 * Ajustes > Memória: o banco do grafo que já existe. Quadros 1 e 2 de "Ajustes: banco do grafo que já existe"
 * (aprovados em 21/12/2026) e 3 a 5 de "Banco do grafo que já existe: os estados que faltavam" (28/12/2026), no
 * canvas "Alice: peças instaláveis".
 */
import { useEffect, useRef, useState } from "react";
import type { EstimativaGrafo, Memoria, PedidoBanco, ponte, TesteBanco } from "./appPc";
import { dolares } from "./ReconstruirGrafo";
import { Aviso, Janela, LinhaPeca } from "./TelaMemoria";

type Ponte = NonNullable<ReturnType<typeof ponte>>;
const PROVEDOR: Record<string, string> = { gemini: "o Gemini", deepseek: "o DeepSeek", openai: "a OpenAI" };
const ESPERA_DOCKER_MS = 120_000;

export function LinhaBancoGrafo({
  g,
  app,
  aoMudar,
}: {
  g: Memoria["grafo"];
  app: Ponte;
  aoMudar: (m: Memoria) => void;
}) {
  const [janela, setJanela] = useState<"usar" | "voltar" | null>(null);
  const banco = g.banco;
  if (banco) {
    return (
      <>
        <div className="aj-linha">
          <div className="aj-texto">
            <span className="aj-rotulo">Banco do grafo</span>
            <span>
              Um banco que já existia neste PC, em {banco.endereco}
              {banco.docker ? ", no Docker Desktop" : ""}. Ligar, desligar e atualizar esse banco ficam com você.
            </span>
          </div>
          {app.voltarParaPecaDoGrafo && (
            <button type="button" className="btn-pc pequeno" onClick={() => setJanela("voltar")}>
              Voltar para a peça da Alice
            </button>
          )}
        </div>
        <p className="mem-nota">
          Voltar para a peça deixa o seu banco como está: a peça monta um grafo novo a partir do log, com o custo de
          reconstruir.
        </p>
        {janela === "voltar" && (
          <JanelaVoltar banco={banco.endereco} app={app} aoMudar={aoMudar} aoFechar={() => setJanela(null)} />
        )}
      </>
    );
  }
  if (!g.peca) return null;
  const usar =
    g.peca.instalada && g.peca.trabalhando !== "instalar" && app.testarBanco ? (
      <button type="button" className="btn-pc pequeno" onClick={() => setJanela("usar")}>
        Usar um que já existe
      </button>
    ) : undefined;
  return (
    <>
      <LinhaPeca peca={g.peca} titulo="Banco do grafo" app={app} aoMudar={aoMudar} extra={usar} />
      {janela === "usar" && <JanelaUsar app={app} aoMudar={aoMudar} aoFechar={() => setJanela(null)} />}
    </>
  );
}

const OK = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
const CADEADO = (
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
    <rect x="4" y="10" width="16" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </svg>
);

function Resultado({ r, endereco, abrirDocker }: { r: TesteBanco; endereco: string; abrirDocker: () => void }) {
  if (r.resultado === "ok")
    return (
      <p className="mem-com-icone mem-ok" role="status">
        {OK}Conectou. O banco tem {(r.nos ?? 0).toLocaleString("pt-BR")} nós e está na versão {r.versao}.
      </p>
    );
  if (r.resultado === "recusou")
    return (
      <p className="mem-com-icone bg-recusou" role="alert">
        <Aviso />
        Não conectou: o banco recusou o usuário ou a senha.
      </p>
    );
  if (r.resultado === "docker_fechado")
    return (
      <div className="mem-alerta atencao" role="alert">
        <Aviso />
        <div>
          Não conectou: o Docker Desktop está fechado, e o banco roda nele.
          <div>
            <button type="button" className="btn-pc pequeno bg-abrir" onClick={abrirDocker}>
              Abrir o Docker Desktop
            </button>
          </div>
        </div>
      </div>
    );
  const texto =
    r.resultado === "versao"
      ? r.versao === "antiga"
        ? "Não conectou: o banco está numa versão antiga, e a Alice precisa da 5.26 ou mais nova."
        : `Não conectou: o banco está na versão ${r.versao}, e a Alice precisa da 5.26 ou mais nova.`
      : r.resultado === "endereco"
        ? "Não conectou: o endereço precisa ser como bolt://127.0.0.1:7687."
        : `Não conectou: nada respondeu em ${endereco}. Confira se o banco está ligado e se o endereço e a porta estão certos.`;
  return (
    <div className="mem-alerta erro" role="alert">
      <Aviso />
      <div>{texto}</div>
    </div>
  );
}

function JanelaUsar({ app, aoMudar, aoFechar }: { app: Ponte; aoMudar: (m: Memoria) => void; aoFechar: () => void }) {
  const [endereco, setEndereco] = useState("bolt://127.0.0.1:7687");
  const [usuario, setUsuario] = useState("neo4j");
  const [senha, setSenha] = useState("");
  const [docker, setDocker] = useState(true);
  const [abrirSozinha, setAbrirSozinha] = useState(true);
  const [testando, setTestando] = useState(false);
  const [resultado, setResultado] = useState<{ r: TesteBanco; de: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const vivo = useRef(true);
  useEffect(
    () => () => {
      vivo.current = false;
    },
    [],
  );

  const pedido = (): PedidoBanco => ({ endereco, usuario, senha, docker, abrir_docker: docker && abrirSozinha });
  const chave = `${endereco}\n${usuario}\n${senha}\n${docker}`;
  const testar = async (ate = 0) => {
    const t = app.testarBanco;
    if (!t) return;
    setTestando(true);
    try {
      let r = await t(pedido());
      // Depois de abrir o Docker Desktop: testa de novo até o banco subir (ou até 2 minutos).
      while (vivo.current && Date.now() < ate && (r.resultado === "docker_fechado" || r.resultado === "sem_resposta")) {
        await new Promise((ok) => setTimeout(ok, 5000));
        r = await t(pedido());
      }
      if (vivo.current) setResultado({ r, de: chave });
    } catch {
      if (vivo.current) setResultado({ r: { resultado: "sem_resposta" }, de: chave });
    } finally {
      if (vivo.current) setTestando(false);
    }
  };
  const conectou = resultado?.r.resultado === "ok" && resultado.de === chave;
  const usar = () => {
    const u = app.usarBanco;
    if (!u) return;
    setSalvando(true);
    u(pedido()).then(
      (m) => {
        if ("grafo" in m) {
          aoMudar(m);
          aoFechar();
        } else {
          setResultado({ r: m, de: chave });
          setSalvando(false);
        }
      },
      () => setSalvando(false),
    );
  };

  return (
    <Janela
      titulo="Usar um banco de grafo que já existe"
      aoFechar={aoFechar}
      rodape={
        <button type="button" className="btn-pc primario" disabled={!conectou || salvando} onClick={usar}>
          Usar este banco
        </button>
      }
    >
      <p className="mem-janela-texto">
        Para quem já tem um Neo4j rodando neste PC. A Alice só usa o banco: ligar, desligar e atualizar ficam com você.
      </p>
      <div>
        <label htmlFor="bg-endereco" className="mem-janela-rotulo">
          Endereço
        </label>
        <input
          id="bg-endereco"
          className="mem-campo-texto"
          value={endereco}
          spellCheck={false}
          onChange={(e) => setEndereco(e.target.value)}
        />
      </div>
      <div className="bg-par">
        <div>
          <label htmlFor="bg-usuario" className="mem-janela-rotulo">
            Usuário
          </label>
          <input
            id="bg-usuario"
            className="mem-campo-texto"
            value={usuario}
            spellCheck={false}
            onChange={(e) => setUsuario(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="bg-senha" className="mem-janela-rotulo">
            Senha
          </label>
          <input
            id="bg-senha"
            className="mem-campo-texto"
            type="password"
            autoComplete="off"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </div>
      </div>
      <span className="mem-com-icone bg-cofre">{CADEADO}A senha vai direto para o cofre.</span>
      <label className="mem-aceite">
        <input type="checkbox" checked={docker} onChange={(e) => setDocker(e.target.checked)} />
        Esse banco roda no Docker Desktop
      </label>
      {docker && (
        <div className="bg-sozinha">
          <div className="aj-texto">
            <span className="aj-rotulo" id="bg-sozinha-t">
              Abrir o Docker Desktop sozinha
            </span>
            <span>Se ele estiver fechado quando a Alice ligar, ela abre e espera o banco subir.</span>
          </div>
          <input
            type="checkbox"
            role="switch"
            aria-checked={abrirSozinha}
            aria-labelledby="bg-sozinha-t"
            className="aj-chave"
            checked={abrirSozinha}
            onChange={(e) => setAbrirSozinha(e.target.checked)}
          />
        </div>
      )}
      <div>
        <button
          type="button"
          className="btn-pc pequeno"
          disabled={testando || !endereco.trim() || !usuario.trim()}
          onClick={() => testar()}
        >
          {testando ? "Testando..." : "Testar a conexão"}
        </button>
      </div>
      {testando && <p className="mem-janela-texto escuro">Conferindo o banco em {endereco}...</p>}
      {!testando && resultado && resultado.de === chave && (
        <Resultado
          r={resultado.r}
          endereco={endereco}
          abrirDocker={() => {
            app.abrirDocker?.().catch(() => {});
            testar(Date.now() + ESPERA_DOCKER_MS);
          }}
        />
      )}
    </Janela>
  );
}

function JanelaVoltar({
  banco,
  app,
  aoMudar,
  aoFechar,
}: {
  banco: string;
  app: Ponte;
  aoMudar: (m: Memoria) => void;
  aoFechar: () => void;
}) {
  const [est, setEst] = useState<EstimativaGrafo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    app.estimativaGrafo?.().then(setEst, () => setEst({ erro: "banco" }));
  }, [app]);
  const tempo = (m: number) => (m <= 1 ? "cerca de 1 minuto" : m < 60 ? `uns ${m} minutos` : "mais de 1 hora");
  return (
    <Janela
      titulo="Voltar para a peça da Alice?"
      aoFechar={aoFechar}
      rodape={
        <button
          type="button"
          className="btn-pc primario"
          disabled={ocupado}
          onClick={() => {
            const v = app.voltarParaPecaDoGrafo;
            if (!v) return;
            setOcupado(true);
            v().then(
              (m) => {
                aoMudar(m);
                aoFechar();
              },
              () => setOcupado(false),
            );
          }}
        >
          Voltar para a peça
        </button>
      }
    >
      <p className="mem-janela-texto">
        A Alice para de usar o banco em {banco} e deixa ele como está. A peça Memória em grafo monta um grafo novo a
        partir do log.
      </p>
      {est && !("erro" in est) && (
        <dl className="rg-fatos">
          <dt>Lembranças</dt>
          <dd>{est.lembrancas.toLocaleString("pt-BR")}</dd>
          <dt>Custo estimado</dt>
          <dd>
            {dolares(est.usd)}
            {est.provedor && PROVEDOR[est.provedor] ? `, com ${PROVEDOR[est.provedor]}` : ""}
          </dd>
          <dt>Tempo estimado</dt>
          <dd>{tempo(est.minutos)}</dd>
        </dl>
      )}
      {!est && <p className="mem-janela-texto escuro">Calculando o custo...</p>}
    </Janela>
  );
}
