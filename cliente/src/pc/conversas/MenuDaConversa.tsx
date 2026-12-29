/** Os três pontos de uma conversa: fixar, mudar de lugar, renomear e, no alto dela, procurar nela. */
import { useState } from "react";
import { type Conversa, nomeDaConversa } from "../../nucleo";
import { useEstiloLembretes } from "../lembretes/comum";
import { Menu } from "../Menu";
import { Ic } from "../pecas";
import { atalho, useDasConversas } from "./contexto";

export function MenuDaConversa({
  c,
  renomear,
  procurarNela,
}: {
  c: Conversa;
  renomear: () => void;
  /** só no alto da conversa: na barra, o menu não tem esta linha e abre fora dela */
  procurarNela?: () => void;
}) {
  useEstiloLembretes(); // o menu é o de Avisos
  const { lista, porNoAlto, tirarDoAlto, mover } = useDasConversas();
  const [aberto, setAberto] = useState(false);
  const noAlto = !!procurarNela;
  const fixadas = (lista ?? []).filter((x) => x.fixada);
  const i = fixadas.findIndex((x) => x.id === c.id);
  const fixada = i >= 0;
  const item = (icone: Parameters<typeof Ic>[0]["n"], texto: string, fazer: () => void, tecla?: string) => (
    <button type="button" role="menuitem" onClick={fazer}>
      <Ic n={icone} t={18} e="1.9" />
      {texto}
      {tecla && <small>{tecla}</small>}
    </button>
  );
  return (
    <span className="cv-menu">
      <button
        type="button"
        className="cv-pontos"
        aria-label={noAlto ? "Mais ações desta conversa" : `Mais ações: ${nomeDaConversa(c)}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => setAberto((x) => !x)}
      >
        <Ic n="mais" t={noAlto ? 20 : 18} e="2" />
      </button>
      {aberto && (
        <Menu rotulo={`Ações de ${nomeDaConversa(c)}`} solto={!noAlto} aoFechar={() => setAberto(false)}>
          {fixada
            ? item("x", "Tirar das fixadas", () => tirarDoAlto(c))
            : item("alfinete", "Fixar no alto", () => porNoAlto(c))}
          {i > 0 && item("up", "Mover para cima", () => mover(c, i - 1))}
          {fixada && i < fixadas.length - 1 && item("down", "Mover para baixo", () => mover(c, i + 1))}
          {item("pen", "Renomear", renomear, "F2")}
          {procurarNela && item("search", "Procurar nesta conversa", procurarNela, atalho("F"))}
        </Menu>
      )}
    </span>
  );
}
