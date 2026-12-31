import { describe, expect, it } from "vitest";
import { iconeDaBandeja, linhaDoLinux, modeloMenu } from "../src/main/menu";
import { estado, parte } from "./estado";

const base = { aprovacoes: 0, atualizacaoPronta: false, atalho: "Ctrl+Alt+Espaço" };
const rotulos = (m: ReturnType<typeof modeloMenu>) => m.grupos.map((g) => g.map((i) => i.rotulo));

describe("menu da bandeja, como nas telas aprovadas", () => {
  it("ligada, com aprovações esperando", () => {
    const m = modeloMenu({ ...base, aprovacoes: 3, estado: estado("ligada", [parte("api", "funcionando")]) });
    expect(m.titulo).toBe("Alice ligada");
    expect(m.texto).toBe("Tudo funcionando neste computador.");
    expect(rotulos(m)).toEqual([
      ["Abrir a Alice", "Perguntar à Alice", "3 aprovações esperando"],
      ["Este computador", "Desligar a Alice"],
      ["Ajustes", "Sair"],
    ]);
    expect(m.grupos[0][1].atalho).toBe("Ctrl+Alt+Espaço");
    expect(m.grupos[0][0].principal).toBe(true);
  });

  it("com o Mexer no PC: o item do dia a dia, e a faixa com o PC inteiro ligado", () => {
    const e = estado("ligada", [parte("api", "funcionando")]);
    const inteiro = { ligado: false, prazo: null, ate: null };
    expect(rotulos(modeloMenu({ ...base, estado: e, mexer: { inteiro, mexendo: false } }))[1]).toEqual(["Mexer no PC"]);
    const ligado = { ligado: true, prazo: "dia" as const, ate: "2027-01-01T00:00:00-03:00" };
    const c = { ...base, estado: e, mexer: { inteiro: ligado, mexendo: true } };
    const m = modeloMenu(c);
    expect(m.faixa).toBe("PC inteiro ligado até meia-noite");
    expect(rotulos(m)[1]).toEqual(["Desligar o PC inteiro", "Parar o que ela está fazendo"]);
    expect(linhaDoLinux(m, c)).toBe("PC inteiro ligado até meia-noite");
    // com um problema na bandeja, desligar continua a um clique
    const parado = estado("ligada", [parte("api", "funcionando"), parte("whatsapp", "parado")]);
    const p = modeloMenu({ ...c, estado: parado, mexer: { inteiro: { ...ligado, prazo: "sempre" }, mexendo: false } });
    expect(p.faixa).toBe("PC inteiro ligado");
    expect(p.grupos[1]).toMatchObject([{ acao: "mexer-desligar" }, { acao: "mexer-parar", desligado: true }]);
  });

  it("ligando: o passo, quantas peças prontas e a barra", () => {
    const partes = [
      parte("api", "funcionando"),
      parte("busca", "ligando"),
      parte("grafo", "funcionando"),
      parte("whatsapp", "na_fila"),
      parte("navegador", "na_fila"),
      parte("no", "funcionando"),
      parte("transcricao", "fora"),
    ];
    const m = modeloMenu({ ...base, estado: estado("ligando", partes) });
    expect(m.texto).toBe("Carregando a busca por sentido na placa de vídeo. 3 de 6 peças prontas.");
    expect(m.progresso).toBe(0.5);
    expect(m.grupos[0][1]).toMatchObject({ rotulo: "Perguntar à Alice quando ligar", desligado: true });
    expect(rotulos(m)[1]).toEqual(["Este computador", "Cancelar e desligar"]);
  });

  it("com um problema: diz o que parou e oferece tentar de novo", () => {
    const m = modeloMenu({
      ...base,
      estado: estado("ligada", [
        parte("api", "funcionando"),
        parte("whatsapp", "parado", { motivo: "não voltou depois de 3 tentativas" }),
      ]),
    });
    expect(m.titulo).toBe("Alice ligada, com um problema");
    expect(m.texto).toBe("O WhatsApp parou e não voltou depois de 3 tentativas. O resto funciona.");
    expect(rotulos(m)).toEqual([
      ["Ver o que aconteceu", "Tentar ligar o WhatsApp de novo", "Abrir a Alice"],
      ["Desligar a Alice"],
      ["Ajustes", "Sair"],
    ]);
    expect(m.grupos[0][1].acao).toBe("tentar:whatsapp");
  });

  it("com duas peças paradas: conta os problemas e tenta as duas num item só (quadro de 20/12)", () => {
    const m = modeloMenu({
      ...base,
      estado: estado("ligada", [parte("api", "funcionando"), parte("whatsapp", "parado"), parte("busca", "parado")]),
    });
    expect(m.titulo).toBe("Alice ligada, com 2 problemas");
    expect(m.texto).toBe(
      "O WhatsApp e a busca por sentido pararam e não voltaram depois de 3 tentativas. O resto funciona.",
    );
    expect(m.grupos[0][1]).toMatchObject({ rotulo: "Tentar ligar as 2 peças de novo", acao: "tentar:whatsapp,busca" });
    const quatro = modeloMenu({
      ...base,
      estado: estado(
        "ligada",
        ["whatsapp", "busca", "grafo", "navegador"].map((n) => parte(n, "parado")),
      ),
    });
    expect(quatro.texto.startsWith("O WhatsApp, a busca por sentido e mais 2 peças pararam")).toBe(true);
  });

  it("Linux: o estado vira a primeira linha do menu do sistema", () => {
    const c = { ...base, estado: estado("ligada", [parte("api", "funcionando")]) };
    expect(linhaDoLinux(modeloMenu(c), c)).toBe("Alice ligada: tudo funcionando");
    const l = { ...base, estado: estado("ligando", [parte("api", "funcionando"), parte("busca", "ligando")]) };
    expect(linhaDoLinux(modeloMenu(l), l)).toBe("Ligando a Alice: 1 de 2 peças prontas");
  });

  it("desligada e sem supervisor", () => {
    for (const e of [estado("desligada", []), null]) {
      const m = modeloMenu({ ...base, estado: e });
      expect(m.titulo).toBe("Alice desligada");
      expect(rotulos(m)).toEqual([
        ["Ligar a Alice", "Abrir a Alice"],
        ["Ajustes", "Sair"],
      ]);
    }
  });

  it("atualização pronta", () => {
    const m = modeloMenu({ ...base, atualizacaoPronta: true, estado: estado("ligada", [parte("api", "funcionando")]) });
    expect(m.texto).toBe("Versão nova baixada e conferida. Reiniciar leva uns 20 segundos.");
    expect(rotulos(m)[0]).toEqual(["Reiniciar e atualizar", "O que mudou"]);
  });

  it("o ícone acompanha o estado", () => {
    const ok = estado("ligada", [parte("api", "funcionando")]);
    expect(iconeDaBandeja({ ...base, estado: ok })).toBe("ligada");
    expect(iconeDaBandeja({ ...base, aprovacoes: 3, estado: ok })).toBe("ligada-3");
    expect(iconeDaBandeja({ ...base, aprovacoes: 12, estado: ok })).toBe("ligada-9mais");
    expect(iconeDaBandeja({ ...base, atualizacaoPronta: true, estado: ok })).toBe("atualizacao");
    expect(iconeDaBandeja({ ...base, estado: estado("ligando", []) })).toBe("ligando");
    expect(iconeDaBandeja({ ...base, estado: null })).toBe("desligada");
  });
});
