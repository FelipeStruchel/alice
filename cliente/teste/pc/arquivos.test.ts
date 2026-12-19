import { readFileSync } from "node:fs";
import { join } from "node:path";

const ler = (...p: string[]) => readFileSync(join(__dirname, "..", "..", ...p), "utf8");

describe("o PC usa os arquivos aprovados", () => {
  it("o CSS é o mesmo, byte a byte", () => {
    expect(ler("public", "app.css")).toBe(ler("teste", "referencia", "app.css"));
  });
  it("o ícone é o mesmo", () => {
    expect(ler("public", "icone.svg")).toBe(ler("teste", "referencia", "icone.svg"));
  });
  it("o HTML é o mesmo, tirando o script (o Expo injeta o seu)", () => {
    const semScript = (h: string) => h.replace(/<script[^>]*><\/script>\n?/g, "");
    expect(ler("public", "index.html")).toBe(semScript(ler("teste", "referencia", "index.html")));
  });
});
