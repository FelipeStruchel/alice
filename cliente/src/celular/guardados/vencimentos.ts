/** "A chave do clima venceu": marcado no próprio celular para o dia em que vence, e toca com o PC desligado. */
import { useCallback, useEffect } from "react";
import { AppState } from "react-native";
import { type ApiAlice, vencimentosParaMarcar } from "../../nucleo";
import { marcarAvisosDoCofre } from "../avisosDoSistema";

export function useAvisosDoCofre(api: ApiAlice | undefined, pcLigado: boolean, avisar: boolean) {
  const acertar = useCallback(() => {
    if (!avisar) marcarAvisosDoCofre([]).catch(() => {});
    else if (api && pcLigado)
      api
        .cofre()
        .then((c) => marcarAvisosDoCofre(vencimentosParaMarcar(c.itens, new Date())))
        .catch(() => {});
  }, [api, pcLigado, avisar]);
  useEffect(() => {
    acertar();
    const s = AppState.addEventListener("change", (e) => e === "active" && acertar());
    return () => s.remove();
  }, [acertar]);
}
