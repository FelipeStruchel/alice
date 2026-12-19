import { resumir } from "./formatos";

/** Por que a Alice não respondeu, para cada tela escrever do seu jeito. */
export type ErroDeResposta = { tipo: "sem-claude" } | { tipo: "limite" } | { tipo: "outro"; detalhe: string | null };

export function classificarErro(msg: string): ErroDeResposta {
  if (/n[ãa]o encontrado|not found|ENOENT/i.test(msg)) return { tipo: "sem-claude" };
  if (/limite|limit|quota|rate|usage/i.test(msg)) return { tipo: "limite" };
  return { tipo: "outro", detalhe: msg ? resumir(msg, 200) : null };
}
