import { useEffect, useId, useRef, useState } from "react";
import { type LembrancaSabe, quemDisse, textoSabe } from "../../nucleo";
import { Ic } from "../pecas";

/** O texto abre para editar no lugar da linha. A mensagem de outra pessoa não muda: o campo começa vazio e o que ele
 * escreve vira o que vale. */
export function Editor({
  l,
  meta,
  aoSalvar,
  aoFechar,
}: {
  l: LembrancaSabe;
  meta: React.ReactNode;
  aoSalvar: (texto: string) => Promise<unknown>;
  aoFechar: () => void;
}) {
  const deOutra = l.de === "whatsapp" && l.quem !== "felipe" && !l.corrigida_em;
  const antes = textoSabe(l.texto);
  const [texto, setTexto] = useState(deOutra ? "" : antes);
  const [indo, setIndo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useEffect(() => {
    const c = campo.current;
    if (!c) return;
    c.focus();
    c.setSelectionRange(c.value.length, c.value.length);
  }, []);
  const quem = quemDisse(l.quem);
  const limpo = texto.trim();
  return (
    <form
      className="sb-editor"
      aria-label={`Corrigir: ${antes.slice(0, 60)}`}
      onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        setFalhou(false);
        try {
          await aoSalvar(limpo);
        } catch {
          setFalhou(true);
          setIndo(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !indo) aoFechar();
      }}
    >
      {deOutra && (
        <p className="sb-citada">
          <strong>{`${quem} escreveu:`}</strong> {antes}
        </p>
      )}
      <label htmlFor={id}>O certo é</label>
      <textarea
        ref={campo}
        id={id}
        rows={2}
        maxLength={4000}
        value={texto}
        readOnly={indo}
        aria-describedby={`${id}-d`}
        placeholder={deOutra ? `Por exemplo: ${quem} chega às 18h e leva os doces` : undefined}
        onChange={(e) => setTexto(e.target.value)}
      />
      {falhou && (
        <p className="lb-nao-entendi" role="alert">
          <Ic n="alert" t={16} e="2" />
          <span>Não consegui salvar agora. O seu texto continua aqui.</span>
        </p>
      )}
      <p className="sb-dica" id={`${id}-d`}>
        {deOutra
          ? `Quando esse assunto aparecer, uso o que você escrever aqui, e não a mensagem de ${quem}.`
          : "Passo a usar a sua versão. A antiga fica guardada só para você consultar."}
      </p>
      <div className="lb-botoes">
        <button className="lb-btn" type="submit" disabled={indo || !limpo || (!deOutra && limpo === antes)}>
          {indo ? "Salvando" : falhou ? "Tentar de novo" : "Salvar a correção"}
        </button>
        <button className="lb-btn sec" type="button" disabled={indo} onClick={aoFechar}>
          Cancelar
        </button>
      </div>
      <span>{meta}</span>
    </form>
  );
}
