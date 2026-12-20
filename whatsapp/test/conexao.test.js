import assert from "node:assert/strict";
import { test } from "node:test";
import { Conexao } from "../conexao.js";
import { FilaDeEventos } from "../eventos.js";
import { ClienteFalso } from "./falso.js";

test("o WhatsApp Web sem o módulo do nome do aparelho: sobe de novo sem o nome", async () => {
  const pedidos = [];
  const conexao = new Conexao({
    criarCliente: (opcoes) => {
      pedidos.push(opcoes);
      const c = new ClienteFalso();
      if (pedidos.length === 1) {
        c.initialize = async () => {
          throw new TypeError("Cannot read properties of null (reading 'info')");
        };
      }
      return c;
    },
    fila: new FilaDeEventos(),
    jaVinculado: false,
    aparelho: "Alice · PC de casa",
  });
  await conexao.ligar();
  assert.equal(conexao.conexao, "parado");
  assert.equal(conexao.tentativas, 0); // não conta como queda: é outro jeito de abrir
  await conexao.religar();
  assert.deepEqual(pedidos, [{ semNome: false }, { semNome: true }]);
  conexao.cliente.conectar();
  assert.equal(conexao.conexao, "conectado");
  assert.equal(conexao.estado().aparelho, null);
});
