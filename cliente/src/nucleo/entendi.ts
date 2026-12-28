/**
 * O que eu entendi (canvas "Alice: primeira instalação revisada", D2): o cartão do primeiro dia, igual no PC e no
 * celular. O núcleo lê o que a pessoa ligou e propõe lembranças; aqui ficam os textos que as duas telas mostram.
 */

export type FaseEntendi =
  "nada" | "lendo" | "pronta" | "adiada" | "guardada" | "vazia" | "erro" | "escolher" | "nao_reconheci" | "cancelada";

export type ItemEntendi = { id: string; texto: string; origem: string; marcado: boolean; sensivel: boolean };

export type AndamentoEntendi = {
  nome: string;
  numero: number;
  total: number;
  unidade: string;
  depois: string | null;
};

export type CartaoEntendi = {
  id: string;
  conversa_id: string;
  /** a mensagem da pessoa que começou a leitura: o cartão vem depois da resposta da Alice a ela (null: no fim) */
  depois_de: number | null;
  tipo: "ligados" | "arquivo";
  fase: FaseEntendi;
  andamento: AndamentoEntendi | null;
  itens: ItemEntendi[];
  guardadas: number;
  corrigidas: number;
  /** leu depois do primeiro dia, quando a pessoa ligou algo: "Li o que você ligou" */
  aviso: boolean;
  arquivo?: string;
  motivo?: string | null;
  /** o que ela leu, para a frase antes do cartão no celular: "Li as 3 conversas e a Agenda" */
  lido?: string;
  /** só o que a pessoa conectou, para quando não achou nada novo: "suas conversas do WhatsApp e a Agenda" */
  lidas?: string;
};

/** "Lendo a conversa com a Ana: 2 de 3 conversas, depois a Agenda"; "Lendo chatgpt-export.zip: 180 de 412 conversas" */
export function textoAndamento(a: AndamentoEntendi | null): string {
  if (!a) return "Lendo o que você ligou";
  let t = `Lendo ${a.nome}`;
  if (a.total > 1 && a.unidade) t += `: ${a.numero} de ${a.total} ${a.unidade}`;
  if (a.depois) t += `, depois ${a.depois}`;
  return t;
}

/** "Li suas conversas do WhatsApp e a Agenda e não encontrei nada novo para guardar." */
export function textoVazia(c: { tipo: "ligados" | "arquivo"; lidas?: string }): string {
  const o = c.tipo === "arquivo" ? "o arquivo" : c.lidas || "o que você ligou";
  return `Li ${o} e não encontrei nada novo para guardar.`;
}

/** Depois de "Agora não": "Sem pressa. Separei 5 coisas que entendi sobre você e só guardo depois que você conferir." */
export function textoAdiada(n: number): string {
  const coisas = n === 1 ? "1 coisa" : `${n} coisas`;
  return `Sem pressa. Separei ${coisas} que entendi sobre você e só guardo depois que você conferir.`;
}

export const paraConferir = (n: number) => `${n} para conferir`;

export function botaoGuardar(n: number): string {
  if (n === 0) return "Guardar";
  return n === 1 ? "Guardar 1" : `Guardar os ${n}`;
}

/** A linha que fica no lugar do cartão depois de guardar. */
export function textoGuardadas(guardadas: number, corrigidas: number): string {
  if (guardadas === 0) return "Não guardei nada.";
  let t = guardadas === 1 ? "Guardei 1 lembrança" : `Guardei ${guardadas} lembranças`;
  if (corrigidas === 1) t += guardadas === 1 ? ", com a sua correção" : ", uma delas com a sua correção";
  else if (corrigidas > 1) t += `, ${corrigidas} delas com a sua correção`;
  return `${t}.`;
}

/** O que vai para o núcleo ao guardar: os marcados, com a correção quando a pessoa corrigiu. */
export function escolhidos(
  itens: ItemEntendi[],
  marcados: ReadonlySet<string>,
  correcoes: ReadonlyMap<string, string>,
): { id: string; texto?: string }[] {
  return itens
    .filter((i) => marcados.has(i.id))
    .map((i) => {
      const c = correcoes.get(i.id);
      return c?.trim() && c.trim() !== i.texto ? { id: i.id, texto: c.trim() } : { id: i.id };
    });
}

export const TEXTOS_ENTENDI = {
  titulo: "O que eu entendi",
  so_marcado: "Só guardo o que estiver marcado. Desmarque o que estiver errado ou que você prefere que eu não lembre.",
  so_marcado_curto: "Só guardo o que estiver marcado.",
  lendo_nota: "Leva uns minutos. Pode continuar conversando enquanto isso.",
  lendo_arquivo_nota: "Arquivos grandes levam uns 10 minutos. Pode continuar conversando.",
  nada: "Ainda não tenho nada para ler. Quando você ligar conversas do WhatsApp ou a Agenda, eu leio e te mostro aqui o que entendi, para você conferir.",
  nada_nota: "Ou só me conte as coisas aos poucos, nas conversas: eu guardo sozinha.",
  aviso: "Li o que você ligou.",
  vazia_nota: "Pode me contar as coisas aos poucos, enquanto a gente conversa. Eu guardo o que for importante.",
  escolher:
    "Traga o arquivo de exportação de outro assistente, como o ChatGPT ou o Claude: o .zip ou o .json que ele te manda por e-mail. Eu leio, te mostro o que entendi e só guardo o que você marcar.",
  escolher_nota: "O arquivo fica neste PC. Só os trechos que eu leio vão para o modelo, como numa conversa.",
  nao_reconheci: "Não reconheci este arquivo. Ele precisa ser a exportação de um assistente, em .zip ou .json.",
  trazer: "Trazer o que outro assistente sabe",
  erro_titulo: "Não consegui terminar de ler",
  erro: "Tive um problema no meio da leitura e não guardei nada. Podemos tentar de novo agora ou mais tarde.",
} as const;
