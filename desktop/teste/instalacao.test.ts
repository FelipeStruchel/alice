import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type EstadoInstalacao,
  etapaDaLinha,
  guardarExistente,
  Instalacao,
  lerExistente,
  motivoDoErro,
  nomeDoPasswd,
  primeiroNome,
  semSegredos,
} from "../src/main/instalacao";

const pasta = () => join(mkdtempSync(join(tmpdir(), "inst-")), ".alice");

function nucleo(base: string): void {
  mkdirSync(join(base, "nucleo", "bin"), { recursive: true });
  writeFileSync(join(base, "nucleo", "bin", "alice"), "");
}

/** Um spawn de mentira: escreve as linhas pedidas e fecha com o código dado. */
function falso(roteiro: (cmd: string, args: string[]) => { linhas: string[]; codigo: number; antes?: () => void }) {
  const chamadas: { cmd: string; args: string[] }[] = [];
  const rodar = ((cmd: string, args: string[]) => {
    chamadas.push({ cmd, args });
    const r = roteiro(cmd, args);
    const p = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: null,
      kill: () => true,
    });
    setTimeout(() => {
      for (const l of r.linhas) p.stdout.emit("data", Buffer.from(`${l}\n`));
      r.antes?.();
      p.emit("close", r.codigo);
    }, 0);
    return p;
  }) as never;
  return { rodar, chamadas };
}

const supFalso = {
  garantir: async () => true,
  memoria: async () => ({}) as never,
  memoriaMedir: async () => ({}) as never,
  memoriaBusca: async () => ({}) as never,
  memoriaGrafo: async () => ({}) as never,
  instalarPeca: async () => ({}) as never,
  ligar: async () => ({}) as never,
  estado: async () => ({}) as never,
};

/** A porta de controle como ela responde de verdade: o que foi escolhido, o que está chegando e o que é recusado. */
function supDePecas(o: { recusa?: string; semCatalogo?: boolean } = {}) {
  const peca = (id: string) => ({ id, instalada: false, trabalhando: null as string | null, erro: "" });
  const e = { jeito: null as string | null, ligado: true, busca: peca("busca"), grafo: peca("grafo") };
  const pedidos: string[] = [];
  const dados = () =>
    structuredClone({
      busca: { jeito: e.jeito, peca: o.semCatalogo ? null : e.busca },
      grafo: { ligado: e.ligado, peca: o.semCatalogo ? null : e.grafo },
    }) as never;
  const sup = {
    ...supFalso,
    garantir: async () => !!pedidos.push("garantir"),
    memoria: async () => dados(),
    memoriaBusca: async (jeito: string) => {
      pedidos.push(`busca ${jeito}`);
      e.jeito = jeito;
      return dados();
    },
    memoriaGrafo: async (p: { ligado?: boolean }) => {
      e.ligado = !!p.ligado;
      return dados();
    },
    instalarPeca: async (id: string) => {
      pedidos.push(`instalar ${id}`);
      const p = id === "busca" ? e.busca : e.grafo;
      if (p.trabalhando) throw new Error(`${id} já está em instalar`);
      if (o.recusa === id) throw new Error("catálogo indisponível");
      p.trabalhando = "instalar";
      return dados();
    },
  };
  return { sup, pedidos };
}

describe("primeira instalação", () => {
  it("Busca neste PC: grava a escolha e põe a busca e o grafo para baixar", async () => {
    const { sup, pedidos } = supDePecas();
    const i = new Instalacao(pasta(), "/inst", () => {}, sup, undefined, "linux");
    await i.escolher("pc", undefined, true);
    expect(pedidos).toEqual(["garantir", "busca pc", "instalar busca", "instalar grafo"]);
    expect(i.estado.memoria?.busca).toMatchObject({ jeito: "pc", peca: { trabalhando: "instalar" } });
    expect(i.estado.memoria?.grafo.peca?.trabalhando).toBe("instalar");
    // Voltar e continuar de novo não pede outra vez o que já está baixando
    await i.escolher("pc", undefined, true);
    expect(pedidos.filter((p) => p.startsWith("instalar"))).toHaveLength(2);
  });

  it("uma peça que não começa não segura a outra, e a tela recebe o que ficou", async () => {
    const { sup, pedidos } = supDePecas({ recusa: "busca" });
    const i = new Instalacao(pasta(), "/inst", () => {}, sup, undefined, "linux");
    await expect(i.escolher("pc", undefined, true)).rejects.toThrow("catálogo indisponível");
    expect(pedidos).toContain("instalar grafo");
    expect(i.estado.memoria?.busca.jeito).toBe("pc");
    expect(i.estado.memoria?.grafo.peca?.trabalhando).toBe("instalar");
  });

  it("sem catálogo, a escolha fica gravada para a tela dizer que não achou a peça", async () => {
    const { sup, pedidos } = supDePecas({ semCatalogo: true });
    const i = new Instalacao(pasta(), "/inst", () => {}, sup, undefined, "linux");
    await i.escolher("pc", undefined, true);
    expect(pedidos.some((p) => p.startsWith("instalar"))).toBe(false);
    expect(i.estado.memoria?.busca).toEqual({ jeito: "pc", peca: null });
  });

  it("o nome sugerido é o primeiro nome do sistema, quando existe", () => {
    expect(primeiroNome("Felipe Grego Struchel,,,")).toBe("Felipe");
    expect(primeiroNome("")).toBe("");
    expect(primeiroNome("123 coisa")).toBe("");
    const passwd =
      "root:x:0:0:root:/root:/bin/bash\nana:x:1000:1000:Ana Clara,,,:/home/ana:/bin/bash\nzz:x:1:1::/:/bin/sh";
    expect(nomeDoPasswd(passwd, "ana")).toBe("Ana");
    expect(nomeDoPasswd(passwd, "zz")).toBe("");
    expect(nomeDoPasswd(passwd, "root")).toBe("");
  });

  it("lê as etapas e os motivos do instalador", () => {
    expect(etapaDaLinha("  Python 3.13: instalando")).toEqual({ etapa: 2, texto: "Instalando o Python" });
    expect(etapaDaLinha("  Node: instalando")?.etapa).toBe(4);
    expect(etapaDaLinha("Instalando a Alice em /x")).toBeNull();
    expect(motivoDoErro("curl: (6) Could not resolve host: github.com")).toMatch(/sem internet/);
    expect(motivoDoErro("Erro: o download do uv não confere com o hash fixo; nada foi instalado")).toMatch(/hash fixo/);
    expect(motivoDoErro("Erro: este sistema ainda não tem instalador (Linux riscv64)")).toBe(
      "Este sistema ainda não tem instalador (Linux riscv64).",
    );
    expect(semSegredos("/home/ana/.alice/x AIzaSyA0123456789abcdefghijklmnopqrs", "/home/ana")).toBe(
      "~/.alice/x (escondido)",
    );
  });

  it("acha a Alice que já existe, com o nome e o servidor", () => {
    const base = pasta();
    expect(lerExistente(base, "linux")).toBeNull();
    nucleo(base);
    mkdirSync(join(base, "no"));
    writeFileSync(join(base, "voce.json"), JSON.stringify({ nome: "Ana" }));
    writeFileSync(join(base, "no", "no.json"), JSON.stringify({ relay: "https://r.exemplo" }));
    expect(lerExistente(base, "linux")).toMatchObject({
      pasta: base,
      nome: "Ana",
      relay: "https://r.exemplo",
      ligada: false,
    });
  });

  it("do zero guarda a que existe ao lado, sem apagar", () => {
    const base = pasta();
    nucleo(base);
    const destino = guardarExistente(base, new Date(2026, 11, 21, 15, 30));
    expect(destino).toBe(`${base}-antes-2026-12-21-1530`);
    expect(existsSync(base)).toBe(false);
    expect(readdirSync(destino)).toEqual(["nucleo"]);
  });

  it("instala a base pelo instalador e conta as etapas", async () => {
    const base = pasta();
    const vistos: EstadoInstalacao[] = [];
    const { rodar, chamadas } = falso(() => ({
      linhas: ["Instalando a Alice em x", "  uv 0.14.0: baixando", "  Python 3.13: instalando", "  Node: instalando"],
      codigo: 0,
      antes: () => nucleo(base),
    }));
    const i = new Instalacao(base, "/inst", (e) => vistos.push(e), supFalso, rodar, "linux");
    expect(await i.instalarBase()).toBe(true);
    expect(chamadas[0]).toEqual({ cmd: "/bin/sh", args: [join("/inst", "instalar.sh")] });
    expect(vistos.map((v) => v.base.etapa)).toEqual(expect.arrayContaining([1, 2, 4]));
    expect(i.estado.base.fase).toBe("pronto");
  });

  it("no Windows usa o instalar.ps1, e um erro vira o motivo e os detalhes", async () => {
    const base = pasta();
    const { rodar, chamadas } = falso(() => ({
      linhas: ["  uv 0.14.0: baixando", "Erro: preciso do curl"],
      codigo: 1,
    }));
    const i = new Instalacao(base, "C:\\inst", () => {}, supFalso, rodar, "win32");
    expect(await i.instalarBase()).toBe(false);
    expect(chamadas[0].cmd).toBe("powershell.exe");
    expect(chamadas[0].args).toContain("Bypass");
    expect(i.estado.base.fase).toBe("erro");
    expect(i.estado.base.erro?.motivo).toBe("Preciso do curl.");
  });

  it("a base que já existe não roda o instalador de novo", async () => {
    const base = pasta();
    nucleo(base);
    const { rodar, chamadas } = falso(() => ({ linhas: [], codigo: 0 }));
    const i = new Instalacao(base, "/inst", () => {}, supFalso, rodar, "linux");
    expect(await i.instalarBase()).toBe(true);
    expect(chamadas).toHaveLength(0);
  });

  it("confere o Claude pelo núcleo e instala quando falta", async () => {
    const base = pasta();
    nucleo(base);
    let instalado = false;
    const { rodar, chamadas } = falso((_cmd, args) => {
      if (args[1] === "instalar") {
        instalado = true;
        return { linhas: ["  Claude Code 2.1.353: pronto"], codigo: 0 };
      }
      const s = instalado
        ? { caminho: "/c", origem: "alice", versao: "2.1.353", entrou: false }
        : { caminho: null, origem: null, versao: null, entrou: false };
      return { linhas: [JSON.stringify(s)], codigo: 0 };
    });
    const i = new Instalacao(base, "/inst", () => {}, supFalso, rodar, "linux");
    await i.conferirClaude();
    expect(i.estado.claude.fase).toBe("falta");
    await i.instalarClaude();
    expect(i.estado.claude).toMatchObject({ fase: "pronto", origem: "alice", versao: "2.1.353" });
    expect(chamadas.map((c) => c.args.join(" "))).toEqual(["claude", "claude instalar", "claude"]);
  });
});
