/** O menu de um arquivo (três pontinhos ou botão direito) e o recado que fica depois de salvar ou abrir. */
import { useState } from "react";
import { abrirNoPrograma, type TipoArquivo } from "../../nucleo";
import { Menu } from "../Menu";
import { Ic } from "../pecas";
import type { AcoesDoArquivo, Recado } from "./contexto";

export function MenuDoArquivo({
  nome,
  tipo,
  acoes,
  apagar,
  aoFechar,
}: {
  nome: string;
  tipo: TipoArquivo;
  acoes: AcoesDoArquivo;
  apagar: () => void;
  aoFechar: () => void;
}) {
  return (
    <Menu rotulo={`Ações: ${nome}`} aoFechar={aoFechar}>
      {tipo === "foto" ? (
        <button type="button" role="menuitem" onClick={acoes.copiarImagem}>
          <Ic n="copiar" t={18} e="1.9" />
          Copiar a imagem
        </button>
      ) : (
        acoes.abrirFora && (
          <button type="button" role="menuitem" onClick={acoes.abrirFora}>
            <Ic n="externo" t={18} e="1.9" />
            {abrirNoPrograma(tipo)}
          </button>
        )
      )}
      <button type="button" role="menuitem" onClick={acoes.salvar}>
        <Ic n="baixar" t={18} e="1.9" />
        Salvar uma cópia
      </button>
      {acoes.mostrar && (
        <button type="button" role="menuitem" onClick={acoes.mostrar}>
          <Ic n="pasta" t={18} e="1.9" />
          Mostrar na pasta
        </button>
      )}
      <button type="button" role="menuitem" className="perigo" onClick={apagar}>
        <Ic n="trash" t={18} e="1.9" />
        Apagar
      </button>
    </Menu>
  );
}

/** Os três pontinhos de um cartão. */
export function TresPontos({ nome, ...p }: Omit<Parameters<typeof MenuDoArquivo>[0], "aoFechar">) {
  const [aberto, setAberto] = useState(false);
  return (
    <span className="aq-tres aq-menu">
      <button
        type="button"
        aria-label={`Mais ações: ${nome}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => setAberto((x) => !x)}
      >
        <Ic n="mais" t={20} e="2" />
      </button>
      {aberto && <MenuDoArquivo nome={nome} {...p} aoFechar={() => setAberto(false)} />}
    </span>
  );
}

/** `salvar`: sem ele, o botão "Escolher outra pasta" está em outro lugar da tela. */
export function Recados({ recado: r, salvar }: { recado: Recado | null; salvar?: () => void }) {
  if (!r) return null;
  if (r.tipo === "salva" || r.tipo === "baixando")
    return (
      <div className="aq-recados">
        <p role="status">
          <span className="ok">
            <Ic n="check" t={18} e="2.2" />
          </span>
          <span>{r.tipo === "salva" ? `Cópia salva em ${r.onde}.` : "O navegador está baixando a cópia."}</span>
          {r.tipo === "salva" && r.mostrar && (
            <button type="button" className="aq-link" onClick={r.mostrar}>
              Mostrar na pasta
            </button>
          )}
        </p>
      </div>
    );
  return (
    <div className="aq-recados">
      <p role="alert" className="ruim">
        <Ic n="alert" t={18} e="2" />
        <span>
          {r.tipo === "nao_salvou" ? "Não consegui salvar nessa pasta. O arquivo continua aqui na conversa." : r.texto}{" "}
          {r.tipo === "nao_salvou" && salvar && (
            <button type="button" className="aq-link" onClick={salvar}>
              Escolher outra pasta
            </button>
          )}
        </span>
      </p>
    </div>
  );
}
