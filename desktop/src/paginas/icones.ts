// Os ícones das telas aprovadas (traço de 1.8, 24x24), e a onda da Alice.
const P: Record<string, string> = {
  abrir: '<path d="M4 5h16v11H9l-5 4z"/>',
  perguntar: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  aprovacoes: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  computador: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  desligar: '<path d="M12 3v8"/><path d="M6.5 6.5a8 8 0 1 0 11 0"/>',
  ajustes:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  parar: '<path d="M9 6v12M15 6v12"/>',
  sair: '<path d="M6 6l12 12M18 6L6 18"/>',
  aviso: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  tentar: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>',
  copiar:
    '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  baixar: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.5"/>',
  enviar: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
  escudo: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M12 8v5M12 16v.5"/>',
  sino: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  relogio: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  repete:
    '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5M8 21l-3-3 3-3"/>',
  clipe:
    '<path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7"/>',
  folha: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',
  foto: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17.5l4.5-4 3 2.5 3-3.5 4 4.5"/>',
  pasta: '<path d="M3.5 6.5h6l2 2.5h9v10h-17z"/>',
  lugar: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  pessoa: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1-4 3.8-6 7-6s6 2 7 6"/>',
  mochila: '<path d="M6 10a6 6 0 0 1 12 0v10H6z"/><path d="M9.5 4.5V3h5v1.5M9 14h6v6"/>',
  telefone: '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
  dinheiro:
    '<rect x="3.5" y="6.5" width="17" height="11" rx="2"/><circle cx="12" cy="12" r="2.4"/><path d="M6.5 9.5v.1M17.5 14.4v.1"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
};

export function ic(nome: string, tam = 18, traco = 1.8): string {
  return `<svg width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[nome] ?? ""}</svg>`;
}

export function onda(cor = "#3438D1", ponto = "#FBE38E", largura = 30, altura = 20, traco = 2, classe = ""): string {
  return `<svg ${classe ? `class="${classe}" ` : ""}width="${largura}" height="${altura}" viewBox="0 0 34 22" aria-hidden="true"><path d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8" fill="none" stroke="${cor}" stroke-width="${traco}" stroke-linecap="round"/><circle cx="29" cy="7" r="4" fill="${ponto}"/></svg>`;
}

export function esc(t: string): string {
  return t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
