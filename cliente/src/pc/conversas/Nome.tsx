/** O nome da conversa virando campo, na barra e no alto da conversa. */
import { useEffect, useRef } from "react";
import { useNome } from "../../comum/useNome";
import { type Conversa, FRASES_CONVERSAS, LETRAS_DO_NOME } from "../../nucleo";
import { Onda } from "../icones";
import { Alerta } from "../lembretes/comum";
import { useDasConversas } from "./contexto";

export function CampoDoNome({ c, noAlto, aoFechar }: { c: Conversa; noAlto?: boolean; aoFechar: () => void }) {
  const { api, darNome } = useDasConversas();
  const n = useNome(api, c, (titulo) => darNome(c, titulo));
  const caixa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    campo.current?.focus();
    campo.current?.select();
  }, []);
  // o nome dela entra no campo já escolhido, para ele aceitar ou escrever por cima
  useEffect(() => {
    if (n.dela === "deu") campo.current?.focus();
  }, [n.dela]);
  const salvar = async () => (await n.salvar()) && aoFechar();
  return (
    // biome-ignore lint/a11y/useSemanticElements: o campo já tem nome; o grupo só junta os botões dele
    <div
      ref={caixa}
      role="group"
      aria-label="Mudar o nome da conversa"
      className={noAlto ? "cv-nome alto" : "cv-nome"}
      // na barra, clicar fora também salva; no alto, há os botões
      onBlur={(e) => {
        if (noAlto || caixa.current?.contains(e.relatedTarget) || !document.hasFocus()) return;
        if (n.valor.trim()) salvar();
        else aoFechar();
      }}
    >
      <div className="cv-nome-linha">
        <input
          ref={campo}
          type="text"
          aria-label="Nome da conversa"
          autoComplete="off"
          maxLength={LETRAS_DO_NOME}
          value={n.valor}
          onChange={(e) => n.mudar(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") salvar();
            else if (e.key === "Escape") aoFechar();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
        {noAlto && (
          <>
            <button type="button" className="lb-btn" disabled={!n.podeSalvar} onClick={salvar}>
              {n.naoSalvou ? "Tentar de novo" : "Salvar"}
            </button>
            <button type="button" className="lb-btn texto cv-cancelar" onClick={aoFechar}>
              Cancelar
            </button>
          </>
        )}
      </div>
      {n.dela === "pensando" ? (
        <p role="status" className="cv-pensando">
          <Onda />
          <span>{FRASES_CONVERSAS.pensando}</span>
        </p>
      ) : n.aviso?.erro ? (
        <Alerta>{n.aviso.texto}</Alerta>
      ) : n.aviso ? (
        <p role="status" className="cv-dica-nome">
          {n.aviso.texto}
        </p>
      ) : n.dela === "deu" ? (
        <p className="cv-acoes-nome">
          <button type="button" onClick={n.pedir}>
            Pedir outro
          </button>
          <button type="button" onClick={n.voltar}>
            Voltar ao que estava
          </button>
        </p>
      ) : (
        <p className="cv-acoes-nome">
          <button type="button" onClick={n.pedir}>
            Pedir um nome para a Alice
          </button>
        </p>
      )}
      {!noAlto && !n.aviso && <p className="cv-dica-nome">Enter salva, Esc cancela.</p>}
    </div>
  );
}
