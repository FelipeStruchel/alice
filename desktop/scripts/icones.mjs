// Os ícones da bandeja (os cinco do canvas "Alice: app de PC": ligada com o número de aprovações, ligando com a
// onda andando, com um problema, desligada e atualização pronta) e o ícone do app, em PNG, a partir do SVG da
// marca. Rode quando o desenho mudar; os PNGs ficam no repositório (recursos/icones).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "recursos", "icones");
const pasta = join(raiz, "bandeja");
mkdirSync(pasta, { recursive: true });

const ONDA = "M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8";
// A bandeja usa 32x32 (o sistema reduz para 16 ou 24); a onda de 34x22 fica centrada.
function svg({
  traco = "#E8E9F6",
  ponto = "#FBE38E",
  deslocamento = null,
  marca = null,
  numero = null,
  fundo = "#1B1F3B",
  selo = "#A9ADFF",
  seloTexto = "#1B1F3B",
}) {
  const tracejado = deslocamento === null ? "" : ` stroke-dasharray="48 48" stroke-dashoffset="${deslocamento}"`;
  const extra = [];
  if (marca) extra.push(`<circle cx="27" cy="25" r="5" fill="${marca}" stroke="${fundo}" stroke-width="2"/>`);
  if (numero) {
    const largo = numero.length > 1 ? 16 : 12;
    extra.push(
      `<rect x="${32 - largo}" y="0" width="${largo}" height="12" rx="6" fill="${selo}"/>`,
      `<text x="${32 - largo / 2}" y="9.5" font-family="Arial, sans-serif" font-size="10" font-weight="700" text-anchor="middle" fill="${seloTexto}">${numero}</text>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g transform="translate(-1 5)"><path d="${ONDA}" fill="none" stroke="${traco}" stroke-width="2.6" stroke-linecap="round"${tracejado}/><circle cx="29" cy="7" r="4" fill="${ponto}"/></g>${extra.join("")}</svg>`;
}

function png(nome, s, tamanho = 32) {
  const r = new Resvg(s, { fitTo: { mode: "width", value: tamanho }, font: { loadSystemFonts: true } });
  writeFileSync(join(pasta, `${nome}.png`), r.render().asPng());
  if (tamanho === 32)
    writeFileSync(
      join(pasta, `${nome}@2x.png`),
      new Resvg(s, { fitTo: { mode: "width", value: 64 }, font: { loadSystemFonts: true } }).render().asPng(),
    );
}

png("ligada", svg({}));
for (let n = 1; n <= 9; n++) png(`ligada-${n}`, svg({ numero: String(n) }));
png("ligada-9mais", svg({ numero: "9+" }));
for (let q = 0; q < 8; q++) png(`ligando-${q}`, svg({ traco: "#A9ADFF", deslocamento: 48 - q * 12 }));
png("problema", svg({ marca: "#F2B544" }));
png("desligada", svg({ traco: "#8E92B8", ponto: "#565B7D" }));
png("atualizacao", svg({ marca: "#7BE0A0" }));

// Barra de tarefas clara (quadro aprovado em 20/12/2026): a onda fica azul-escura; o selo e o ponto mantêm a cor.
const clara = { traco: "#1B1F3B", fundo: "#F3F3F5", selo: "#3438D1", seloTexto: "#FFFFFF" };
png("clara-ligada", svg(clara));
for (let n = 1; n <= 9; n++) png(`clara-ligada-${n}`, svg({ ...clara, numero: String(n) }));
png("clara-ligada-9mais", svg({ ...clara, numero: "9+" }));
for (let q = 0; q < 8; q++) png(`clara-ligando-${q}`, svg({ ...clara, traco: "#3438D1", deslocamento: 48 - q * 12 }));
png("clara-problema", svg({ ...clara, marca: "#F2B544" }));
png("clara-desligada", svg({ ...clara, traco: "#8E92B8", ponto: "#565B7D" }));
png("clara-atualizacao", svg({ ...clara, marca: "#7BE0A0" }));

// O ícone do app é o logo aprovado da marca (docs/marca/alice-logo.svg): o fio da conversa terminando no ponto
// amarelo de uma lembrança, sobre a tinta.
const app = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#1B1F3B"/><g transform="translate(17.38 29.75) scale(2.75)"><path d="${ONDA}" fill="none" stroke="#A9ADFF" stroke-width="2.6" stroke-linecap="round"/><circle cx="29" cy="7" r="4.4" fill="#FBE38E"/></g></svg>`;
writeFileSync(join(raiz, "app.png"), new Resvg(app, { fitTo: { mode: "width", value: 512 } }).render().asPng());
console.log("ícones em recursos/icones");

// Os mesmos do app do celular (cliente/assets): o logo inteiro, e a onda sozinha onde o sistema recorta ou pinta. O
// Android corta as bordas do ícone (só os 61% do meio sempre aparecem) e desenha o aviso só com a silhueta.
const celular = join(raiz, "..", "..", "..", "cliente", "assets");
const onda = (lado, escala, traco = "#A9ADFF", ponto = "#FBE38E") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 120 120"><g transform="translate(${60 - 17 * escala} ${60 - 11 * escala}) scale(${escala})"><path d="${ONDA}" fill="none" stroke="${traco}" stroke-width="2.6" stroke-linecap="round"/><circle cx="29" cy="7" r="4.4" fill="${ponto}"/></g></svg>`;
const gravar = (nome, s, lado) =>
  writeFileSync(join(celular, nome), new Resvg(s, { fitTo: { mode: "width", value: lado } }).render().asPng());
gravar("icon.png", app, 1024);
gravar("splash-icon.png", app, 1024);
gravar("android-icon-foreground.png", onda(512, 1.9), 512);
gravar("android-icon-monochrome.png", onda(432, 1.9, "#FFFFFF", "#FFFFFF"), 432);
gravar("notification-icon.png", onda(96, 3.3, "#FFFFFF", "#FFFFFF"), 96);
console.log("ícones em cliente/assets");
