import {
  avisoAoEditar,
  avisoDoCofre,
  casarDele,
  comecoDaConversa,
  comoPode,
  copiou,
  dadosSegredo,
  deEditado,
  enderecoDeSite,
  fraseDaTroca,
  type ItemAberto,
  linkSeguro,
  type Mensagem,
  oQueFalta,
  paraEditar,
  partesDaNota,
  pedacosDoCofre,
  pedacosEscondidos,
  prazosDoPedido,
  seloDaValidade,
  temDoCofre,
  tituloDeTrocar,
  usoCurto,
  vencimentosParaMarcar,
} from "../../src/nucleo";
import { itensDoCofre, pedidosDeSegredo } from "../guardadosFalso";

const AGORA = new Date("2026-12-31T10:14:00-03:00");
const item = (id: string) => itensDoCofre().find((i) => i.id === id) as ItemAberto;

describe("validade", () => {
  it("o selo diz o que falta", () => {
    expect(seloDaValidade({ vence_em: "2027-01-04", dias: 5, situacao: "vence_logo" })).toEqual({
      texto: "Vence em 5 dias",
      tom: "warn",
    });
    expect(seloDaValidade({ vence_em: "2026-12-31", dias: 0, situacao: "venceu" }).texto).toBe("Venceu hoje");
    expect(seloDaValidade({ vence_em: null, dias: null, situacao: "ok" }).texto).toBe("Não vence");
  });

  it("cada celular marca só o que ainda vai vencer, com o nome e sem valor", () => {
    const vencem = vencimentosParaMarcar(itensDoCofre(), AGORA);
    expect(vencem.map((v) => v.item)).toContain("luz");
    expect(vencem.map((v) => v.item)).not.toContain("clima"); // já venceu
    expect(vencem.find((v) => v.item === "luz")).toMatchObject({
      titulo: "A senha de Conta de luz venceu",
      texto: "Toque para trocar.",
    });
  });

  it("trocar e avisar falam o nome do jeito certo", () => {
    expect(tituloDeTrocar({ nome: "Chave do clima", tipo: "chave" })).toBe("Trocar a chave do clima");
    expect(tituloDeTrocar({ nome: "Token dos meus projetos", tipo: "chave" })).toBe("Trocar o token dos meus projetos");
    expect(tituloDeTrocar({ nome: "Conta de luz", tipo: "login" })).toBe("Trocar a senha de Conta de luz");
    expect(avisoDoCofre(item("clima")).troca).toBe(true);
    expect(fraseDaTroca({ ...item("clima"), vence_em: "2027-03-30" }, true)).toBe(
      "Chave trocada. O Clima voltou a funcionar e a próxima troca é em 30 de março de 2027.",
    );
  });
});

describe("quem usa", () => {
  it("diz o site e até quando", () => {
    const luz = item("luz");
    expect(comoPode(luz, luz.quem[0])).toBe("Só para entrar em contadeluz.exemplo.com.br · até 29 de janeiro");
  });
  it("no celular, o uso cabe numa linha", () => {
    const uso = (texto: string, campo = "") => ({ campo, texto, quem: "navegador", em: "" });
    expect(usoCurto(item("luz"), uso("entrou no site para ver a conta de dezembro"))).toBe("Viu a conta de dezembro");
    expect(usoCurto(item("luz"), uso("entrou no site para baixar a 2ª via"))).toBe("Baixou a 2ª via");
    expect(usoCurto(item("plano"), uso("preenchida no site da clínica", "Carteirinha"))).toBe(
      "Carteirinha no site da clínica",
    );
  });
  it("os prazos seguem o que ela pediu", () => {
    const [login] = pedidosDeSegredo();
    expect(dadosSegredo(login)?.nome).toBe("Biblioteca");
    expect(prazosDoPedido(login).map((p) => p.valor)).toEqual(["vez", "frente", "dias", "sempre"]);
  });
});

describe("o que não pode aparecer", () => {
  it("o que foi escondido na mensagem vira uma frase, nunca o tipo cru", () => {
    expect(pedacosEscondidos("meu cpf é [REDIGIDO:cpf], anota")).toEqual([
      { texto: "meu cpf é " },
      { texto: "escondido por segurança", escondido: "seguranca" },
      { texto: ", anota" },
    ]);
    expect(comecoDaConversa("o token é [REDIGIDO:github_token]")).toBe("o token é…");
  });
  it("na mensagem para outra pessoa, o nome fica no lugar do valor", () => {
    const texto = "A carteirinha é {{cofre:Plano de saúde/Carteirinha}}.";
    expect(temDoCofre(texto)).toBe(true);
    expect(pedacosDoCofre(texto)).toEqual([
      { texto: "A carteirinha é " },
      { texto: "Plano de saúde, Carteirinha", cofre: true },
      { texto: "." },
    ]);
  });
  it("a mensagem que acabou de ir troca de texto quando o núcleo escondeu algo", () => {
    const ms = [
      { id: 1, papel: "felipe", texto: "oi", em: "" },
      { id: 2, papel: "alice", texto: "oi!", em: "" },
      { id: 3, papel: "felipe", texto: "é [REDIGIDO:cpf]", em: "" },
    ] as Mensagem[];
    const blocos = [
      { tipo: "felipe" as const, texto: "oi", mid: 1 },
      { tipo: "alice" as const, texto: "oi!" },
      { tipo: "felipe" as const, texto: "é 123.456.789-09" },
    ];
    expect(casarDele(blocos, ms).map((b) => b.texto)).toEqual(["oi", "oi!", "é [REDIGIDO:cpf]"]);
  });
  it("só abre endereço com cadeado", () => {
    expect(linkSeguro("https://exemplo.com/chave")).toBe(true);
    expect(linkSeguro("http://exemplo.com")).toBe(false);
    expect(linkSeguro("javascript:alert(1)")).toBe(false);
    expect(linkSeguro("nada")).toBe(false);
  });
});

it("os campos dizem o que falta", () => {
  expect(oQueFalta([{ id: 1, nome: "", valor: "" }])?.texto).toBe("Escreva o que é e o valor.");
  expect(oQueFalta([{ id: 1, nome: "", valor: "x" }])?.texto).toBe("Diga o que é este valor.");
  expect(oQueFalta([{ id: 1, nome: "CPF", valor: "" }])?.texto).toMatch(/Escreva o valor de CPF/);
  expect(oQueFalta([{ id: 1, nome: "CPF", valor: "", antes: "CPF" }])).toBeNull(); // sem mudar
  expect(enderecoDeSite("contadeluz.com.br")).toBe(true);
  expect(enderecoDeSite("conta de luz")).toBe(false);
});

it("a nota separa blocos e títulos", () => {
  expect(partesDaNota("# Combate\nCrítico dobra.\n\n**Descanso**\n1 hora")).toEqual([
    [
      { texto: "Combate", titulo: true },
      { texto: "Crítico dobra.", titulo: false },
    ],
    [
      { texto: "Descanso", titulo: true },
      { texto: "1 hora", titulo: false },
    ],
  ]);
});

describe("editar uma mensagem que leva algo do cofre", () => {
  const lugar = "{{cofre:Plano de saúde/Carteirinha|na mensagem}}";
  const original = `A carteirinha é ${lugar}.`;

  it("ele vê o nome entre colchetes, e o que sai leva o lugar do cofre", () => {
    const t = paraEditar(original);
    expect(t).toBe("A carteirinha é [Plano de saúde, Carteirinha].");
    expect(deEditado(t.replace("A carteirinha", "Oi! O número"), original)).toBe(`Oi! O número é ${lugar}.`);
    expect(avisoAoEditar(t, original)).toContain("entre colchetes");
  });

  it("tirar o nome avisa que vai sem ele, e um texto comum fica como está", () => {
    expect(avisoAoEditar("Oi!", original)).toContain("vai sem Plano de saúde, Carteirinha");
    expect(avisoAoEditar("[Plano de saúde, Carteirinha]", "Oi")).toBeNull();
    expect(deEditado("[Plano de saúde, Carteirinha]", "Oi")).toBe("[Plano de saúde, Carteirinha]");
  });
});

it("copiado ou copiada, conforme o nome", () => {
  expect(["Carteirinha", "CPF", "Validade", "Regras da casa", "Pneu", "Usuário"].map(copiou)).toEqual([
    "Carteirinha copiada",
    "CPF copiado",
    "Validade copiada",
    "Regras da casa copiadas",
    "Pneu copiado",
    "Usuário copiado",
  ]);
});
