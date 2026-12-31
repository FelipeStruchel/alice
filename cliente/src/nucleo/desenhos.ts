/** Os ícones do design da etapa 5 (traço 24x24), em dados: o PC desenha em SVG, o celular em react-native-svg. */
export type Elemento = ["path" | "circle" | "rect", Record<string, string>];

export const DESENHOS = {
  chat: [
    [
      "path",
      {
        d: "M4 5h16v11H9l-5 4z",
      },
    ],
  ],
  frentes: [
    [
      "path",
      {
        d: "M12 4l8 4-8 4-8-4z",
      },
    ],
    [
      "path",
      {
        d: "M4 12l8 4 8-4M4 16l8 4 8-4",
      },
    ],
  ],
  check: [
    [
      "path",
      {
        d: "M5 12.5l4.5 4.5L19 7.5",
      },
    ],
  ],
  mais: [
    [
      "circle",
      {
        cx: "5.5",
        cy: "12",
        r: "1.4",
        fill: "currentColor",
      },
    ],
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "1.4",
        fill: "currentColor",
      },
    ],
    [
      "circle",
      {
        cx: "18.5",
        cy: "12",
        r: "1.4",
        fill: "currentColor",
      },
    ],
  ],
  lock: [
    [
      "rect",
      {
        x: "4",
        y: "10",
        width: "16",
        height: "11",
        rx: "2",
      },
    ],
    [
      "path",
      {
        d: "M8 10V7a4 4 0 0 1 8 0v3",
      },
    ],
  ],
  clock: [
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "8",
      },
    ],
    [
      "path",
      {
        d: "M12 7.5V12l3 2",
      },
    ],
  ],
  plug: [
    [
      "path",
      {
        d: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
      },
    ],
  ],
  back: [
    [
      "path",
      {
        d: "M15 5l-7 7 7 7",
      },
    ],
  ],
  chev: [
    [
      "path",
      {
        d: "M9 5l7 7-7 7",
      },
    ],
  ],
  finger: [
    [
      "path",
      {
        d: "M7.5 18.5c1-1.8 1.5-3.8 1.5-6.5a3 3 0 0 1 6 0c0 1.5-.1 2.9-.4 4.2",
      },
    ],
    [
      "path",
      {
        d: "M12 12c0 3.2-.6 5.8-2 8",
      },
    ],
    [
      "path",
      {
        d: "M5 15.5c.6-1.2 1-2.4 1-3.8a6 6 0 0 1 11.4-2.6M18 13c0 2.6-.4 4.8-1.3 6.8",
      },
    ],
  ],
  refresh: [
    [
      "path",
      {
        d: "M20 12a8 8 0 1 1-2.3-5.6",
      },
    ],
    [
      "path",
      {
        d: "M20 4v4h-4",
      },
    ],
  ],
  shield: [
    [
      "path",
      {
        d: "M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z",
      },
    ],
    [
      "path",
      {
        d: "M8.8 12l2.2 2.2 4.2-4.4",
      },
    ],
  ],
  cal: [
    [
      "rect",
      {
        x: "4",
        y: "5",
        width: "16",
        height: "15",
        rx: "2",
      },
    ],
    [
      "path",
      {
        d: "M4 10h16M9 3v4M15 3v4",
      },
    ],
  ],
  pen: [
    [
      "path",
      {
        d: "M14 6l4 4-9 9H5v-4z",
      },
    ],
  ],
  alert: [
    [
      "path",
      {
        d: "M12 4l9 16H3z",
      },
    ],
    [
      "path",
      {
        d: "M12 10v4M12 17v.5",
      },
    ],
  ],
  search: [
    [
      "circle",
      {
        cx: "11",
        cy: "11",
        r: "6",
      },
    ],
    [
      "path",
      {
        d: "M20 20l-4.5-4.5",
      },
    ],
  ],
  ticks: [
    [
      "path",
      {
        d: "M2.5 12.5l4 4L15 8",
      },
    ],
    [
      "path",
      {
        d: "M10.5 16.5L19 8",
      },
    ],
  ],
  pause: [
    [
      "path",
      {
        d: "M9 6v12M15 6v12",
      },
    ],
  ],
  play: [
    [
      "path",
      {
        d: "M8 5.5v13l10.5-6.5z",
      },
    ],
  ],
  info: [
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "8.5",
      },
    ],
    [
      "path",
      {
        d: "M12 11v5M12 8v.5",
      },
    ],
  ],
  eye: [
    [
      "path",
      {
        d: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z",
      },
    ],
    [
      "circle",
      {
        cx: "12",
        cy: "12",
        r: "2.8",
      },
    ],
  ],
  // navegador (globe, login, stop, tabs, send, plus, pc)
  globe: [
    ["circle", { cx: "12", cy: "12", r: "8.5" }],
    [
      "path",
      { d: "M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5s1.1-5.9 3.6-8.5z" },
    ],
  ],
  login: [
    ["path", { d: "M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" }],
    ["path", { d: "M10 16l4-4-4-4M14 12H4" }],
  ],
  stop: [["rect", { x: "6", y: "6", width: "12", height: "12", rx: "2" }]],
  tabs: [
    ["rect", { x: "3", y: "6", width: "18", height: "14", rx: "2" }],
    ["path", { d: "M3 10h18M7 6V4h6v2" }],
  ],
  send: [["path", { d: "M4 12l16-8-6 16-2.5-6.5z" }]],
  plus: [["path", { d: "M12 5v14M5 12h14" }]],
  minus: [["path", { d: "M6 12h12" }]],
  undo: [
    ["path", { d: "M9 14l-5-5 5-5" }],
    ["path", { d: "M4 9h10a6 6 0 0 1 0 12h-3" }],
  ],
  link: [
    ["path", { d: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" }],
    ["path", { d: "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" }],
  ],
  archive: [
    ["rect", { x: "3", y: "4", width: "18", height: "4", rx: "1" }],
    ["path", { d: "M5 8v11h14V8M10 12h4" }],
  ],
  pc: [
    ["rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }],
    ["path", { d: "M8 20h8M12 16v4" }],
  ],
  users: [
    ["circle", { cx: "9", cy: "9", r: "3.2" }],
    ["path", { d: "M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" }],
    ["path", { d: "M15.5 6.2a3 3 0 0 1 0 5.6M17 14.8c1.8.5 3 1.9 3.5 4.2" }],
  ],
  alfinete: [
    ["path", { d: "M9 3.5h6l-.8 6 3.3 3.5H6.5l3.3-3.5z" }],
    ["path", { d: "M12 13v7.5" }],
  ],
  pin: [
    ["path", { d: "M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" }],
    ["circle", { cx: "12", cy: "10", r: "2.3" }],
  ],
  externo: [
    ["path", { d: "M14 4h6v6M20 4l-9 9" }],
    ["path", { d: "M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" }],
  ],
  nunca: [
    ["circle", { cx: "12", cy: "12", r: "8.5" }],
    ["path", { d: "M6 6l12 12" }],
  ],
  ligar: [
    ["path", { d: "M12 3v8" }],
    ["path", { d: "M6.5 6.5a8 8 0 1 0 11 0" }],
  ],
  baixar: [
    ["path", { d: "M12 4v11M7 10.5l5 5 5-5" }],
    ["path", { d: "M5 20h14" }],
  ],
  semrede: [
    ["path", { d: "M3 3l18 18" }],
    ["path", { d: "M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4.2-2.4M14.8 10.6A10 10 0 0 1 19 13" }],
    ["path", { d: "M2 9.5a15 15 0 0 1 4.6-2.9M12 5a15 15 0 0 1 10 4.5M12 20v.5" }],
  ],
  bell: [
    ["path", { d: "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" }],
    ["path", { d: "M10 21h4" }],
  ],
  x: [["path", { d: "M6 6l12 12M18 6L6 18" }]],
  repeat: [
    ["path", { d: "M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3" }],
    ["path", { d: "M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5M8 21l-3-3 3-3" }],
  ],
  trash: [["path", { d: "M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5" }]],
  down: [["path", { d: "M6 9l6 6 6-6" }]],
  snooze: [
    ["circle", { cx: "12", cy: "13", r: "7" }],
    ["path", { d: "M12 9.5V13l2.3 1.6M4 5.5L7 3M20 5.5L17 3" }],
  ],
  livro: [
    ["path", { d: "M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" }],
    ["path", { d: "M12 6.5V19.5" }],
  ],
  zap: [
    ["path", { d: "M4.5 19.5l1.2-3.7A8 8 0 1 1 8.6 18.5z" }],
    ["path", { d: "M9.2 9.2c0 3 2.6 5.6 5.6 5.6l1-1.6-2-1-1 .8c-.9-.4-1.5-1-1.9-1.9l.8-1-1-2z" }],
  ],
  rel: [
    ["path", { d: "M7 3h7l4 4v14H7z" }],
    ["path", { d: "M14 3v4h4M10 12h5M10 16h5" }],
  ],
  up: [["path", { d: "M6 15l6-6 6 6" }]],
  arquivo: [
    ["path", { d: "M7 3h7l4 4v14H7z" }],
    ["path", { d: "M14 3v4h4" }],
  ],
  // arquivos na conversa
  clipe: [
    [
      "path",
      {
        d: "M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7",
      },
    ],
  ],
  folha: [
    ["path", { d: "M7 3h7l4 4v14H7z" }],
    ["path", { d: "M14 3v4h4M10 12h5M10 16h5" }],
  ],
  pasta: [["path", { d: "M3.5 6.5h6l2 2.5h9v10h-17z" }]],
  comando: [
    ["rect", { x: "3", y: "4.5", width: "18", height: "15", rx: "2" }],
    ["path", { d: "M7 9.5l3 2.5-3 2.5M12.5 15H17" }],
  ],
  programas: [
    ["rect", { x: "4", y: "4", width: "7", height: "7", rx: "1.5" }],
    ["rect", { x: "13", y: "4", width: "7", height: "7", rx: "1.5" }],
    ["rect", { x: "4", y: "13", width: "7", height: "7", rx: "1.5" }],
    ["rect", { x: "13", y: "13", width: "7", height: "7", rx: "1.5" }],
  ],
  // ferramentas, cofre e mexer no PC
  chave: [
    ["circle", { cx: "8", cy: "15", r: "4" }],
    ["path", { d: "M11 12l8.5-8.5M16 7l3 3M13.5 9.5l2 2" }],
  ],
  etiqueta: [
    ["path", { d: "M4 12.2V5h7.2l8.6 8.6-7.2 7.2z" }],
    ["circle", { cx: "8.4", cy: "9.4", r: "1.4" }],
  ],
  nota: [
    ["path", { d: "M5 4h14v11l-5 5H5z" }],
    ["path", { d: "M14 20v-5h5M8.5 8.5h7M8.5 12h5" }],
  ],
  historico: [
    ["path", { d: "M4 12a8 8 0 1 0 2.6-5.9" }],
    ["path", { d: "M4 4.5v4h4" }],
    ["path", { d: "M12 8v4.3l2.8 1.7" }],
  ],
  mover: [
    ["path", { d: "M3.5 6.5h6l2 2.5h9v10h-17z" }],
    ["path", { d: "M9 14h6M12.5 11.5L15 14l-2.5 2.5" }],
  ],
  copiar: [
    ["rect", { x: "8", y: "8", width: "12", height: "12", rx: "2" }],
    ["path", { d: "M16 8V4H4v12h4" }],
  ],
  foto: [
    ["rect", { x: "4", y: "5", width: "16", height: "14", rx: "2" }],
    ["circle", { cx: "9", cy: "10", r: "1.6" }],
    ["path", { d: "M5 17.5l4.5-4 3 2.5 3-3.5 4 4.5" }],
  ],
  camera: [
    ["path", { d: "M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" }],
    ["circle", { cx: "12", cy: "13", r: "3.4" }],
  ],
  compartilhar: [
    ["path", { d: "M12 15V4M8 7.5L12 3.5l4 4" }],
    ["path", { d: "M7 11H5v9.5h14V11h-2" }],
  ],
  esquerda: [["path", { d: "M15 5l-7 7 7 7" }]],
  direita: [["path", { d: "M9 5l7 7-7 7" }]],
  tela: [["path", { d: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" }]],
  tabela: [
    ["rect", { x: "4", y: "5", width: "16", height: "14", rx: "1.5" }],
    ["path", { d: "M4 10h16M10 5v14" }],
  ],
  codigo: [["path", { d: "M8.5 7L4 12l4.5 5M15.5 7L20 12l-4.5 5M13.5 5l-3 14" }]],
  lugar: [
    ["path", { d: "M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" }],
    ["circle", { cx: "12", cy: "10", r: "2.4" }],
  ],
  pessoa: [
    ["circle", { cx: "12", cy: "8", r: "3.6" }],
    ["path", { d: "M5 20c1-4 3.8-6 7-6s6 2 7 6" }],
  ],
  mochila: [
    ["path", { d: "M6 10a6 6 0 0 1 12 0v10H6z" }],
    ["path", { d: "M9.5 4.5V3h5v1.5M9 14h6v6" }],
  ],
  telefone: [
    ["rect", { x: "7", y: "2.5", width: "10", height: "19", rx: "2.2" }],
    ["path", { d: "M11 18.5h2" }],
  ],
  dinheiro: [
    ["rect", { x: "3.5", y: "6.5", width: "17", height: "11", rx: "2" }],
    ["circle", { cx: "12", cy: "12", r: "2.4" }],
    ["path", { d: "M6.5 9.5v.1M17.5 14.4v.1" }],
  ],
} as const satisfies Record<string, readonly (readonly [string, Record<string, string>])[]>;

export type NomeDesenho = keyof typeof DESENHOS;
