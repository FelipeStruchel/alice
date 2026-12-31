/** O que só dá para resolver no computador: a pergunta fica esperando lá, com um aviso, e o celular diz que deixou. */
import { useState } from "react";
import type { ApiAlice } from "../../nucleo";

export const NO_PC = "no_pc";
export const DEIXEI_NO_PC = "Deixei o aviso no PC de casa. Ele abre esta conversa lá.";

export function useEsperaNoPc(api: ApiAlice, id: string, antes: string | null) {
  const [resolvida, setResolvida] = useState(antes);
  const [erro, setErro] = useState<string | null>(null);
  const resolver = (como: string) => {
    setErro(null);
    api.responderPergunta(id, como).then(
      () => setResolvida(como),
      (e: Error) => setErro(e.message),
    );
  };
  return { resolvida, erro, resolver };
}
