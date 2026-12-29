// O que as páginas do próprio app podem pedir (menu da bandeja, Perguntar à Alice, sair, Alice desligada, telas
// que não conferem). Exposto como window.paginaAlice pelos dois preloads: o das janelas pequenas e o da janela
// principal, quando ela mostra uma página do app (file://) no lugar das telas.
import { ipcRenderer, webUtils } from "electron";

export const paginaAlice = {
  acao: (acao: string) => ipcRenderer.invoke("pagina:acao", acao),
  sair: (desligar: boolean, naoPerguntar: boolean) => ipcRenderer.invoke("pagina:sair", desligar, naoPerguntar),
  tamanho: (altura: number) => ipcRenderer.invoke("pagina:tamanho", altura),
  perguntar: (texto: string, anexos?: unknown) => ipcRenderer.invoke("pagina:perguntar", texto, anexos),
  arquivos: (metodo: string, caminho: string, corpo?: unknown) =>
    ipcRenderer.invoke("pagina:arquivos", metodo, caminho, corpo),
  prender: (sim: boolean) => ipcRenderer.invoke("pagina:prender", sim),
  salvarArquivo: (id: string) => ipcRenderer.invoke("pagina:salvarArquivo", id),
  abrirArquivo: (conversa: string, id: string) => ipcRenderer.invoke("pagina:abrirArquivo", conversa, id),
  caminhoSolto: (f: File) => webUtils.getPathForFile(f),
  cartao: (id: string, acao: string, corpo?: unknown) => ipcRenderer.invoke("pagina:cartao", id, acao, corpo),
  entender: (quando: string) => ipcRenderer.invoke("pagina:entender", quando),
  frentes: () => ipcRenderer.invoke("pagina:frentes"),
  avisos: (id?: string) => ipcRenderer.invoke("pagina:avisos", id),
  continuarNaJanela: (id: string) => ipcRenderer.invoke("pagina:continuarNaJanela", id),
  ligarEPerguntar: () => ipcRenderer.invoke("pagina:ligarEPerguntar"),
  ligar: () => ipcRenderer.invoke("app:ligar"),
  info: () => ipcRenderer.invoke("app:info"),
  estado: () => ipcRenderer.invoke("app:estado"),
  naoConfere: () => ipcRenderer.invoke("app:naoConfere"),
  continuarConferida: () => ipcRenderer.invoke("app:continuarConferida"),
  baixarTelas: () => ipcRenderer.invoke("pagina:baixarTelas"),
  copiar: (t: string) => ipcRenderer.invoke("pagina:copiar", t),
  no: (canal: string, f: (dados: unknown) => void) => {
    if (!["menu", "perguntar:abrir", "perguntar:evento"].includes(canal)) return;
    ipcRenderer.on(canal, (_e, d) => f(d));
  },
};
