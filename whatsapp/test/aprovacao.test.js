import assert from "node:assert/strict";
import { test } from "node:test";
import { AprovacaoInvalida, canonico, chavePublica, conferir, resumoTexto, Usadas } from "../aprovacao.js";

// Assinada pela Alice de verdade (alice.assinatura.Assinador, em Python): prova que os dois lados
// montam os mesmos bytes e falam o mesmo Ed25519.
const DA_ALICE = {
  publica: "z7jbHsaAyCuu3dQwknJogY7j6DUXizvxVHMbwTgcDB4",
  dados: {
    pedido: "p-marina",
    tipo: "mensagem",
    para: "5514999990000@c.us",
    texto_sha256: "32b0162475c32adac86ba7f7cb1350b79db1735888e03a35a247323646044f8b",
    aprovado_em: "2026-12-19T21:15:00-03:00",
    expira_em: "2026-12-19T21:45:00-03:00",
    onde: "celular",
  },
  assinatura: "IPfmfxpc5jvWJhf4thF_yRqPHOQ-iTDp5xslOfuhiBdgSflpaY9ybCk56UWoQG1sMB1Fs30DUAcJsutBUXeSDw",
};
const TEXTO = "Oi, Marina! Consigo sim: levo o pavê de jabuticaba.";
const chave = chavePublica(DA_ALICE.publica);
const aprov = { dados: DA_ALICE.dados, assinatura: DA_ALICE.assinatura };
const antes = new Date("2026-12-19T21:20:00-03:00");
const para = DA_ALICE.dados.para;

test("o JSON estável é o mesmo da Alice", () => {
  assert.equal(
    canonico({ b: 1, a: "pavê", c: [2, { z: null, y: true }] }),
    '{"a":"pavê","b":1,"c":[2,{"y":true,"z":null}]}',
  );
  assert.equal(resumoTexto(TEXTO), DA_ALICE.dados.texto_sha256);
});

test("aceita a aprovação assinada pela Alice para o texto e a conversa certos", () => {
  assert.equal(conferir(chave, aprov, { para, texto: TEXTO, agora: antes }).pedido, "p-marina");
});

test("recusa texto mudado, outra conversa, validade vencida e assinatura mexida", () => {
  const recusa = (fn, msg) => assert.throws(fn, (e) => e instanceof AprovacaoInvalida && e.message === msg);
  recusa(() => conferir(chave, aprov, { para, texto: `${TEXTO} `, agora: antes }), "o texto mudou depois da aprovação");
  recusa(
    () => conferir(chave, aprov, { para: "outra@c.us", texto: TEXTO, agora: antes }),
    "a aprovação é para outra conversa",
  );
  recusa(
    () => conferir(chave, aprov, { para, texto: TEXTO, agora: new Date("2026-12-19T21:45:00-03:00") }),
    "a aprovação venceu",
  );
  const mexida = { ...aprov, dados: { ...aprov.dados, expira_em: "2026-12-20T21:45:00-03:00" } };
  recusa(() => conferir(chave, mexida, { para, texto: TEXTO, agora: antes }), "assinatura não confere");
  recusa(() => conferir(chave, {}, { para, texto: TEXTO, agora: antes }), "sem aprovação assinada");
});

test("cada aprovação sai uma vez só", () => {
  const u = new Usadas();
  const agora = antes.getTime();
  assert.equal(u.marcar("p1", "2026-12-19T21:45:00-03:00", agora), true);
  assert.equal(u.marcar("p1", "2026-12-19T21:45:00-03:00", agora), false);
  u.soltar("p1");
  assert.equal(u.marcar("p1", "2026-12-19T21:45:00-03:00", agora), true);
});
