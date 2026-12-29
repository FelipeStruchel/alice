/**
 * "Falta o Chrome" no PC (canvas "Alice: navegador no app", seção t7, aprovada em 20/12/2026): a Alice instala o
 * Google Chrome normal pelo instalador oficial do Google; ou usa o Edge que já está aqui; ou você instala e ela
 * percebe sozinha. Os passos (baixando, conferindo, instalando ou a senha do Mac e do Linux, abrindo, testando) e
 * "Não consegui instalar o Chrome", com o motivo.
 */
import { useEffect, useState } from "react";
import { type AcaoPecaNavegador, type ApiAlice, MB, type PecaNavegador } from "../nucleo";
import { type Passo, Passos, useEstiloPecaNavegador, usePecaNavegador } from "./NavegadorPeca";
import { Ic } from "./pecas";

const NOME_SISTEMA = { windows: "Windows", mac: "Mac", linux: "Linux" } as const;

type Props = { api: ApiAlice; anunciar: (t: string) => void };

/** #/conectores/navegador/chrome */
export function TelaFaltaChrome({ api, anunciar }: Props) {
  useEstiloPecaNavegador();
  const { peca, lida, agir } = usePecaNavegador(api);
  const [aviso, setAviso] = useState<string | null>(null);
  const ic = peca?.instalar_chrome?.instalando ?? null;
  const fase = peca?.ligando?.fase;

  useEffect(() => {
    if (!lida) return;
    if (!peca) location.hash = "#/conectores";
    else if (fase === "pronto")
      location.hash = "#/conectores/navegador"; // "O navegador está ligado"
    else if (peca.chrome.achado && !ic && fase !== "abrindo" && fase !== "testando") location.hash = "#/navegador";
  }, [lida, peca, ic, fase]);

  async function fazer(acao: AcaoPecaNavegador, texto: string) {
    setAviso(null);
    try {
      await agir(acao);
      anunciar(texto);
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  if (!peca) return <div className="pagina" />;
  const andando = ic && ic.fase !== "erro";
  const testando = !ic && (fase === "abrindo" || fase === "testando");
  return (
    <div className="pagina">
      <div className="peca-nav">
        <nav aria-label="Trilha" className="trilha">
          <a href="#/conectores">Conectores</a>
          <span className="sep">/</span>
          <span className="aqui">Navegador</span>
        </nav>
        {andando || testando ? <Instalando peca={peca} fazer={fazer} /> : <Escolher peca={peca} fazer={fazer} />}
        {aviso && (
          <p className="msg-form ruim" role="status">
            {aviso}
          </p>
        )}
      </div>
    </div>
  );
}

function Cabeca({ titulo, lide }: { titulo: string; lide: string }) {
  return (
    <div className="cabeca">
      <span aria-hidden="true" className="marca-grande">
        N
      </span>
      <div>
        <h1>{titulo}</h1>
        <p className="lide">{lide}</p>
      </div>
    </div>
  );
}

type Fazer = (acao: AcaoPecaNavegador, texto: string) => Promise<void>;

/** Instalar o Chrome (mais simples), ou usar o Edge, ou instalar você mesmo; depois de um erro, com o motivo. */
function Escolher({ peca, fazer }: { peca: PecaNavegador; fazer: Fazer }) {
  const inst = peca.instalar_chrome;
  const ic = inst?.instalando;
  const falhou = ic?.fase === "erro";
  const sistema = inst?.sistema ?? "windows";
  const tamanho = inst?.tamanho_bytes ? `cerca de ${MB(inst.tamanho_bytes)} MB` : "";
  const instalar = () => fazer("instalar_chrome", "Instalando o Chrome.");
  return (
    <>
      {falhou ? (
        <>
          <Cabeca
            titulo="Não consegui instalar o Chrome"
            lide="Nada ficou pela metade: o que já tinha baixado foi apagado."
          />
          <div className="falhou" role="note">
            <Ic n="alert" t={20} e="2" />
            <div>
              <strong>{ic?.erro}</strong>
              {ic?.motivo === "rede" ? " Quando a internet voltar, dá para tentar de novo do começo." : ""}
            </div>
          </div>
          <div>
            <button type="button" className="btn" onClick={instalar}>
              <Ic n="refresh" t={18} e="2" />
              Tentar de novo
            </button>
          </div>
        </>
      ) : (
        <>
          <Cabeca
            titulo="O navegador precisa de um Chrome"
            lide="Não achei o Chrome neste computador. A Alice pode instalar para você."
          />
          <section className="cartao destaque">
            <div className="topo">
              <Ic n="baixar" t={28} e="1.8" />
              <h2>Instalar o Chrome</h2>
              <span className="selo-simples">Mais simples</span>
            </div>
            <p>
              {`Ela baixa o instalador oficial do Google${tamanho ? ` (${tamanho})` : ""} e instala o Chrome normal. O Chrome fica igual ao de qualquer pessoa. A Alice usa só um perfil dela dentro dele, separado do seu, como já é hoje.`}
            </p>
            {sistema === "windows" ? (
              <p className="senha-nao">
                <Ic n="shield" t={18} e="2" />
                <span>No Windows não pede senha nem administrador: o Chrome fica instalado só para o seu usuário.</span>
              </p>
            ) : (
              <p className="senha-sim">
                <Ic n="lock" t={18} e="2" />
                <span>{`O ${NOME_SISTEMA[sistema]} vai pedir a senha do computador, numa janela dele, para terminar.`}</span>
              </p>
            )}
            <div>
              <button type="button" className="btn" onClick={instalar}>
                <Ic n="baixar" t={18} e="2" />
                Instalar o Chrome
              </button>
            </div>
          </section>
        </>
      )}
      <Outras peca={peca} fazer={fazer} />
    </>
  );
}

function Outras({ peca, fazer }: { peca: PecaNavegador; fazer: Fazer }) {
  return (
    <section className="cartao outras">
      <h2>Ou, se preferir</h2>
      <ul>
        {peca.chrome.edge && (
          <li>
            <div className="info">
              <div className="t">Usar o Microsoft Edge que já está aqui</div>
              <div className="s">Funciona do mesmo jeito, com um perfil só da Alice. Nada muda no seu Edge.</div>
            </div>
            <button
              type="button"
              className="btn sec"
              onClick={() => fazer("usar_edge", "A Alice passa a usar o Microsoft Edge.")}
            >
              Usar o Edge
            </button>
          </li>
        )}
        {peca.instalar_chrome?.pagina && (
          <li>
            <div className="info">
              <div className="t">Instalar o Chrome você mesmo</div>
              <div className="s">
                Abre a página oficial do Chrome no seu navegador. Quando a instalação terminar, a Alice percebe sozinha
                e liga.
              </div>
            </div>
            <a
              className="link"
              href={peca.instalar_chrome.pagina}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                fazer("vigiar_chrome", "Quando o Chrome estiver instalado, a Alice liga sozinha.");
              }}
            >
              <Ic n="externo" t={16} e="2" />
              Abrir a página do Chrome
            </a>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Os passos da instalação, até o teste; no Mac e no Linux, a senha. */
function Instalando({ peca, fazer }: { peca: PecaNavegador; fazer: Fazer }) {
  const inst = peca.instalar_chrome;
  const ic = inst?.instalando ?? null;
  const fase = ic?.fase ?? "abrindo";
  const ligando = peca.ligando?.fase;
  const total = ic?.total || inst?.tamanho_bytes || 0;
  const baixado = ic?.baixado ?? total;
  const ordem = ["baixando", "conferindo", "instalando", "abrindo", "testando"] as const;
  type Etapa = (typeof ordem)[number];
  const agora: Etapa =
    fase === "senha" || fase === "erro"
      ? "instalando"
      : fase === "abrindo"
        ? ligando === "testando"
          ? "testando"
          : "abrindo"
        : fase;
  const qual = (p: Etapa): "feito" | "agora" | "espera" => {
    const i = ordem.indexOf(p);
    const a = ordem.indexOf(agora);
    return i < a ? "feito" : i === a ? "agora" : "espera";
  };
  const senha = fase === "senha";
  const sistema = inst?.sistema ?? "windows";
  const pedeSenha = sistema !== "windows";
  const passos: Passo[] = [
    qual("baixando") === "feito"
      ? { t: "Baixado", s: `${MB(total)} MB do Google`, qual: "feito" as const }
      : {
          t: "Baixando o instalador do Google",
          qual: "agora" as const,
          barra: [baixado, total] as [number, number],
        },
    qual("conferindo") === "feito"
      ? { t: "Assinatura conferida", s: "É o Chrome publicado pelo Google", qual: "feito" as const }
      : { t: "Conferindo a assinatura", s: "Só instala se o arquivo for mesmo do Google", qual: qual("conferindo") },
    senha
      ? {
          t: `O ${NOME_SISTEMA[sistema]} está pedindo a senha do computador`,
          s: `Numa janela do próprio ${NOME_SISTEMA[sistema]}, por cima das outras. A Alice não vê o que você digita.`,
          qual: "agora" as const,
        }
      : {
          t: qual("instalando") === "feito" ? "Chrome instalado" : "Instalando o Chrome",
          s: pedeSenha ? undefined : "Só para o seu usuário, sem pedir administrador",
          qual: qual("instalando"),
        },
    { t: "Abrindo o perfil da Alice pela primeira vez", qual: qual("abrindo") },
    { t: "Testando: abrir e fechar uma página", qual: qual("testando") },
  ];
  const podeCancelar = fase === "baixando" || fase === "conferindo" || senha;
  return (
    <>
      <Cabeca
        titulo="Instalando o Chrome"
        lide={
          senha
            ? "Falta um passo seu."
            : `Pode sair desta tela: o andamento fica na linha do Navegador em Conectores, como “Instalando o Chrome, ${MB(baixado)} de ${MB(total)} MB”.`
        }
      />
      <Passos passos={passos} />
      <div className="botoes">
        {senha && sistema === "mac" && (
          <button
            type="button"
            className="btn sec"
            onClick={() => fazer("mostrar_senha", "Janela da senha na frente.")}
          >
            Mostrar a janela da senha
          </button>
        )}
        {podeCancelar && (
          <button
            type="button"
            className="btn texto-perigo"
            onClick={() => fazer("cancelar_chrome", "Cancelado. O que já tinha baixado foi apagado.")}
          >
            Cancelar
          </button>
        )}
      </div>
    </>
  );
}
