import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { comparar, esperaVoce, maisNova, Nucleo, releaseDa, TAGS, tagMaisNova } from "../src/main/nucleo";

const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  assets: [
    {
      name: "alice-nucleo.tar.gz",
      browser_download_url: `https://github.com/felipestruchel/alice/releases/download/${tag}/alice-nucleo.tar.gz`,
    },
  ],
  ...extra,
});

function falso(codigo: number, linhas: string[] = []) {
  const chamadas: { cmd: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const rodar = ((cmd: string, args: string[], o: { env: NodeJS.ProcessEnv }) => {
    chamadas.push({ cmd, args, env: o.env });
    const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    setTimeout(() => {
      for (const l of linhas) p.stdout.emit("data", Buffer.from(`${l}\n`));
      p.emit("close", codigo);
    }, 0);
    return p;
  }) as never;
  return { rodar, chamadas };
}

function montar(o: { codigo?: number; linhas?: string[]; sozinho?: boolean; ficar?: string; nova?: string }) {
  const base = join(mkdtempSync(join(tmpdir(), "nucleo-")), ".alice");
  const passos: string[] = [];
  let versao = "0.1.1";
  let vivo = true;
  const sup = {
    estado: async () => ({ alice: { estado: "ligada", versao } }),
    sair: async () => {
      passos.push("sair");
      vivo = false;
      return {};
    },
    vivo: async () => vivo,
    garantir: async (x: { ligar: boolean }) => {
      passos.push(`garantir ${x.ligar}`);
      vivo = true;
      if ((o.codigo ?? 0) === 0) versao = "0.1.2";
      return true;
    },
  };
  const { rodar, chamadas } = falso(o.codigo ?? 0, o.linhas);
  const vistos: unknown[] = [];
  const pedidos: string[] = [];
  const n = new Nucleo({
    base,
    pastaInstalador: "/inst",
    sup: sup as never,
    ajustes: () => ({ nucleoSozinho: o.sozinho ?? true, nucleoFicarEm: o.ficar ?? "" }),
    avisar: (e) => vistos.push(e),
    buscar: (async (u: string) => {
      pedidos.push(u);
      const nova = o.nova ?? "0.1.2";
      if (u === TAGS)
        return new Response(JSON.stringify([{ ref: "refs/tags/nucleo-v0.1.1" }, { ref: `refs/tags/nucleo-v${nova}` }]));
      if (u === releaseDa(nova)) return new Response(JSON.stringify(release(`nucleo-v${nova}`)));
      return new Response("{}", { status: 404 });
    }) as never,
    rodar,
    sistema: "linux",
    esperarSaidaMs: 1000,
  });
  return { n, base, passos, chamadas, vistos, pedidos };
}

describe("versões do núcleo", () => {
  it("compara versões e escolhe o release publicado mais novo, sem rascunho nem prévia", () => {
    expect(comparar("0.1.10", "0.1.9")).toBe(1);
    expect(comparar("1.0.0", "1.0.0")).toBe(0);
    const r = maisNova([
      release("nucleo-v0.1.1"),
      release("nucleo-v0.3.0", { draft: true }),
      release("nucleo-v0.2.0", { prerelease: true }),
      release("nucleo-atual"),
      release("pc-v9.9.9"),
      release("nucleo-v0.1.12"),
    ]);
    expect(r?.versao).toBe("0.1.12");
    expect(r?.url).toMatch(/^https:\/\/github\.com\/.*nucleo-v0\.1\.12\/alice-nucleo\.tar\.gz$/);
    expect(maisNova([{ tag_name: "nucleo-v1.0.0", assets: [{ name: "alice-nucleo.tar.gz" }] }])).toBeNull();
    expect(
      tagMaisNova([
        { ref: "refs/tags/nucleo-v0.1.9" },
        { ref: "refs/tags/nucleo-v0.1.10" },
        { ref: "refs/tags/nucleo-vx" },
      ]),
    ).toBe("0.1.10");
  });

  it("correção entra sozinha; mudar o primeiro ou o segundo número espera o sim", () => {
    expect(esperaVoce("0.1.1", "0.1.2")).toBe("");
    expect(esperaVoce("0.1.1", "0.2.0")).toBe("traz mais que correções");
    expect(esperaVoce("0.9.2", "1.0.0")).toBe("traz mais que correções");
  });

  it("procura na API do GitHub e mostra a versão nova; Ficar na tira até sair outra", async () => {
    const { n, pedidos } = montar({});
    const e = await n.procurar();
    expect(pedidos).toEqual([TAGS, releaseDa("0.1.2")]);
    expect(e.versao).toBe("0.1.1");
    expect(e.nova).toMatchObject({ versao: "0.1.2", espera_voce: "" });
    expect(montar({ ficar: "0.1.2" }).n.estado().nova).toBeNull();
    const pulou = montar({ ficar: "0.1.2" }).n;
    expect((await pulou.procurar()).nova).toBeNull();
  });

  it("atualiza: o supervisor sai, o instalador roda com o release novo e a Alice volta ligada", async () => {
    const { n, passos, chamadas, base } = montar({});
    await n.procurar();
    expect(await n.atualizar()).toBe(true);
    expect(passos).toEqual(["sair", "garantir true"]);
    expect(chamadas[0].cmd).toBe("/bin/sh");
    expect(chamadas[0].args).toEqual([
      join("/inst", "instalar.sh"),
      "https://github.com/felipestruchel/alice/releases/download/nucleo-v0.1.2/alice-nucleo.tar.gz",
    ]);
    expect(chamadas[0].env.ALICE_HOME).toBe(base);
    const e = n.estado();
    expect(e).toMatchObject({ versao: "0.1.2", nova: null, trabalhando: null, erro: null });
    expect(readFileSync(join(base, "logs", "supervisor.log"), "utf8")).toMatch(
      / info núcleo atualizado para 0\.1\.2\n$/,
    );
  });

  it("quando não dá, mostra o erro, escreve o motivo em Registros e a versão de antes continua", async () => {
    const { n, base } = montar({ codigo: 1, linhas: ["Erro: could not resolve host github.com"] });
    await n.procurar();
    expect(await n.atualizar()).toBe(false);
    expect(n.estado()).toMatchObject({ versao: "0.1.1", erro: { para: "0.1.2" }, trabalhando: null });
    expect(n.estado().nova?.versao).toBe("0.1.2");
    expect(readFileSync(join(base, "logs", "supervisor.log"), "utf8")).toContain(
      "erro não atualizou para 0.1.2: O download parou: sem internet.",
    );
  });

  it("sozinha só de madrugada, com o PC parado, a chave ligada e só correções", async () => {
    const noite = new Date(2026, 11, 30, 3, 0);
    const dia = new Date(2026, 11, 30, 15, 0);
    const desligada = montar({ sozinho: false });
    await desligada.n.procurar();
    await desligada.n.talvezSozinho(noite, 3600);
    expect(desligada.chamadas).toHaveLength(0);
    const grande = montar({ nova: "0.2.0" });
    await grande.n.procurar();
    await grande.n.talvezSozinho(noite, 3600);
    expect(grande.chamadas).toHaveLength(0);
    const m = montar({});
    await m.n.procurar();
    await m.n.talvezSozinho(dia, 3600);
    await m.n.talvezSozinho(noite, 60);
    expect(m.chamadas).toHaveLength(0);
    await m.n.talvezSozinho(noite, 3600);
    expect(m.chamadas).toHaveLength(1);
    expect(m.n.estado().versao).toBe("0.1.2");
  });
});
