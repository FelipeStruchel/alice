/**
 * Lembretes no celular com o PC desligado: o que ele marcou e ainda não chegou ao PC (a fila), a lista como ela fica
 * com isso, e os avisos que o próprio celular dá na hora. Só contas, sem nada do aparelho; as mesmas regras do núcleo
 * (src/alice/lembretes.py), que decide de novo quando a fila chega lá.
 */
import {
  type AcaoLembrete,
  asHora,
  diasAte,
  type Lembrete,
  type LembreteFeito,
  type ListaLembretes,
  minuscula,
  type OpcaoAdiar,
  opcoesDeAdiar,
} from "./lembretes";

export type AcaoNaFila = {
  id: string;
  tipo: "feito" | "adiar";
  lembrete: string;
  ocorrencia: string;
  opcao?: OpcaoAdiar;
  /** quando ele tocou */
  em: string;
};

/** O que se repete e já chegou numa vez mais nova: a nova toma o lugar da que ficou sem resposta. */
function avancar(l: Lembrete, agora: Date): Lembrete {
  const vezes = l.proximas.filter((t, i) => i > 0 && new Date(t) <= agora);
  const nova = vezes[vezes.length - 1];
  return nova ? { ...l, em: nova, ocorrencia: nova, proximas: l.proximas.slice(l.proximas.indexOf(nova)) } : l;
}

/** A vez de `a` neste lembrete, como o núcleo vai fazer. null: saiu da lista. */
function aplicar(l: Lembrete, a: AcaoNaFila): Lembrete | null {
  const toque = new Date(a.em);
  if (a.tipo === "adiar") {
    const em = opcoesDeAdiar(l, toque).find((o) => o.opcao === a.opcao)?.em;
    return em ? { ...l, em, proximas: [em, ...l.proximas.slice(1).filter((t) => t > em)] } : l;
  }
  const passou = Math.max(toque.getTime(), new Date(l.ocorrencia).getTime());
  const i = l.proximas.findIndex((t, n) => n > 0 && new Date(t).getTime() > passou);
  if (i < 0) return null;
  return { ...l, em: l.proximas[i], ocorrencia: l.proximas[i], proximas: l.proximas.slice(i) };
}

/** A lista guardada, com o que espera na fila já valendo. */
export function comAFila(lista: ListaLembretes, fila: AcaoNaFila[], agora: Date): ListaLembretes {
  const lembretes = new Map(lista.lembretes.map((l) => [l.id, avancar(l, agora)]));
  const feitos: LembreteFeito[] = lista.feitos.filter((f) => diasAte(f.feito_em, agora) === 0);
  for (const a of fila) {
    const l = lembretes.get(a.lembrete);
    if (!l || l.ocorrencia !== a.ocorrencia) continue;
    const novo = aplicar(l, a);
    if (novo) lembretes.set(l.id, novo);
    else lembretes.delete(l.id);
    if (a.tipo === "feito" && diasAte(a.em, agora) === 0)
      feitos.push({
        acao: a.id,
        id: l.id,
        titulo: l.titulo,
        ocorrencia: l.ocorrencia,
        feito_em: a.em,
        repete_texto: l.repete_texto,
        frente: l.frente,
        pendente: true,
      });
  }
  return { ...lista, lembretes: [...lembretes.values()], feitos };
}

/** O que a barra de Desfazer precisa, para uma ação que ficou na fila. */
export function resultadoNaFila(l: Lembrete, a: AcaoNaFila): AcaoLembrete {
  const novo = aplicar(l, a);
  return { lembrete: novo ?? l, acao: a.id, proximo: a.tipo === "feito" ? (novo?.em ?? null) : null };
}

/** O sistema guarda poucos avisos marcados por app (o iPhone, 64): ficam os mais próximos. */
export const MAXIMO_DE_AVISOS = 60;

export type AvisoMarcado = {
  id: string;
  lembrete: string;
  ocorrencia: string;
  em: string;
  titulo: string;
  texto: string;
};

/** "Lembrete das 7:00, toda segunda. Frente Casa." */
function textoDoAviso(l: Lembrete, em: string): string {
  const hora = asHora(em).replace(/^às/, "das").replace(/^à/, "da");
  const repete = l.repete_texto ? `, ${minuscula(l.repete_texto)}` : "";
  return `Lembrete ${hora}${repete}.${l.frente ? ` Frente ${l.frente.nome}.` : ""}`;
}

/** Os avisos que este celular deve ter marcados agora. O id muda com a hora e com o texto: mudou, troca o aviso. */
export function avisosParaMarcar(lembretes: Lembrete[], agora: Date): AvisoMarcado[] {
  return lembretes
    .filter((l) => l.status === "ativo" && !l.parado)
    .flatMap((l) =>
      l.proximas.map((em, i) => {
        const texto = textoDoAviso(l, em);
        return {
          id: `lembrete|${l.id}|${new Date(em).getTime()}|${l.titulo}|${texto}`,
          lembrete: l.id,
          ocorrencia: i === 0 ? l.ocorrencia : em,
          em,
          titulo: l.titulo,
          texto,
        };
      }),
    )
    .filter((a) => new Date(a.em) > agora)
    .sort((a, b) => new Date(a.em).getTime() - new Date(b.em).getTime())
    .slice(0, MAXIMO_DE_AVISOS);
}
