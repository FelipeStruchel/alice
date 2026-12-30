// @vitest-environment node
/**
 * O app falando com o PC pelo relay de verdade: relay, nó e alice-api sobem em Python (banca.py) e o lado do
 * aparelho é o código do app. Roda quando ALICE_PYTHON aponta para um Python com o projeto instalado.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { ApiAlice } from "../../src/nucleo/api";
import { type Aparelho, Canal, parear, transporteRelay } from "../../src/nucleo/relay/canal";
import { conviteDoQr, normalizarCodigo } from "../../src/nucleo/relay/pareamento";
import type { EventoResposta } from "../../src/nucleo/tipos";

const PYTHON = process.env.ALICE_PYTHON;

class Banca {
  private linhas: Record<string, unknown>[] = [];
  private esperas: (() => void)[] = [];
  constructor(private readonly p: ChildProcessWithoutNullStreams) {
    createInterface({ input: p.stdout }).on("line", (l) => {
      try {
        this.linhas.push(JSON.parse(l));
      } catch {
        return;
      }
      for (const f of this.esperas.splice(0)) f();
    });
    p.stderr.on("data", (d) => process.stderr.write(d));
  }
  dizer(l: string) {
    this.p.stdin.write(`${l}\n`);
  }
  async esperar(chave: string, tempo = 20000): Promise<Record<string, unknown>> {
    const fim = Date.now() + tempo;
    for (;;) {
      const i = this.linhas.findIndex((l) => chave in l);
      if (i >= 0) return this.linhas.splice(i, 1)[0];
      if (Date.now() > fim) throw new Error(`a banca não disse ${chave}`);
      await new Promise<void>((ok) => {
        this.esperas.push(ok);
        setTimeout(ok, 200);
      });
    }
  }
  fechar() {
    this.dizer("parar");
    const t = setTimeout(() => this.p.kill(), 3000) as unknown as { unref?: () => void };
    t.unref?.();
  }
}

describe.skipIf(!PYTHON)("app pelo relay, ponta a ponta", () => {
  let banca: Banca;
  let relay: string;
  const canais: Canal[] = [];

  beforeAll(async () => {
    banca = new Banca(spawn(PYTHON as string, [`${__dirname}/banca.py`, "8791", "8792"]));
    relay = (await banca.esperar("pronto", 60000)).relay as string;
  }, 70000);
  afterAll(() => {
    for (const c of canais) c.desligar();
    banca?.fechar();
  });

  async function abrir(ap: Aparelho) {
    const canal = new Canal(ap);
    canais.push(canal);
    await canal.ligar();
    expect(canal.estado).toEqual({ tipo: "pronto", pcLigado: true });
    return { canal, api: new ApiAlice(transporteRelay(canal)) };
  }

  it("pareia pelo QR e conversa com a Alice do PC", async () => {
    banca.dizer("qr");
    const convite = conviteDoQr((await banca.esperar("qr")).qr as string);
    expect(convite.relay).toBe(relay);
    const ap = await parear(convite, "Celular de teste");
    expect((await banca.esperar("pareado")).pareado).toBe(ap.dispositivoId);

    const { api } = await abrir(ap);
    const conversas = await api.conversas();
    expect(conversas.map((c) => c.titulo)).toContain("O que dou para a Marina?");
    expect(conversas[0].ultima).toBeTruthy();

    const c = await api.novaConversa();
    const eventos: EventoResposta[] = [];
    for await (const e of api.responder(c.id, "Quando é a vacina do Thor?")) eventos.push(e);
    const texto = eventos.map((e) => (e.tipo === "texto" ? e.texto : "")).join("");
    expect(texto).toContain("[[Thor]]");
    expect(eventos.some((e) => e.tipo === "lembrancas")).toBe(true);
    expect(eventos.at(-1)).toEqual({ tipo: "fim" });

    const msgs = await api.mensagens(c.id);
    expect(msgs.map((m) => m.papel)).toEqual(["felipe", "alice"]);
    await expect(api.mensagens("nao-existe")).rejects.toThrow("conversa não existe");
  }, 60000);

  it("pareia pelo código com os mesmos 6 dígitos nos dois lados", async () => {
    banca.dizer("codigo");
    const codigo = (await banca.esperar("codigo")).codigo as string;
    let meuSas = "";
    const pareando = parear({ relay, codigo: normalizarCodigo(codigo) }, "Celular por código", {
      aoConferir: (s) => {
        meuSas = s;
      },
    });
    const sasDoPc = (await banca.esperar("sas")).sas;
    await vi.waitFor(() => expect(meuSas).toHaveLength(6));
    expect(meuSas).toBe(sasDoPc);
    banca.dizer("sim");
    const ap = await pareando;
    expect((await banca.esperar("pareado")).pareado).toBe(ap.dispositivoId);
    const { api } = await abrir(ap);
    expect((await api.cofre()).itens.map((s) => s.nome).sort()).toEqual(["github", "openai"]);
  }, 60000);

  it("recusar no PC cancela o pareamento", async () => {
    banca.dizer("codigo");
    const codigo = (await banca.esperar("codigo")).codigo as string;
    const pareando = parear({ relay, codigo: normalizarCodigo(codigo) }, "Celular recusado");
    await banca.esperar("sas");
    banca.dizer("nao");
    await expect(pareando).rejects.toThrow();
    await banca.esperar("falhou");
  }, 60000);

  it("aparelho revogado perde o acesso na hora", async () => {
    banca.dizer("qr");
    const ap = await parear(conviteDoQr((await banca.esperar("qr")).qr as string), "Celular a revogar");
    await banca.esperar("pareado");
    const { canal } = await abrir(ap);
    banca.dizer(`revogar ${ap.dispositivoId}`);
    await banca.esperar("revogado");
    await vi.waitFor(() => expect(canal.estado.tipo).toBe("revogado"), { timeout: 10000 });
  }, 60000);
});
