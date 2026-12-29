/** Cores e fontes do design aprovado do celular. */
export const cor = {
  papel: "#F4F4FA",
  tinta: "#1B1F3B",
  branco: "#FFFFFF",
  linha: "#DCDDEA",
  linhaForte: "#BFC1D8",
  linhaSuave: "#ECEDF6",
  ultramar: "#3438D1",
  marca: "#FBE38E",
  apoio: "#3A3F63",
  nevoa: "#565B7D",
  verde: "#1E7B4B",
  apagar: "#B3261E",
  ladoClaro: "#E8E9F6",
} as const;

/** Cores das frentes (fundo do quadrado da inicial e a letra). Pausada e finalizada ficam em cinza. */
export const corDeFrente = {
  laranja: { fundo: "#FCE6D3", letra: "#8A4300" },
  verde: { fundo: "#DDF3E6", letra: "#1E6B42" },
  indigo: { fundo: "#E6E7FB", letra: "#2A2EB0" },
  azul: { fundo: "#DCEBFA", letra: "#1D4F86" },
  rosa: { fundo: "#F9E1EA", letra: "#8C2350" },
  cinza: { fundo: "#ECEDF6", letra: "#3A3F63" },
} as const;

/** Tons das etiquetas e selos das frentes, do design aprovado. */
export const tom = {
  creme: "#FDF3DC",
  ambar: "#8A5200",
  marrom: "#5C3A00",
  verdeClaro: "#E3F4EA",
  realce: "#FFFBEA",
  realceBorda: "#F2DE9A",
  tracejado: "#A9ADFF",
  pontoProposta: "#F2B544",
  pontoAndamento: "#8E92F5",
  pontoConcluida: "#7BE0A0",
} as const;

export const fonte = {
  sans: "InstrumentSans",
  sansMedia: "InstrumentSans-Medium",
  sansForte: "InstrumentSans-SemiBold",
  serif: "Newsreader",
  serifMedia: "Newsreader-Medium",
  serifForte: "Newsreader-SemiBold",
  serifItalica: "Newsreader-Italic",
} as const;

export const ARQUIVOS_DE_FONTE = {
  [fonte.sans]: require("../../assets/fontes/InstrumentSans-Regular.ttf"),
  [fonte.sansMedia]: require("../../assets/fontes/InstrumentSans-Medium.ttf"),
  [fonte.sansForte]: require("../../assets/fontes/InstrumentSans-SemiBold.ttf"),
  [fonte.serif]: require("../../assets/fontes/Newsreader-Regular.ttf"),
  [fonte.serifMedia]: require("../../assets/fontes/Newsreader-Medium.ttf"),
  [fonte.serifForte]: require("../../assets/fontes/Newsreader-SemiBold.ttf"),
  [fonte.serifItalica]: require("../../assets/fontes/Newsreader-Italic.ttf"),
};
