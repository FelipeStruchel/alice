import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { conferirPasta, NaoConfere, Telas } from "../src/main/telas";

function chaves() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(12).toString("base64");
  return { pub, privateKey };
}

function build(versao: string, k: ReturnType<typeof chaves>, arquivos: Record<string, string>) {
  const pasta = mkdtempSync(join(tmpdir(), "telas-"));
  const lista: Record<string, { sha256: string; bytes: number }> = {};
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const c = join(pasta, ...nome.split("/"));
    mkdirSync(join(c, ".."), { recursive: true });
    writeFileSync(c, conteudo);
    lista[nome] = { sha256: createHash("sha256").update(conteudo).digest("hex"), bytes: conteudo.length };
  }
  const manifesto = Buffer.from(
    JSON.stringify({ formato: 1, versao, commit: "abc", gerado_em: "2026-12-20T16:05:00Z", arquivos: lista }),
  );
  writeFileSync(join(pasta, "manifesto.json"), manifesto);
  writeFileSync(join(pasta, "manifesto.json.sig"), sign(null, manifesto, k.privateKey).toString("base64"));
  return pasta;
}

const ARQ = { "index.html": "<html>alice</html>", "_expo/static/js/app.js": "console.log(1)" };

describe("telas conferidas", () => {
  it("confere a assinatura do mesmo formato do Python (Ed25519, chave pública crua em base64)", () => {
    const k = chaves();
    expect(conferirPasta(build("1.0.0", k, ARQ), [k.pub]).versao).toBe("1.0.0");
    expect(() => conferirPasta(build("1.0.0", k, ARQ), [chaves().pub])).toThrow(NaoConfere);
    expect(() => conferirPasta(build("1.0.0", k, ARQ), [])).toThrow(/ainda não tem a chave/);
  });

  it("arquivo trocado não passa e diz o esperado e o recebido", () => {
    const k = chaves();
    const pasta = build("1.0.0", k, ARQ);
    writeFileSync(join(pasta, "_expo/static/js/app.js"), "fetch('https://ladrao')");
    try {
      conferirPasta(pasta, [k.pub]);
      throw new Error("devia falhar");
    } catch (e) {
      expect(e).toBeInstanceOf(NaoConfere);
      const n = e as NaoConfere;
      expect(n.arquivo).toBe("_expo/static/js/app.js");
      expect(n.esperado).not.toBe(n.recebido);
    }
  });

  it("baixa a versão nova, confere e guarda; uma versão que não confere não entra", async () => {
    const k = chaves();
    const servidor = build("2.0.0", k, ARQ);
    const buscar = async (url: string) =>
      readFileSync(join(servidor, ...url.replace("https://x/telas/", "").split("/").map(decodeURIComponent)));
    const raiz = mkdtempSync(join(tmpdir(), "guardadas-"));
    const t = new Telas(raiz, [k.pub], build("1.0.0", k, ARQ), buscar);
    expect(t.atual()?.manifesto.versao).toBe("1.0.0"); // as do instalador
    expect((await t.atualizar("https://x/telas/")).nova).toBe(true);
    expect(t.atual()?.manifesto.versao).toBe("2.0.0");
    expect((await t.atualizar("https://x/telas/")).nova).toBe(false);

    const ruim = build("3.0.0", k, ARQ);
    writeFileSync(join(ruim, "index.html"), "trocado no servidor");
    const t2 = new Telas(raiz, [k.pub], null, async (url) =>
      readFileSync(join(ruim, ...url.replace("https://x/telas/", "").split("/").map(decodeURIComponent))),
    );
    await expect(t2.atualizar("https://x/telas/")).rejects.toThrow(NaoConfere);
    expect(t2.atual()?.manifesto.versao).toBe("2.0.0"); // fica na última versão boa
  });
});
