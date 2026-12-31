// O que a bandeja mostra em cada estado, como nas telas aprovadas ("Bandeja: menu em cada estado", 19/12/2026).
// Só o modelo: quem desenha é a página bandeja.html (Windows) ou o menu do sistema.
import type { EstadoAlice, Parte } from "./supervisor";

export type Tom = "ligada" | "ligando" | "problema" | "desligada";
export type Icone =
  | "abrir"
  | "perguntar"
  | "aprovacoes"
  | "computador"
  | "desligar"
  | "ajustes"
  | "sair"
  | "aviso"
  | "tentar"
  | "baixar"
  | "parar"
  | "info";

export type Item = {
  acao: string;
  rotulo: string;
  icone: Icone;
  principal?: boolean;
  desligado?: boolean;
  atalho?: string;
};

export type ModeloMenu = {
  tom: Tom;
  titulo: string;
  texto: string;
  progresso?: number; // 0 a 1, enquanto liga
  faixa?: string; // "PC inteiro ligado até meia-noite"
  grupos: Item[][];
};

export type Contexto = {
  estado: EstadoAlice | null;
  aprovacoes: number;
  atualizacaoPronta: boolean;
  atalho: string; // "Ctrl+Alt+Espaço"
  /** o Mexer no PC; sem isto, um núcleo que ainda não tem a peça */
  mexer?: { inteiro: PcInteiro; mexendo: boolean };
};
export type PcInteiro = { ligado: boolean; prazo: "hora" | "dia" | "sempre" | null; ate: string | null };

/** "até meia-noite", "até 11:40"; vazio quando fica até ele desligar */
export function ateQuando(i: PcInteiro): string {
  if (i.prazo === "dia") return "até meia-noite";
  if (i.prazo !== "hora" || !i.ate) return "";
  const d = new Date(i.ate);
  return `até ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Com o PC inteiro ligado, a faixa e os itens de desligar e parar (quadro da bandeja, aprovado em 30/12/2026). */
function doMexer(c: Contexto): { faixa?: string; itens: Item[] } {
  if (!c.mexer) return { itens: [] };
  const { inteiro, mexendo } = c.mexer;
  const parar: Item = {
    acao: "mexer-parar",
    rotulo: "Parar o que ela está fazendo",
    icone: "parar",
    ...(mexendo ? {} : { desligado: true }),
  };
  if (inteiro.ligado)
    return {
      faixa: `PC inteiro ligado ${ateQuando(inteiro)}`.trim(),
      itens: [{ acao: "mexer-desligar", rotulo: "Desligar o PC inteiro", icone: "desligar" }, parar],
    };
  const abrir: Item = { acao: "mexer", rotulo: "Mexer no PC", icone: "computador" };
  return { itens: mexendo ? [abrir, parar] : [abrir] };
}

const COM_ARTIGO: Record<string, string> = {
  whatsapp: "o WhatsApp",
  busca: "a busca por sentido",
  grafo: "a memória em grafo",
  navegador: "o navegador da Alice",
  no: "a ligação com o celular",
  api: "a Alice",
};

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "o WhatsApp", "a busca por sentido"... para o meio de uma frase. */
export function parteNaFrase(p: Pick<Parte, "nome" | "titulo">): string {
  return COM_ARTIGO[p.nome] ?? p.titulo;
}

/** "O WhatsApp", "A busca por sentido"... para começar uma frase com a parte. */
export function nomeNaFrase(p: Pick<Parte, "nome" | "titulo">): string {
  const f = parteNaFrase(p);
  return f.charAt(0).toUpperCase() + f.slice(1);
}

/** O que está ligando agora, para o texto do menu Ligando. */
export function passoLigando(partes: Parte[]): string {
  const ligando = partes.find((p) => p.situacao === "ligando");
  if (!ligando) return "Ligando a Alice.";
  if (ligando.nome === "busca") return "Carregando a busca por sentido na placa de vídeo.";
  if (ligando.nome === "grafo" && (ligando.motivo === "abrindo_docker" || /docker/i.test(ligando.detalhe)))
    return "Abrindo o Docker Desktop para o grafo.";
  return `Ligando ${parteNaFrase(ligando)}.`;
}

export function partesParadas(e: EstadoAlice | null): Parte[] {
  return (e?.partes ?? []).filter((p) => p.situacao === "parado");
}

export function tomDe(c: Contexto): Tom {
  const e = c.estado?.alice.estado;
  if (!e || e === "desligada" || e === "desligando") return "desligada";
  if (e === "ligando") return "ligando";
  return partesParadas(c.estado).length ? "problema" : "ligada";
}

export function modeloMenu(c: Contexto): ModeloMenu {
  const tom = tomDe(c);
  const fim: Item[] = [
    { acao: "ajustes", rotulo: "Ajustes", icone: "ajustes" },
    { acao: "sair", rotulo: "Sair", icone: "sair" },
  ];
  if (tom === "desligada") {
    return {
      tom,
      titulo: "Alice desligada",
      texto: "Celular e navegador mostram que o PC está sem a Alice.",
      grupos: [
        [
          { acao: "ligar", rotulo: "Ligar a Alice", icone: "desligar", principal: true },
          { acao: "abrir", rotulo: "Abrir a Alice", icone: "abrir" },
        ],
        fim,
      ],
    };
  }
  if (tom === "ligando") {
    const partes = c.estado?.partes ?? [];
    const contaveis = partes.filter((p) => p.situacao !== "fora");
    const prontas = contaveis.filter((p) => p.situacao === "funcionando").length;
    return {
      tom,
      titulo: "Ligando a Alice",
      texto: `${passoLigando(partes)} ${prontas} de ${contaveis.length} peças prontas.`,
      progresso: contaveis.length ? prontas / contaveis.length : 0,
      grupos: [
        [
          { acao: "abrir", rotulo: "Abrir a Alice", icone: "abrir", principal: true },
          { acao: "perguntar", rotulo: "Perguntar à Alice quando ligar", icone: "perguntar", desligado: true },
        ],
        [
          { acao: "computador", rotulo: "Este computador", icone: "computador" },
          { acao: "desligar", rotulo: "Cancelar e desligar", icone: "desligar" },
        ],
        fim,
      ],
    };
  }
  const { faixa, itens: mexer } = doMexer(c);
  const comMexer = mexer.length ? [mexer] : [];
  if (tom === "problema") {
    const paradas = partesParadas(c.estado);
    const p = paradas[0];
    const nomes = paradas.map(parteNaFrase);
    const quem =
      nomes.length === 1
        ? nomes[0]
        : nomes.length <= 3
          ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`
          : `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2} peças`;
    const verbo = nomes.length === 1 ? "parou e não voltou" : "pararam e não voltaram";
    return {
      tom,
      titulo: paradas.length === 1 ? "Alice ligada, com um problema" : `Alice ligada, com ${paradas.length} problemas`,
      texto: `${maiuscula(quem)} ${verbo} depois de ${p.tentativas} tentativas. O resto funciona.`,
      faixa,
      grupos: [
        [
          { acao: "computador", rotulo: "Ver o que aconteceu", icone: "aviso", principal: true },
          paradas.length === 1
            ? { acao: `tentar:${p.nome}`, rotulo: `Tentar ligar ${parteNaFrase(p)} de novo`, icone: "tentar" }
            : {
                acao: `tentar:${paradas.map((x) => x.nome).join(",")}`,
                rotulo: `Tentar ligar as ${paradas.length} peças de novo`,
                icone: "tentar",
              },
          { acao: "abrir", rotulo: "Abrir a Alice", icone: "abrir" },
        ],
        ...(faixa ? comMexer : []),
        [{ acao: "desligar", rotulo: "Desligar a Alice", icone: "desligar" }],
        fim,
      ],
    };
  }
  if (c.atualizacaoPronta) {
    return {
      tom,
      titulo: "Alice ligada",
      texto: "Versão nova baixada e conferida. Reiniciar leva uns 20 segundos.",
      faixa,
      grupos: [
        [
          { acao: "atualizar", rotulo: "Reiniciar e atualizar", icone: "baixar", principal: true },
          { acao: "novidades", rotulo: "O que mudou", icone: "info" },
        ],
        ...(faixa ? comMexer : []),
        [
          { acao: "abrir", rotulo: "Abrir a Alice", icone: "abrir" },
          { acao: "desligar", rotulo: "Desligar a Alice", icone: "desligar" },
        ],
        fim,
      ],
    };
  }
  const primeiro: Item[] = [
    { acao: "abrir", rotulo: "Abrir a Alice", icone: "abrir", principal: true },
    { acao: "perguntar", rotulo: "Perguntar à Alice", icone: "perguntar", atalho: c.atalho },
  ];
  if (c.aprovacoes > 0)
    primeiro.push({
      acao: "aprovacoes",
      rotulo: c.aprovacoes === 1 ? "1 aprovação esperando" : `${c.aprovacoes} aprovações esperando`,
      icone: "aprovacoes",
    });
  return {
    tom,
    titulo: "Alice ligada",
    texto: "Tudo funcionando neste computador.",
    faixa,
    grupos: [
      primeiro,
      ...comMexer,
      [
        { acao: "computador", rotulo: "Este computador", icone: "computador" },
        { acao: "desligar", rotulo: "Desligar a Alice", icone: "desligar" },
      ],
      fim,
    ],
  };
}

/** Qual desenho de ícone vai na bandeja (os PNGs gerados por scripts/icones.mjs). */
export function iconeDaBandeja(c: Contexto): string {
  const tom = tomDe(c);
  if (tom === "desligada") return "desligada";
  if (tom === "ligando") return "ligando";
  if (tom === "problema") return "problema";
  if (c.atualizacaoPronta) return "atualizacao";
  if (c.aprovacoes > 9) return "ligada-9mais";
  return c.aprovacoes > 0 ? `ligada-${c.aprovacoes}` : "ligada";
}

/** A primeira linha do menu do Linux, que não desenha o cabeçalho (quadro aprovado em 20/12/2026). */
export function linhaDoLinux(m: ModeloMenu, c: Contexto): string {
  if (m.faixa) return m.faixa;
  if (m.tom === "ligada" && !c.atualizacaoPronta) return "Alice ligada: tudo funcionando";
  if (m.tom === "ligando") {
    const partes = (c.estado?.partes ?? []).filter((p) => p.situacao !== "fora");
    return `Ligando a Alice: ${partes.filter((p) => p.situacao === "funcionando").length} de ${partes.length} peças prontas`;
  }
  return m.titulo;
}
