/**
 * Celulares e acesso no PC: o link só aparece com servidor de passagem, a lista revoga e o pareamento mostra
 * QR e código, pede a conferência dos números e termina pareado. As rotas são as de /api/celulares da alice-api
 * (testadas contra o relay de verdade em tests/test_celulares.py); aqui o servidor é falso.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PareamentoCelular, ResumoCelulares } from "../../src/nucleo";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { servidorFalso } from "../servidorFalso";

const json = (d: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

function servidorComCelulares() {
  const base = servidorFalso();
  const resumo: Extract<ResumoCelulares, { registrado: true }> = {
    registrado: true,
    nome: "PC de casa",
    relay: "https://relay.exemplo.com",
    impressao: "4F2A 91C0 7B3E D815",
    ligado: true,
    desde: Date.parse("2026-12-19T18:40:00-03:00"),
    relay_respondeu: true,
    aparelhos: [
      {
        id: "ap_pixel",
        nome: "Pixel 8",
        criado_em: Date.parse("2026-12-19T10:00:00-03:00"),
        visto_em: null,
        online: true,
        push: true,
        chaves_aqui: true,
      },
    ],
  };
  let p: PareamentoCelular | null = null;
  const pedidos: string[] = [];
  const buscar = async (url: string, init: RequestInit = {}) => {
    const metodo = init.method ?? "GET";
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho.startsWith("/api/celulares")) pedidos.push(`${metodo} ${caminho}`);
    if (caminho === "/api/celulares") return json(resumo);
    if (caminho === "/api/celulares/pareamento" && metodo === "POST") {
      p = {
        id: "pa_1",
        fase: "aguardando",
        qr: "alice://parear?r=https%3A%2F%2Frelay.exemplo.com&c=ABCDEFGH&k=x&s=y",
        qr_modulos: ["000", "010", "000"],
        codigo: "K7M4-QX2P",
        expira_em: Date.now() + 5 * 60000,
        aparelho: null,
        sas: null,
        dispositivo_id: null,
        motivo: null,
      };
      return json(p, 201);
    }
    if (caminho === "/api/celulares/pareamento" && metodo === "GET") return p ? json(p) : json({}, 404);
    if (caminho === "/api/celulares/pareamento" && metodo === "DELETE") return json(null, 204);
    if (caminho === "/api/celulares/pareamento/pa_1/conferencia" && p) {
      const igual = JSON.parse(String(init.body)).igual;
      p = { ...p, fase: igual ? "pareado" : "recusado", dispositivo_id: igual ? "ap_novo" : null, sas: null };
      return json(p);
    }
    const rev = /^\/api\/celulares\/([^/]+)$/.exec(caminho);
    if (rev && metodo === "DELETE") {
      resumo.aparelhos = resumo.aparelhos.filter((a) => a.id !== rev[1]);
      return json(null, 204);
    }
    return base(url, init);
  };
  return {
    buscar,
    pedidos,
    celularLeuOQr: () => {
      if (p) p = { ...p, fase: "conferir", aparelho: "Moto G", sas: "418207" };
    },
  };
}

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

afterEach(() => {
  document.head.querySelector('link[data-estilo="celulares"]')?.remove();
});

describe("celulares no PC", () => {
  it("sem servidor de passagem, a barra lateral fica como a aprovada", async () => {
    const r = abrir("#/", servidorFalso());
    await screen.findByText("Cofre de segredos");
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByText("Celulares")).toBeNull();
    expect(screen.getByText("Claude, com o seu login. Tudo fica neste computador.")).toBeInTheDocument();
    r.unmount();
  });

  it("lista os celulares, mostra este PC e revoga com confirmação", async () => {
    const s = servidorComCelulares();
    const r = abrir("#/celulares", s.buscar);
    expect(await screen.findByRole("heading", { name: "Celulares e acesso" })).toBeInTheDocument();
    expect(document.head.querySelector('link[href="celulares.css"]')).not.toBeNull();
    expect(await screen.findByText("Este computador: PC de casa")).toBeInTheDocument();
    expect(screen.getByText(/Ligado ao seu servidor desde 18:40/)).toBeInTheDocument();
    expect(screen.getByText("Impressão da chave: 4F2A 91C0 7B3E D815")).toBeInTheDocument();
    expect(screen.getByText("Ativo agora · notificações com conteúdo")).toBeInTheDocument();
    // a barra lateral ganha o link e a frase do acesso pelo celular
    await waitFor(() => expect(document.getElementById("link-celulares")?.getAttribute("aria-current")).toBe("page"));
    expect(screen.getByText(/Acesso pelo celular ligado\.$/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Revogar Pixel 8?")).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Revogar" }));
    expect(await screen.findByText(/Nenhum celular pareado ainda/)).toBeInTheDocument();
    expect(s.pedidos).toContain("DELETE /api/celulares/ap_pixel");
    r.unmount();
  });

  it("pareia: QR e código, conferência dos números e pronto", async () => {
    const s = servidorComCelulares();
    const r = abrir("#/celulares/parear", s.buscar);
    expect(await screen.findByRole("heading", { name: "Parear um celular" })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "QR de pareamento" })).toBeInTheDocument();
    expect(screen.getByText("K7M4-QX2P")).toBeInTheDocument();
    expect(screen.getByText(/faltam 5 min/)).toBeInTheDocument();
    expect(screen.getByText("Esperando um celular ler o QR ou digitar o código.")).toBeInTheDocument();

    s.celularLeuOQr();
    expect(await screen.findByText("Confira o código de segurança", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Moto G")).toBeInTheDocument();
    expect(screen.getByText("418 207")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "É o mesmo, parear" }));
    expect(await screen.findByText("Moto G está pareado")).toBeInTheDocument();
    expect(s.pedidos).toContain("POST /api/celulares/pareamento/pa_1/conferencia");
    r.unmount();
    // pareamento já terminado: sair da tela não cancela nada
    expect(s.pedidos).not.toContain("DELETE /api/celulares/pareamento");
  });

  it("sair da tela com o QR aberto cancela o pareamento", async () => {
    const s = servidorComCelulares();
    const r = abrir("#/celulares/parear", s.buscar);
    await screen.findByText("K7M4-QX2P");
    r.unmount();
    expect(s.pedidos).toContain("DELETE /api/celulares/pareamento");
  });
});
