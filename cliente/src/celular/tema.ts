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

export const fonte = {
  sans: "InstrumentSans",
  sansMedia: "InstrumentSans-Medium",
  sansForte: "InstrumentSans-SemiBold",
  serif: "Newsreader",
  serifMedia: "Newsreader-Medium",
  serifItalica: "Newsreader-Italic",
} as const;

export const ARQUIVOS_DE_FONTE = {
  [fonte.sans]: require("../../assets/fontes/InstrumentSans-Regular.ttf"),
  [fonte.sansMedia]: require("../../assets/fontes/InstrumentSans-Medium.ttf"),
  [fonte.sansForte]: require("../../assets/fontes/InstrumentSans-SemiBold.ttf"),
  [fonte.serif]: require("../../assets/fontes/Newsreader-Regular.ttf"),
  [fonte.serifMedia]: require("../../assets/fontes/Newsreader-Medium.ttf"),
  [fonte.serifItalica]: require("../../assets/fontes/Newsreader-Italic.ttf"),
};
