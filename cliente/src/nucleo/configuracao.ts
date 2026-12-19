import { type Transporte, transporteLocal } from "./transporte";

/**
 * Qual transporte usar. Hoje só existe o local: o app servido pela alice-api fala com ela no mesmo
 * endereço. Quando a UI passar a ser servida pela VPS, o app pareado usa o relay (mesma interface).
 * `ALICE_API` na janela permite apontar o app para outra alice-api durante o desenvolvimento.
 */
export function transporteDaConfiguracao(): Transporte {
  const base = (globalThis as { ALICE_API?: string }).ALICE_API ?? "";
  return transporteLocal(base);
}
