/** Os exemplos do design aprovado das respostas visuais, para os testes e a vitrine: uma conversa por quadro. */
import type { Lembranca, Mensagem } from "../src/nucleo";
import { arquivo, ha } from "./arquivosFalso";
import { dadosDeFrentes, rotasDeFrentes } from "./frentesFalso";

export const PLANTA = `<svg role="img" aria-label="Planta da sala para a festa: salgados à esquerda da janela, bebidas à direita, espaço livre no meio, mesa do bolo na parede em frente à janela e som perto da tomada" viewBox="0 0 640 430" width="640" style="display:block;height:auto" font-family="Instrument Sans,system-ui,sans-serif">
<rect width="640" height="430" fill="#fff"/>
<rect x="24" y="24" width="592" height="382" rx="4" fill="#F7F7FC" stroke="#1B1F3B" stroke-width="6"/>
<path d="M230 24H410" stroke="#fff" stroke-width="8"/>
<path d="M230 24H410" stroke="#93CCFF" stroke-width="4"/>
<text x="320" y="55" font-size="17" font-weight="500" fill="#565B7D" text-anchor="middle">janela</text>
<path d="M24 300V380" stroke="#F7F7FC" stroke-width="8"/>
<path d="M27 380a78 78 0 0 0 76-78" fill="none" stroke="#8E92B8" stroke-dasharray="5 5"/>
<text x="70" y="401" font-size="17" font-weight="500" fill="#565B7D" text-anchor="middle">entrada</text>
<rect x="52" y="60" width="150" height="66" rx="10" fill="#FCE6D3"/>
<text x="127" y="90" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Salgados</text>
<text x="127" y="113" font-size="17" font-weight="400" fill="#6B3500" text-anchor="middle">longe do sol</text>
<rect x="438" y="60" width="150" height="66" rx="10" fill="#DCEBFA"/>
<text x="513" y="90" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Bebidas</text>
<text x="513" y="113" font-size="17" font-weight="400" fill="#1D4F86" text-anchor="middle">perto da cozinha</text>
<rect x="232" y="160" width="190" height="110" rx="16" fill="#DDF3E6"/>
<text x="327" y="212" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Espaço livre</text>
<text x="327" y="234" font-size="17" font-weight="400" fill="#1E6B42" text-anchor="middle">para as crianças</text>
<rect x="230" y="318" width="194" height="60" rx="10" fill="#F9E1EA"/>
<text x="327" y="346" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Mesa do bolo</text>
<text x="327" y="367" font-size="17" font-weight="400" fill="#8C2350" text-anchor="middle">na parede lisa</text>
<rect x="70" y="180" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<rect x="70" y="226" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<rect x="126" y="180" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<rect x="126" y="226" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<text x="116" y="279" font-size="19" font-weight="600" fill="#1B1F3B" text-anchor="middle">Cadeiras</text>
<rect x="500" y="300" width="88" height="70" rx="10" fill="#1B1F3B"/>
<text x="544" y="342" font-size="21" font-weight="600" fill="#fff" text-anchor="middle">Som</text>
<circle cx="608" cy="336" r="5" fill="#F2B544"/>
<text x="528" y="289" font-size="17" font-weight="500" fill="#565B7D" text-anchor="middle">tomada ao lado</text>
</svg>`;
export const PLANTA_2 = `<svg role="img" aria-label="Planta da sala para a festa: salgados à esquerda da janela, bebidas à direita, espaço livre no meio, mesa do bolo embaixo da janela e som perto da tomada" viewBox="0 0 640 430" width="640" style="display:block;height:auto" font-family="Instrument Sans,system-ui,sans-serif">
<rect width="640" height="430" fill="#fff"/>
<rect x="24" y="24" width="592" height="382" rx="4" fill="#F7F7FC" stroke="#1B1F3B" stroke-width="6"/>
<path d="M230 24H410" stroke="#fff" stroke-width="8"/>
<path d="M230 24H410" stroke="#93CCFF" stroke-width="4"/>
<text x="320" y="55" font-size="17" font-weight="500" fill="#565B7D" text-anchor="middle">janela</text>
<path d="M24 300V380" stroke="#F7F7FC" stroke-width="8"/>
<path d="M27 380a78 78 0 0 0 76-78" fill="none" stroke="#8E92B8" stroke-dasharray="5 5"/>
<text x="70" y="401" font-size="17" font-weight="500" fill="#565B7D" text-anchor="middle">entrada</text>
<rect x="52" y="60" width="150" height="66" rx="10" fill="#FCE6D3"/>
<text x="127" y="90" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Salgados</text>
<text x="127" y="113" font-size="17" font-weight="400" fill="#6B3500" text-anchor="middle">longe do sol</text>
<rect x="438" y="60" width="150" height="66" rx="10" fill="#DCEBFA"/>
<text x="513" y="90" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Bebidas</text>
<text x="513" y="113" font-size="17" font-weight="400" fill="#1D4F86" text-anchor="middle">perto da cozinha</text>
<rect x="232" y="160" width="190" height="110" rx="16" fill="#DDF3E6"/>
<text x="327" y="212" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Espaço livre</text>
<text x="327" y="234" font-size="17" font-weight="400" fill="#1E6B42" text-anchor="middle">para as crianças</text>
<rect x="230" y="66" width="194" height="60" rx="10" fill="#F9E1EA"/>
<text x="327" y="94" font-size="21" font-weight="600" fill="#1B1F3B" text-anchor="middle">Mesa do bolo</text>
<text x="327" y="115" font-size="17" font-weight="400" fill="#8C2350" text-anchor="middle">na luz da janela</text>
<rect x="70" y="180" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<rect x="70" y="226" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<rect x="126" y="180" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<rect x="126" y="226" width="36" height="32" rx="8" fill="#E6E7FB" stroke="#A9ADE8"/>
<text x="116" y="279" font-size="19" font-weight="600" fill="#1B1F3B" text-anchor="middle">Cadeiras</text>
<rect x="500" y="300" width="88" height="70" rx="10" fill="#1B1F3B"/>
<text x="544" y="342" font-size="21" font-weight="600" fill="#fff" text-anchor="middle">Som</text>
<circle cx="608" cy="336" r="5" fill="#F2B544"/>
<text x="528" y="289" font-size="17" font-weight="500" fill="#565B7D" text-anchor="middle">tomada ao lado</text>
</svg>`;
export const CONVITE = `<div style="width:360px;box-sizing:border-box;background:#FBEAF0;color:#5E1435;text-align:center;padding:22.0px 24.0px 30.0px;font-family:Newsreader,Georgia,serif">
<svg aria-hidden="true" viewBox="0 0 360 170" width="100%" style="display:block">
<g fill="none" stroke="#C98AA3" stroke-width="1.5">
<path d="M86 104c4 30-8 44 2 66M150 84c-4 34 10 54 0 86M216 96c6 30-8 50 2 74M280 76c-6 40 8 60 0 94"/>
</g>
<ellipse cx="86" cy="66" rx="31" ry="38" fill="#D9698A"/>
<ellipse cx="150" cy="46" rx="31" ry="38" fill="#F2C94C"/>
<ellipse cx="216" cy="58" rx="31" ry="38" fill="#7F86E0"/>
<ellipse cx="280" cy="40" rx="29" ry="36" fill="#F2A07B"/>
<g fill="#fff" opacity=".45">
<ellipse cx="76" cy="50" rx="6" ry="11"/>
<ellipse cx="140" cy="30" rx="6" ry="11"/>
<ellipse cx="206" cy="42" rx="6" ry="11"/>
<ellipse cx="271" cy="25" rx="6" ry="10"/>
</g>
</svg>
<div style="font-size:54.0px;line-height:1.02;font-weight:500;letter-spacing:-.02em;margin-top:6.0px">Bia faz 6</div>
<div style="font-size:20.0px;line-height:1.45;margin-top:14.0px;color:#7A2147">Sábado, 9 de janeiro, às 15h<br>na casa da Marina</div>
<div style="font-family:Instrument Sans,system-ui,sans-serif;font-size:15.0px;margin-top:18.0px;color:#7A2147">Confirme até quarta, por favor</div>
</div>`;

export const cerca = (oque: string, corpo: string | object) =>
  `\`\`\`${oque}\n${typeof corpo === "string" ? corpo : JSON.stringify(corpo)}\n\`\`\``;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const V26 = [610, 580, 640, 590, 655, 720, 700, 630, 610, 690, 850, 1240];
const V25 = [560, 540, 575, 600, 590, 640, 610, 580, 595, 620, 700, 980];
const LUZ = [142, 139, 150, 148, 155, 160, 158, 163, 166, 171, 168, 212];
const GASTOS = [
  ["Mercado", 780],
  ["Luz", 212],
  ["Internet", 120],
  ["Remédio do Thor", 86],
  ["Água", 42],
];
export const CARTAO = {
  titulo: "Dezembro de 2026",
  unidade: "R$",
  numeros: [
    { rotulo: "Total do mês", soma: [780, 212, 120, 86, 42], nota: "o maior do ano" },
    { rotulo: "Contra novembro", diferenca: [850, 1240], nota: "novembro foi R$ 850" },
    { rotulo: "Maior gasto", valor: 780, nota: "mercado" },
  ],
  barras: GASTOS,
};
export const GRAFICO = {
  titulo: "Gastos da casa em 2026, por mês",
  tipo: "colunas",
  unidade: "R$",
  rotulos: MESES,
  valores: V26,
  destaque: "dez",
  media: true,
  fonte: "gastos-2026.xlsx",
};
const THOR = {
  titulo: "Consulta do Thor",
  dados: [
    { icone: "data", texto: "**Segunda, 4 de janeiro, às 9:30**" },
    { icone: "pessoa", texto: "[[Dr. Paulo, que atende só de manhã na segunda]]" },
    { icone: "levar", texto: "Carteira de vacinação e o exame de sangue" },
  ],
};
const VIAGEM = {
  titulo: "Viagem de julho",
  unidade: "R$",
  meta: { tem: 1900, alvo: 3000, por_mes: 190 },
  memoria: true,
};
export const PLANOS = {
  titulo: "Planos de internet",
  opcoes: [
    { nome: "Casa 500", sub: "Vila Fibra" },
    { nome: "Casa 700", sub: "Vila Fibra" },
  ],
  linhas: [
    ["Por mês", "**R$ 109,90**", "**R$ 139,90**"],
    ["Velocidade", "500 mega", "700 mega"],
    ["Instalação", "Grátis", "R$ 100"],
    ["Roteador incluso", true, false],
    ["Fidelidade", "12 meses", "Sem fidelidade"],
  ],
  escolha: "Casa 500",
  visto: "no site da operadora",
};
export const VACINAS = {
  titulo: "Vacinas do Thor",
  datas: [
    { quando: "2026-01-10", titulo: "V10 e antirrábica", detalhe: "Dr. Paulo" },
    { quando: "2026-03-14", titulo: "Gripe", detalhe: "Feira de vacinação" },
    { quando: "hoje", titulo: "Tudo em dia", detalhe: "28 de dezembro" },
    { quando: "2027-01-10", titulo: "V10 e antirrábica vencem", detalhe: "Dá para tomar na consulta do dia 4" },
    { quando: "2027-03-14", titulo: "Gripe vence" },
  ],
  fonte: "carteira-thor.jpg",
};
export const FOTOS_PY = `from pathlib import Path
from datetime import datetime

pasta = Path.home() / "Pictures" / "Festa"

for foto in sorted(pasta.glob("*.jpg")):
    dia = datetime.fromtimestamp(foto.stat().st_mtime)
    novo = foto.with_name(f"{dia:%Y-%m-%d_%H%M%S}.jpg")
    if not novo.exists():
        foto.rename(novo)`;
export const RECEITA = `# Bolo de fubá da vó

Rende uma forma média. Fica pronto em **50 minutos**.

## Ingredientes

- 3 ovos
- 2 xícaras de fubá
- 1 xícara de açúcar
- 1 copo de leite
- Uma pitada de erva-doce

## Como fazer

1. Bata os ovos com o açúcar.
2. Junte o leite e o fubá **aos poucos**.
3. Asse a 180 graus até dourar.

> Se grudar, é porque teve pressa.`;
const COMPRAS = Array.from({ length: 32 }, (_, i) => {
  const lojas = ["Mercado do bairro", "Padaria", "Farmácia do Thor", "Feira", "Açougue"];
  return `| ${(i % 28) + 1}/12 | ${lojas[i % 5]} | R$ ${(20 + ((i * 37) % 180)).toFixed(2).replace(".", ",")} |`;
}).join("\n");
export const TABELA_GASTOS = `| Gasto | Novembro | Dezembro |
|---|---|---|
| Mercado | R$ 520,00 | R$ 780,00 |
| Luz | R$ 168,40 | R$ 212,10 |
| Internet | R$ 119,90 | R$ 119,90 |
| Água | R$ 41,70 | R$ 42,00 |
| Total | = | = |`;
const TABELA_LARGA = `| Plano | Velocidade | Por mês | Instalação | Fidelidade | Roteador | Suporte |
|---|---|---|---|---|---|---|
| Casa 300 | 300 mega | R$ 89,90 | Grátis | 12 meses | Incluso | Só pelo aplicativo |
| Casa 500 | 500 mega | R$ 109,90 | Grátis | 12 meses | Incluso | Telefone e aplicativo |
| Casa 700 | 700 mega | R$ 139,90 | R$ 100 | Sem | R$ 10/mês | Telefone e aplicativo |`;

const nota = (id: string, texto: string, dia: string): Lembranca => ({
  episodio_id: id,
  texto,
  ocorreu_em: `2026-12-${dia}T12:00:00-03:00`,
});
export const NOTAS = [
  nota("n1", "A V10 do Thor vence em 10/01; o retorno é com o Dr. Paulo.", "12"),
  nota("n2", "O Dr. Paulo atende só de manhã na segunda.", "15"),
  nota("n3", "A ração do Thor é a de cordeiro. A de frango faz mal para ele.", "03"),
];

let id = 0;
const dele = (texto: string, m: Partial<Mensagem> = {}): Mensagem => ({
  id: ++id,
  papel: "felipe",
  texto,
  em: ha(2),
  ...m,
});
const dela = (texto: string, m: Partial<Mensagem> = {}): Mensagem => ({
  id: ++id,
  papel: "alice",
  texto,
  em: ha(1),
  ...m,
});
const planta = (codigo: string, titulo = "Planta da sala para a festa") =>
  cerca(
    `desenho titulo="${titulo}" largura=640 altura=430 palavras="salgados à esquerda da janela, bebidas à direita, bolo na parede lisa e som perto da tomada"`,
    codigo,
  );
const convite = cerca(
  'desenho titulo="Convite da Bia" largura=360 altura=413 palavras="convite rosa com quatro balões"',
  CONVITE,
);
const junta = (...ps: string[]) => ps.join("\n\n");
const versao2 = { versao: 2, versoes: 2, anterior: { id: "a-receita-1", versao: 1 }, autor: "alice" as const };

export const ARQUIVOS_DE_TEXTO = {
  md: arquivo({ nome: "receita-da-vo.md", autor: "alice", detalhe: "Texto formatado, 1 página" }),
  py: arquivo({ nome: "renomeia_fotos.py", autor: "alice", detalhe: "Python, 10 linhas" }),
  txt: arquivo({ nome: "bilhete.txt", autor: "alice", detalhe: "Texto, 6 linhas" }),
  csv: arquivo({ nome: "gastos-da-casa.csv", autor: "alice", detalhe: "CSV, 5 linhas" }),
  bat: arquivo({ nome: "copia-das-fotos.bat", autor: "alice", detalhe: "Comandos do Windows, 3 linhas" }),
  md2: arquivo({ id: "a-receita-2", nome: "receita-da-vo.md", detalhe: "Texto formatado, 1 página", ...versao2 }),
  html: arquivo({ nome: "convite.html", autor: "alice", detalhe: "HTML, 38 linhas" }),
  fora: arquivo({ nome: "promocao.html", detalhe: "HTML, 3 linhas" }),
  log: arquivo({ nome: "erros.log", detalhe: "Texto, 48.300 linhas" }),
  json: arquivo({ nome: "config.json", detalhe: "JSON, 24 linhas" }),
  anotacoes: arquivo({ nome: "anotacoes.md", detalhe: "Texto formatado" }),
  vazio: arquivo({ nome: "notas.txt", autor: "alice", detalhe: "Texto, vazio" }),
};
const A = ARQUIVOS_DE_TEXTO;

/** O número é o do quadro. */
export const QUADROS: Record<string, { titulo: string; mensagens: Mensagem[] }> = {
  "1": {
    titulo: "Contas de dezembro",
    mensagens: [
      dele("como ficaram as contas de dezembro?"),
      dela(
        junta(
          "Dezembro fechou em **R$ 1.240**, o mês mais caro do ano. A maior parte da diferença veio do mercado, que passou de R$ 520 para R$ 780.",
          cerca("cartao", CARTAO),
          cerca("grafico", GRAFICO),
        ),
        { trilha: ["Leu gastos-2026.xlsx"] },
      ),
    ],
  },
  "2": {
    titulo: "Consulta do Thor",
    mensagens: [
      dele("o que eu levo e pergunto na consulta do Thor?"),
      dela(
        junta(
          "Aqui está o que importa para segunda.",
          cerca("cartao", THOR),
          "## O que perguntar",
          "1. **Vacina:** a [[V10 vence em 10 de janeiro]]. Dá para tomar já nessa consulta?\n2. **Ração:** [[a de frango faz mal para ele]]. Vale pedir a troca do antipulgas, que tem sabor de frango.\n3. **Espirros:** começaram no domingo. Conte se pioram depois do passeio.",
          "## Antes de sair",
          "Ele precisa estar em jejum de **4 horas** se for repetir o exame. Ligue para confirmar.",
        ),
        { lembrancas: NOTAS },
      ),
    ],
  },
  "3": {
    titulo: "Fotos da festa",
    mensagens: [
      dele("faz um script em Python que renomeia as fotos da festa pela data de cada uma"),
      dela(
        junta(
          "Este troca o nome de cada foto pela data e hora, sem apagar nenhuma:",
          cerca("python", FOTOS_PY),
          "Mude a linha da `pasta` se as fotos estiverem em outro lugar. Para rodar:",
          cerca("bash", "python renomeia_fotos.py"),
          "Fotos com a **mesma data e hora** ficam com o nome antigo, para nenhuma sumir.",
        ),
      ),
    ],
  },
  "4": {
    titulo: "Cada tipo de formatação",
    mensagens: [
      dela(
        junta(
          "O boleto vence **amanhã, dia 29**. O valor é o *mesmo* do mês passado.",
          "# Viagem para a praia",
          "São quatro horas de estrada, com uma parada boa no meio.",
          "## O que levar",
          "Protetor, água e a coleira nova do Thor.",
          "- Bolo, até quarta\n- Salgados, 200 unidades\n  - 100 coxinhas\n  - 100 bolinhas de queijo\n- Balões rosa e amarelos",
          "1. Desligue o roteador da tomada.\n2. Espere **30 segundos**.\n3. Ligue de novo e veja se a luz fica verde.",
          "- [x] Encomendar o bolo\n- [ ] Comprar os balões\n- [ ] Confirmar com a Marina",
        ),
      ),
      dela(
        junta(
          "O contrato diz:",
          "> Quem alugou pode sair antes do fim do contrato, avisando com 30 dias de antecedência.",
          "As datas estão no [calendário de vacinação](https://www.gov.br/saude).",
          "O e-mail pede para entrar em [meubanco.com.br](https://ganhe-ja.example/entrar).",
          "Abra o `config.json` e troque `porta: 80` por `porta: 8080`.",
          "- [[A reunião do prédio mudou para **quinta**]]\n- O roteador fica em [[`192.168.0.1`]]\n- A festa é [[na casa da Marina]], às 15h",
          "| Gasto | Novembro | Dezembro |\n|---|---|---|\n| Mercado | R$ 520 | R$ 780 |\n| Luz | R$ 168 | R$ 212 |",
          "Tem uma foto do modelo no ![site da loja](https://loja.example/foto.png).",
        ),
      ),
    ],
  },
  "5": {
    titulo: "A caixinha de código",
    mensagens: [
      dela(
        junta(
          cerca("python", 'for i in range(3):\n    print("Oi,", i)'),
          cerca(
            "javascript",
            'const total = gastos.filter((g) => g.mes === "dezembro").map((g) => g.valor).reduce((a, b) => a + b, 0);\nconst media = total / gastos.length;',
          ),
          cerca("python", `${FOTOS_PY}\n${Array.from({ length: 74 }, (_, i) => `print("linha ${i}")`).join("\n")}`),
          cerca(
            "",
            "Erro 0x80070020: o arquivo está aberto em outro programa, então não deu para gravar por cima dele agora.",
          ),
          cerca("bash", "rm -r copia-antiga"),
          cerca("html convite.html", '<h1>Festa da Bia</h1>\n<p class="dia">Sábado, 9 de janeiro</p>'),
          cerca("css convite.css", ".dia { color: #8C2350; }"),
        ),
      ),
    ],
  },
  "6": {
    titulo: "A tabela",
    mensagens: [
      dela(
        junta(
          TABELA_GASTOS,
          "Os planos:",
          TABELA_LARGA,
          "As compras:",
          `| Dia | Onde | Valor |\n|---|---|---|\n${COMPRAS}\n| Total |  | = |`,
          "Quem leva:",
          "| Item | Quem leva | Observação |\n|---|---|---|\n| Bolo | Marina | Sem amendoim, porque a Lia tem alergia |\n| Som | Você | Levar a extensão, a tomada fica longe da mesa |",
          "E as contas:",
          "| Gasto | Outubro | Novembro |\n|---|---|---|\n| Luz | R$ 171,20 | R$ 168,40 |\n| Água | não sei | R$ 41,70 |\n| Total | = | = |",
        ),
      ),
    ],
  },
  "7": { titulo: "Enquanto a resposta chega", mensagens: [] },
  "8": {
    titulo: "O que você escreve",
    mensagens: [
      dele("o `config.json` é o arquivo certo? o *outro* não abriu"),
      dele("por que isso dá erro?\n```python\nfoto.rename(novo)\nprint(novo.nome)\n```"),
      dele(
        `resume essa conversa do grupo:\n\nMarina: gente, e a festa?\nLia: eu levo o som\n${"Marina: então falta o bolo\n".repeat(12)}`,
      ),
      dela("O boleto vence **amanhã, dia 29**. São R$ 119,90."),
    ],
  },
  "10": {
    titulo: "O cartão de resumo",
    mensagens: [
      dela(
        junta(
          cerca("cartao", { ...CARTAO, barras: [], fonte: "gastos-2026.xlsx" }),
          cerca("cartao", THOR),
          cerca("cartao", VIAGEM),
          cerca("cartao", {
            titulo: "Festa da Bia",
            numeros: [
              { rotulo: "Convidados", valor: "24", nota: "18 já confirmaram" },
              { rotulo: "Gasto até agora", valor: "R$ 640", nota: "de R$ 900" },
              { rotulo: "Falta comprar", valor: "5 itens", nota: "bolo e balões primeiro" },
              { rotulo: "Faltam", valor: "12 dias", nota: "sábado, 9 de janeiro" },
            ],
          }),
          cerca("cartao", {
            titulo: "Consulta do Thor",
            dados: [
              { icone: "data", texto: "**Segunda, 4 de janeiro, às 9:30**" },
              { icone: "lugar", texto: "Não sei o endereço da clínica. Me conta que eu guardo." },
            ],
          }),
          cerca("cartao", {
            titulo: "Coleira do Thor",
            numeros: [
              { rotulo: "Preço", valor: "R$ 64,90", nota: "na Loja do Bicho" },
              { rotulo: "Entrega", valor: "3 dias", nota: "para o seu CEP" },
            ],
            visto: true,
          }),
        ),
        { lembrancas: NOTAS },
      ),
    ],
  },
  "11": {
    titulo: "Comparar lado a lado",
    mensagens: [
      dela(
        junta(
          "Eu ficaria com o **Casa 500**: a sua casa usa bem menos que isso, e ele sai R$ 360 mais barato no ano.",
          cerca("comparacao", PLANOS),
          cerca("comparacao", {
            titulo: "Onde fazer a festa",
            opcoes: [
              { nome: "Casa da Marina", sub: "já ofereceu" },
              { nome: "Salão do prédio", sub: "livre no dia 9" },
            ],
            linhas: [
              ["Custo", "Nada", "R$ 180"],
              ["Cabe", "Umas 20 pessoas", "40 pessoas"],
              ["Se chover", "Aperta", "Tem área coberta"],
            ],
          }),
          cerca("comparacao", {
            titulo: "Planos de internet",
            opcoes: [
              { nome: "Casa 300", sub: "300 mega" },
              { nome: "Casa 500", sub: "500 mega" },
              { nome: "Casa 700", sub: "700 mega" },
            ],
            linhas: [
              ["Por mês", "R$ 89,90", "R$ 109,90", "R$ 139,90"],
              ["Instalação", "Grátis", "Grátis", "R$ 100"],
              ["Roteador", true, true, false],
              ["Fidelidade", "12 meses", "12 meses", "Não tem"],
            ],
            escolha: "Casa 500",
          }),
          cerca("comparacao", {
            titulo: "Planos",
            opcoes: ["Casa 100", "Casa 300", "Casa 500", "Casa 700"],
            linhas: [
              ["Velocidade", "100 mega", "300 mega", "500 mega", "700 mega"],
              ["Por mês", "R$ 69,90", "R$ 89,90", "R$ 109,90", "R$ 139,90"],
            ],
          }),
        ),
      ),
    ],
  },
  "12": {
    titulo: "A linha do tempo",
    mensagens: [
      dela(
        junta(
          cerca("linha-do-tempo", VACINAS),
          cerca("linha-do-tempo", {
            titulo: "Mudança",
            datas: [
              { quando: "15 jan", titulo: "Entrega das chaves" },
              { quando: "fim de jan", titulo: "Pintura", detalhe: "O pintor ainda não confirmou o dia", incerto: true },
              { quando: "6 fev", titulo: "Caminhão" },
            ],
          }),
          cerca("linha-do-tempo", {
            titulo: "Sábado da festa",
            datas: [
              { quando: "09:00", titulo: "Buscar o bolo", detalhe: "Padaria da esquina" },
              { quando: "11:00", titulo: "Montar a mesa", detalhe: "Marina ajuda" },
              { quando: "14:30", titulo: "Ligar o som" },
              { quando: "15:00", titulo: "Chegam os convidados" },
            ],
          }),
          cerca("linha-do-tempo", {
            titulo: "Histórico do carro",
            datas: [
              ...Array.from({ length: 9 }, (_, i) => ({ quando: `${i + 1} fev`, titulo: `Revisão ${i + 1}` })),
              { quando: "3 ago", titulo: "Troca de óleo" },
              { quando: "18 nov", titulo: "Pneus dianteiros" },
              { quando: "hoje", titulo: "Faltam 1.200 km para a próxima troca" },
              { quando: "fev 2027", titulo: "Revisão", incerto: true },
            ],
          }),
        ),
      ),
    ],
  },
  "13": {
    titulo: "Os gráficos",
    mensagens: [
      dela(
        junta(
          cerca("grafico", {
            titulo: "Para onde foi o dinheiro em dezembro",
            tipo: "barras",
            unidade: "R$",
            rotulos: GASTOS.map((g) => g[0]),
            valores: GASTOS.map((g) => g[1]),
          }),
          cerca("grafico", { ...GRAFICO, fonte: undefined }),
          cerca("grafico", {
            titulo: "Dezembro, em partes",
            tipo: "partes",
            unidade: "R$",
            rotulos: ["Mercado", "Luz", "Internet", "O resto"],
            valores: [780, 212, 120, 128],
          }),
          cerca("grafico", {
            titulo: "Conta de luz em 2026",
            tipo: "linha",
            unidade: "R$",
            rotulos: MESES,
            valores: LUZ,
          }),
          cerca("grafico", {
            titulo: "Gastos da casa, 2025 e 2026",
            tipo: "colunas",
            unidade: "R$",
            rotulos: MESES,
            series: [
              { nome: "2025", valores: V25 },
              { nome: "2026", valores: V26 },
            ],
          }),
          cerca("grafico", {
            titulo: "Luz e água em 2026",
            tipo: "linha",
            unidade: "R$",
            rotulos: MESES,
            series: [
              { nome: "Luz", valores: LUZ },
              { nome: "Água", valores: [40, 41, 39, 42, 41, 43, 42, 42, 41, 42, 42, 42] },
            ],
          }),
          cerca("grafico", {
            titulo: "Água, de julho a dezembro",
            tipo: "colunas",
            unidade: "R$",
            rotulos: MESES.slice(6),
            valores: [42, 42, 41, null, 42, 42],
          }),
        ),
      ),
    ],
  },
  "14": {
    titulo: "Cartões e gráficos",
    mensagens: [
      dela(
        junta(
          cerca("grafico", GRAFICO),
          cerca("cartao", VIAGEM),
          cerca("grafico", {
            titulo: "Luz, até março",
            tipo: "colunas",
            unidade: "R$",
            rotulos: ["out", "nov", "dez", "jan", "fev", "mar"],
            valores: [171, 168, 212, 190, 185, 180],
            estimativa: ["jan", "fev", "mar"],
          }),
          '```grafico\n{"titulo":"Luz","tipo":"colunas","rotulos":["nov","dez"],"valores":["R$ 168,40","R$ 212,10"\n```',
        ),
        { lembrancas: NOTAS },
      ),
      dela(cerca("cartao", { ...CARTAO, barras: [] }), { em: "2026-11-28T12:00:00-03:00" }),
    ],
  },
  "15": {
    titulo: "Festa da Bia",
    mensagens: [
      dele("a sala tem uma janela no fundo e a porta na esquerda. como eu arrumo para a festa?"),
      dela(
        junta(
          "Deixei o meio livre para as crianças e o bolo na **parede lisa**, que fica melhor na foto.",
          planta(PLANTA),
          "Quer que eu mude alguma coisa de lugar?",
        ),
      ),
    ],
  },
  "18": {
    titulo: "O desenho livre",
    mensagens: [
      dela(planta(PLANTA)),
      dele("põe a mesa do bolo embaixo da janela"),
      dela(planta(PLANTA_2)),
      dela(
        junta(
          convite,
          cerca(
            'desenho titulo="Lista de presentes" largura=360 altura=300 palavras="lista"',
            `<div style="background:#E3F4EA;padding:24px;font-size:20px">${"<p>Um presente bem legal para a Bia</p>".repeat(22)}</div>`,
          ),
          cerca(
            'desenho titulo="Sala" palavras="salgados à esquerda da janela, bebidas à direita, bolo na parede lisa e som perto da tomada"',
            '<svg viewBox="0 0 640 430"><rect width="64',
          ),
          cerca(
            'desenho titulo="Coleira do Thor" largura=640 altura=120',
            '<div style="display:flex;gap:16px;align-items:center;padding:20px 24px"><img src="https://loja.example/coleira.png" width="120" height="80"><span style="font-size:17px;font-weight:600">Coleira do Thor</span></div>',
          ),
          "O link: https://loja.example/coleira",
          cerca("html", '<div class="promo">\n  <h2>Você ganhou!</h2>\n</div>'),
        ),
      ),
      dele("manda esse gráfico para a Marina"),
      dela("Pronto. Falta só o seu sim.", {
        fotos: [{ id: "f1", titulo: "Gastos da casa", estado: "pronta", para: "Marina", pedido: "p-marina" }],
      }),
    ],
  },
  "21": {
    titulo: "Receitas da vó",
    mensagens: [
      dele("anota a receita do bolo de fubá num arquivo .md, do jeito que a vó me passou"),
      dela("Pronto. Separei os ingredientes do modo de fazer e deixei a frase dela no fim.", {
        trilha: ["Montou um arquivo"],
        arquivos: [A.md],
      }),
    ],
  },
  "24": {
    titulo: "Arquivos de texto e de código",
    mensagens: [
      dela("O código:", { arquivos: [A.py] }),
      dela("O bilhete:", { arquivos: [A.txt] }),
      dela("A planilha:", { arquivos: [A.csv] }),
      dela("Os comandos:", { arquivos: [A.bat] }),
      dela("Pus a medida do óleo:", { arquivos: [A.md2] }),
      dele("olha esses", { arquivos: [A.anotacoes, A.json, A.log, A.fora] }),
      dela("Mais dois:", { arquivos: [A.html] }),
      dela("Vazio:", { arquivos: [A.vazio] }),
    ],
  },
};

const LINHAS_DO_LOG = Array.from(
  { length: 2000 },
  (_, i) => `08:12:${String(i % 60).padStart(2, "0")} lendo foto ${i}`,
).join("\n");
export const PREVIAS_DE_TEXTO: Record<string, object> = {
  [A.md.id]: { tipo: "texto", texto: RECEITA, cortado: false, de: 1, ate: 21, linhas: 21 },
  [A.md2.id]: { tipo: "texto", texto: RECEITA.replace("copo de leite", "copo de leite morno"), cortado: false },
  [A.anotacoes.id]: { tipo: "texto", texto: RECEITA, cortado: false },
  [A.py.id]: { tipo: "texto", texto: `${FOTOS_PY}\n`, cortado: false },
  [A.txt.id]: {
    tipo: "texto",
    texto: "Marina,\n\nA chave está com o porteiro. O Thor já comeu, só trocar a água.\n\nVolto às 18h.\nFelipe",
    cortado: false,
  },
  [A.csv.id]: {
    tipo: "planilha",
    abas: [
      {
        nome: "gastos-da-casa",
        total: 6,
        linhas: [
          ["Gasto", "Novembro", "Dezembro"],
          ["Mercado", "520,00", "780,00"],
          ["Luz", "168,40", "212,10"],
          ["Internet", "119,90", "119,90"],
          ["Água", "41,70", "42,00"],
          ["Remédio do Thor", "0,00", "86,00"],
        ],
      },
    ],
  },
  [`${A.csv.id}?original`]: {
    tipo: "texto",
    texto: "Gasto;Novembro;Dezembro\nMercado;520,00;780,00\nLuz;168,40;212,10\nInternet;119,90;119,90",
    cortado: false,
  },
  [A.bat.id]: { tipo: "texto", texto: "@echo off\nmkdir copia\ncopy fotos copia\n", cortado: false },
  [A.html.id]: { tipo: "texto", texto: CONVITE, cortado: false },
  [A.fora.id]: { tipo: "texto", texto: '<div class="promo">\n  <h2>Você ganhou!</h2>\n</div>', cortado: false },
  [A.log.id]: { tipo: "texto", texto: LINHAS_DO_LOG, cortado: true, de: 1, ate: 2000, linhas: 48300 },
  [A.json.id]: { tipo: "texto", texto: '{\n  "porta": 8080,\n  "ligada": true\n}', cortado: false },
  [A.vazio.id]: { tipo: "texto", texto: "", cortado: false },
};
export const MUDOU = {
  id: A.md2.id,
  nome: A.md2.nome,
  versao: 2,
  anterior: { id: "a-receita-1", versao: 1 },
  linhas: [
    ["", "- 1 xícara de açúcar"],
    ["-", "- 1 copo de leite"],
    ["+", "- 1 copo de leite morno"],
    ["+", "- Meia xícara de óleo"],
    ["", "- Uma pitada de erva-doce"],
  ],
};

/** Respostas paradas no meio (quadro 7): escrever um destes nomes na conversa mostra a resposta chegando até ali. */
export const PELA_METADE: Record<string, string> = {
  negrito: "Dezembro fechou em **R$ 1.2",
  lista: "1. Desligue o roteador da tomada.\n2. Espere **30 seg",
  memória: "O almoço é [[na casa da Mar",
  tabela: "Os gastos:\n\n| Gasto | Dezembro |\n|---|---:|\n| Mercado | R$ 780 |\n| Luz | R$ 2",
  gráfico:
    'Dezembro fechou em **R$ 1.240**, o mês mais caro do ano.\n\n```grafico\n{"titulo":"Gastos da casa em 2026, por mês","tipo":"colunas","rot',
};
let parar = () => {};
const pelaMetade = (texto: string) =>
  new Response(
    new ReadableStream({
      start(c) {
        parar = () => {
          c.enqueue(new TextEncoder().encode("event: parada\ndata: {}\n\n"));
          c.close();
        };
        c.enqueue(new TextEncoder().encode(`event: texto\ndata: ${JSON.stringify({ texto })}\n\n`));
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;
const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });

/** As conversas dos quadros (`q-1`, `q-2`) e o que as peças pedem, na frente de outra alice-api de mentira. */
export function visualFalso(base: Buscar): Buscar {
  const arquivos = new Map(Object.values(A).map((a) => [a.id, a]));
  // quadro 20: o relatório de uma frente com as mesmas formas da conversa, e o negrito do WhatsApp em Aprovações
  const dados = dadosDeFrentes();
  const [feito] = dados.relatorios;
  Object.assign(feito, {
    titulo: "Pesquisa de preço da coleira",
    conteudo: {
      o_que_fiz: "pesquisei a coleira do Thor em três lojas.",
      detalhes:
        "**Achei três**, e a mais barata chega antes da festa.\n\n| Loja | Preço | Chega em |\n|---|---|---|\n| Loja do Bicho | R$ 64,90 | 3 dias |\n| Pet da Vila | R$ 71,00 | 1 dia |\n| Casa do Cão | R$ 79,90 | 5 dias |",
    },
  });
  const frentes = rotasDeFrentes(dados, ha(0));
  return async (url, init = {}) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const metodo = init.method ?? "GET";
    const p = u.pathname.split("/").slice(2).map(decodeURIComponent);
    const q = p[0] === "conversas" && p[1]?.startsWith("q-") ? QUADROS[p[1].slice(2)] : undefined;
    if (q && metodo === "GET" && p[2] === "mensagens") return json(q.mensagens);
    if (q && metodo === "POST" && p[2] === "parar") {
      parar();
      return new Response(null, { status: 204 });
    }
    if (q && metodo === "POST" && p[2] === "mensagens") {
      const { texto } = JSON.parse(String(init.body)) as { texto?: string };
      if (texto && PELA_METADE[texto]) return pelaMetade(PELA_METADE[texto]);
    }
    if (metodo === "GET" && u.pathname === "/api/conversas") {
      const outras = (await (await base(url, init)).json()) as object[];
      const minhas = Object.entries(QUADROS).map(([n, x]) => ({
        id: `q-${n}`,
        titulo: x.titulo,
        criada_em: ha(5),
        atualizada_em: ha(1),
        ultima: x.titulo,
      }));
      return json([...minhas, ...outras]);
    }
    if (p[0] === "frentes") return frentes(metodo, u.pathname, u.searchParams, undefined) ?? base(url, init);
    if (metodo === "GET" && u.pathname === "/api/aprovacoes") {
      const d = (await (await base(url, init)).json()) as { itens?: { texto?: string }[] };
      const m = d.itens?.find((x) => x.texto?.startsWith("Oi, Marina"));
      if (m) m.texto = "Oi, Marina! Para sábado falta:\n• *Bolo*, até quarta\n• *Balões* rosa e amarelos";
      return json(d);
    }
    if (metodo === "GET" && u.pathname === "/api/arquivos")
      return json({
        arquivos: 5,
        bytes: 9_000,
        tamanho: "9 KB",
        quase_cheio: false,
        primeiro: false,
        por_vez: 10,
        limite: 100 << 20,
        pedaco: 1 << 20,
      });
    if (p[0] === "fotos") return json({ fotos: [] });
    if (p[0] === "planilha") return json({ nome: "Tabela.xlsx", dados: btoa("xlsx") });
    const a = p[0] === "arquivos" ? arquivos.get(p[1]) : undefined;
    if (a && p[2] === "previa")
      return json(PREVIAS_DE_TEXTO[u.searchParams.get("original") ? `${a.id}?original` : a.id]);
    if (a && p[2] === "mudou") return json(MUDOU);
    if (a && p[2] === "voltar") return json({ ...a, versao: a.versao + 1 });
    if (a && !p[2] && metodo === "GET") return json({ ...a, fotos: [] });
    return base(url, init);
  };
}
