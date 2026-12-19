import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FilaDeEventos } from "../eventos.js";

test("numera, entrega depois de N e esquece o que a Alice já leu", async () => {
  const f = new FilaDeEventos();
  f.adicionar({ tipo: "conexao" });
  f.adicionar({ tipo: "mensagem", texto: "oi" });
  assert.deepEqual(
    (await f.ler(0)).eventos.map((e) => e.seq),
    [1, 2],
  );
  assert.deepEqual(await f.ler(2), { seq: 2, eventos: [] });
  assert.equal(f.pendentes, 0); // o texto não fica guardado depois de lido
});

test("a espera longa acorda quando chega um evento", async () => {
  const f = new FilaDeEventos();
  setTimeout(() => f.adicionar({ tipo: "conexao" }), 50);
  const inicio = Date.now();
  const r = await f.ler(0, 5000);
  assert.equal(r.eventos.length, 1);
  assert.ok(Date.now() - inicio < 2000);
});

test("a sequência continua depois de reiniciar, sem guardar conteúdo", async () => {
  const arquivo = join(mkdtempSync(join(tmpdir(), "alice-whatsapp-")), "seq.json");
  const f = new FilaDeEventos({ arquivo });
  f.adicionar({ tipo: "mensagem", texto: "segredo" });
  assert.equal(readFileSync(arquivo, "utf8"), '{"seq":1}');
  const g = new FilaDeEventos({ arquivo });
  assert.equal(g.adicionar({ tipo: "conexao" }), 2);
});

test("número da Alice maior que o nosso (arquivo perdido): manda tudo de novo", async () => {
  const f = new FilaDeEventos();
  f.adicionar({ tipo: "conexao" });
  assert.deepEqual(await f.ler(40), { seq: 1, eventos: [{ seq: 1, tipo: "conexao" }] });
});
