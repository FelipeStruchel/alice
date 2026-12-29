import { expect, test } from "vitest";
import { abrirComALoja, NA_LOJA } from "../src/main/loja";

test("fora do pacote da Store, nada muda", () => {
  expect(NA_LOJA).toBe(false);
});

test("pede ao ajudante do pacote e devolve o estado que o Windows respondeu", async () => {
  const pedidos: string[][] = [];
  const rodar = ((c: string, a: string[], _o: object, f: (e: null, s: string) => void) => {
    pedidos.push([c, ...a]);
    f(null, "DisabledByUser\r\n");
  }) as never;
  expect(await abrirComALoja(true, "r", rodar)).toBe("DisabledByUser");
  await abrirComALoja(false, "r", rodar);
  expect(pedidos.map((p) => p[1])).toEqual(["ligar", "desligar"]);
});
